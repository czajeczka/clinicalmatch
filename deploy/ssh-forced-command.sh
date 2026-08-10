#!/usr/bin/env bash
#
# Forced command for the CI deploy SSH key.
#
# Pin it in the deploy user's ~/.ssh/authorized_keys so the key can do NOTHING
# except trigger a deploy for a specific Git SHA — no shell, no arbitrary
# commands, no port/agent forwarding:
#
#   command="/home/deploy/clinicalmatch/deploy/ssh-forced-command.sh",\
#   no-port-forwarding,no-agent-forwarding,no-X11-forwarding,no-pty \
#   ssh-ed25519 AAAA...key... ci-deploy@clinicalmatch
#
# The client's requested command arrives in $SSH_ORIGINAL_COMMAND; we accept it
# only if it is a bare Git SHA, then hand off to deploy.sh.
#
set -Eeuo pipefail

# Absolute path to the repo checkout on the server (override with DEPLOY_PATH).
DEPLOY_PATH="${DEPLOY_PATH:-/home/deploy/clinicalmatch}"

REF="${SSH_ORIGINAL_COMMAND:-}"

# Accept ONLY a 7–40 char hex Git SHA. Anything else (a shell, flags, extra
# args) is rejected — this is the privilege boundary for the deploy key.
if [[ ! "$REF" =~ ^[0-9a-fA-F]{7,40}$ ]]; then
  echo "Refused: expected a Git SHA as the SSH command, got: '${REF}'" >&2
  exit 2
fi

exec env DEPLOY_PATH="$DEPLOY_PATH" "$DEPLOY_PATH/deploy/deploy.sh" "$REF"
