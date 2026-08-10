#!/usr/bin/env bash
#
# ClinicalMatch — safe production deploy (runs ON the VPS).
#
# Invoked by CI over SSH via deploy/ssh-forced-command.sh, or manually:
#     ./deploy/deploy.sh <git-sha>
#
# Flow: guard clean tree -> record current SHA -> fetch + checkout the tested
# SHA -> build images (tagged by SHA) -> idempotent migration -> compose up ->
# healthcheck frontend + backend -> on failure, roll back to the previous SHA
# and healthcheck again. Never prints secrets.
#
set -Eeuo pipefail

TARGET_REF="${1:?usage: deploy.sh <git-sha>}"

# Repo root = parent of this script's directory, unless DEPLOY_PATH is set.
REPO_ROOT="${DEPLOY_PATH:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
cd "$REPO_ROOT"

log() { printf '[deploy %s] %s\n' "$(date -u +%FT%TZ)" "$*"; }
die() { log "ERROR: $*"; exit 1; }

command -v docker >/dev/null || die "docker not found"
docker compose version >/dev/null 2>&1 || die "docker compose plugin not found"
[ -f docker-compose.yml ] || die "no docker-compose.yml in $REPO_ROOT"

# ---------------------------------------------------------------------------
# 0. Safety: refuse to deploy over uncommitted TRACKED changes — a checkout
#    would silently discard them. (Untracked files like .env are ignored.)
# ---------------------------------------------------------------------------
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  log "Working tree has uncommitted tracked changes:"
  git status --short --untracked-files=no >&2
  die "commit, stash, or discard them before deploying (protects your work)."
fi

# ---------------------------------------------------------------------------
# 1. Record the currently-deployed commit for rollback.
# ---------------------------------------------------------------------------
PREV_SHA="$(git rev-parse HEAD)"
log "current commit: $PREV_SHA"
log "target commit:  $TARGET_REF"

git fetch --quiet --tags origin
git rev-parse --verify --quiet "${TARGET_REF}^{commit}" >/dev/null \
  || die "target ref '$TARGET_REF' not found after fetch"

# Read DOMAIN from .env for healthchecks WITHOUT echoing the file.
DOMAIN="$(sed -n 's/^DOMAIN=//p' .env 2>/dev/null | head -n1 || true)"

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
deploy_ref() {
  local sha="$1"
  git checkout --quiet --force "$sha"
  local full; full="$(git rev-parse HEAD)"
  # Image tag + release stamp derived from the Git SHA.
  export IMAGE_TAG="${full:0:12}"
  export GIT_SHA="$full"
  export SENTRY_RELEASE="$full"
  log "building images (IMAGE_TAG=$IMAGE_TAG)"
  docker compose build
  # Idempotent migration. The schema also auto-applies on backend boot
  # (db/index.ts -> applySchema), so this is belt-and-suspenders; tolerate
  # its absence on older images.
  log "applying migrations (idempotent)"
  docker compose run --rm backend node dist/db/migrate.js \
    || log "migrate step skipped (schema auto-applies on boot)"
  log "starting containers"
  docker compose up -d
}

healthcheck() {
  local ok
  for i in $(seq 1 30); do
    ok=1
    if [ -n "$DOMAIN" ]; then
      curl -fsS --max-time 5 "https://$DOMAIN/api/health" >/dev/null 2>&1 || ok=0
      curl -fsS --max-time 5 -o /dev/null "https://$DOMAIN/" 2>/dev/null || ok=0
    else
      # No DOMAIN configured: check the backend container directly.
      docker compose exec -T backend node -e \
        "fetch('http://127.0.0.1:3001/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" \
        2>/dev/null || ok=0
    fi
    if [ "$ok" -eq 1 ]; then log "healthcheck OK (attempt $i)"; return 0; fi
    log "healthcheck attempt $i failed; retrying in 3s..."
    sleep 3
  done
  return 1
}

# ---------------------------------------------------------------------------
# 2. Deploy the target commit.
# ---------------------------------------------------------------------------
deploy_ref "$TARGET_REF"
DEPLOY_SHA="$(git rev-parse HEAD)"

if healthcheck; then
  log "DEPLOY SUCCESS at $DEPLOY_SHA"
  docker image prune -f >/dev/null 2>&1 || true   # reclaim disk (safe)
  exit 0
fi

# ---------------------------------------------------------------------------
# 3. Rollback: healthcheck failed — restore the previous commit.
# ---------------------------------------------------------------------------
log "healthcheck FAILED for $DEPLOY_SHA — rolling back to $PREV_SHA"
if [ "$PREV_SHA" = "$DEPLOY_SHA" ]; then
  die "nothing to roll back to (already at previous commit); check logs."
fi

deploy_ref "$PREV_SHA"
if healthcheck; then
  log "ROLLED BACK to $PREV_SHA. Deploy of $DEPLOY_SHA was NOT applied."
  exit 10
fi

log "CRITICAL: rollback healthcheck ALSO failed — manual intervention needed."
docker compose ps >&2 || true
exit 11
