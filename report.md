# ClinicalMatch — Security Analysis Report

**Date:** 2026-07-16
**Reviewer:** Automated security review (Claude Code)
**Target:** ClinicalMatch PWA — production stack at `https://czajka.aibr.cz`
**Method:** Static source analysis, configuration/infrastructure review, dependency
audit, and read-only runtime inspection of the deployed containers. **No aggressive
or exploitative tests were run against production** (per instruction). An attempt to
verify the auth bypass live by spoofing an admin header was deliberately abandoned —
the source and config evidence is conclusive on its own.

---

## 1. Executive summary

ClinicalMatch is well-engineered on the fundamentals that usually cause breaches:
**there is no SQL injection** (every query uses bound parameters), **no committed
secrets** (`.env` is git-ignored and absent from history), **dependencies are clean**
(0 npm vulnerabilities in both apps), the backend container runs as a **non-root
user**, and internal services (n8n, Mailpit, Ollama) are **not internet-exposed**.
Authorization *guards* are applied consistently and correctly across every route.

The problem is one layer up: **the application has no authentication at all.**
Identity is a plain, client-supplied `x-user-id` HTTP header that the server trusts
verbatim — there is no token, signature, password, or session. Because the admin
role is keyed off this header and the (unauthenticated) `GET /users` endpoint
publicly discloses every user's id *and* role, **any anonymous internet user can
become the administrator** by sending `x-user-id: u-admin`, and can read or overwrite
any user's personal data. For a health application handling sensitive condition data
of real patients, this is the dominant risk.

Secondary gaps: unauthenticated PII disclosure, a profile-overwrite IDOR, no rate
limiting (including on the paid-LLM AI endpoint, enabling cost-amplification), and a
complete absence of HTTP security headers (CSP, HSTS, X-Frame-Options).

| Severity | Count |
| --- | --- |
| Critical | 1 |
| High | 3 |
| Medium | 6 |
| Low | 4 |
| Info | 7 |

**Top priority:** remediate the authentication model (**C1**) before this is used
with real patient data. Everything else is comparatively routine hardening.

---

## 2. Scope

**In scope (reviewed):**
- Backend API — `backend/src/**` (Express 5 + TypeScript + SQLite/better-sqlite3).
- Frontend PWA — `frontend/` (React 19 + Vite), `frontend/nginx.conf`, Dockerfile.
- Deployment — `docker-compose.yml`, `backend/Dockerfile`, `.env.example`,
  Traefik routing/TLS configuration.
- Runtime posture — `docker ps` / `docker inspect` of the live containers, host
  listening ports.
- Secrets hygiene — `.env` handling, git history, Docker build args, frontend bundle.
- Dependency audit — `npm audit` for both apps.

**Out of scope / not performed:**
- Active/aggressive penetration testing, fuzzing, or exploitation against production.
- The deferred features not yet built (RAG, MCP server, autonomous Telegram agent) —
  noted where relevant but not present in code.
- The separate n8n / AI-services stacks (`/root/n8n`, `/root/ai-services`) beyond
  confirming their network exposure. The n8n **recommendation workflow** authenticates
  to this API as the admin, so C1 also affects it.
- Third-party CTIS/OpenAI API internals.

**Tooling note:** `semgrep`, `gitleaks`, `trufflehog`, `trivy`, `grype`,
`osv-scanner`, and `checkov` are **not available** in this environment and could not
be installed offline (Debian PEP-668 externally-managed Python blocked the pip
install). The review therefore relied on `npm audit`, `docker inspect`, `git`
history inspection, and manual SAST/config review. Running Semgrep + Trivy + gitleaks
+ Checkov in CI is recommended as a follow-up (see Residual risks).

---

## 3. Architecture overview

```
                    Internet (only 80/443 published)
                              │
                    ┌─────────▼──────────┐
                    │  Traefik v3.7      │  TLS (Let's Encrypt HTTP-01),
                    │  :80 → :443 redir  │  Docker provider, socket :ro
                    └─────┬──────────┬───┘  No dashboard/api exposed
        Host(DOMAIN)&&/api│          │Host(DOMAIN)
         StripPrefix(/api)│          │
                    ┌─────▼────┐ ┌───▼─────────┐
                    │ backend  │ │ frontend    │
                    │ Express5 │ │ nginx (SPA) │  user=root, no headers
                    │ :3001    │ │ :80         │
                    │ user=node│ └─────────────┘
                    └────┬─────┘
                         │ better-sqlite3 (WAL)
                    ┌────▼─────────────┐
                    │ SQLite file      │  backend-data volume
                    │ /app/data/*.sqlite│
                    └──────────────────┘

External (backend-initiated only, never from browser):
  • OpenAI API  ── AI eligibility-check / enhance-post (key server-side)
  • CTIS API    ── real trial data importer (backend/src/sync)

Adjacent stacks on the same Docker network (localhost-bound host ports only):
  • n8n :5678 (127.0.0.1)  • Mailpit :8025 (127.0.0.1)  • Ollama :11434 (no host port)
```

**Identity / roles.** No login. The frontend generates a device id and sends it as
`x-user-id` on every request; `middleware/identity.ts` copies it to `req.userId`.
`requireUser` returns 401 when the header is absent; `requireAdmin`/`isAdmin` look up
`role` for that id in the `users` table. One admin (`u-admin`, seeded) exists. Role
is never settable via the user API (correct), but identity itself is unverified.

**External services.** OpenAI is called only from the backend LLM layer
(`src/ai/llm.ts`); the API key is server-side and **not** in the frontend bundle
(`VITE_API_URL` is the only build arg). CTIS is a backend-only data importer.

**Env vars (no values printed):** `DOMAIN`, `ACME_EMAIL`, `PORT`, `CORS_ORIGIN`,
`NODE_ENV`, `DB_PATH`, the `CTIS_*`/`IMPORT_*`/`SYNC_INTERVAL_HOURS` importer knobs,
`OPENAI_*` (key + model config), and build-time `VITE_API_URL`. All validated in
`src/config.ts` with safe defaults.

---

## 4. Findings table

| ID | Severity | Component | Finding | Status |
| --- | --- | --- | --- | --- |
| C1 | **Critical** | Backend auth (`middleware/identity.ts`, `routes/users.ts`) | No authentication — spoofable `x-user-id` header grants any user's identity, including full admin | Open |
| H1 | High | `routes/users.ts` + `db/serialise.ts` | Unauthenticated PII disclosure — `GET /users` / `GET /users/:id` expose all users' email, location, age, health interests, role & id | Open |
| H2 | High | `routes/users.ts` (`PATCH /users/:id`) | Broken object-level authorization (IDOR) — any caller can overwrite any user's profile | Open |
| H3 | High | `routes/ai.ts`, `ai/llm.ts`, app-wide | No rate limiting on the public, paid-LLM AI endpoint → cost-amplification / financial DoS | Open |
| M1 | Medium | `frontend/nginx.conf`, `docker-compose.yml` | No HTTP security headers (CSP, X-Frame-Options/frame-ancestors, X-Content-Type-Options, Referrer-Policy, Permissions-Policy) → clickjacking, MIME sniffing | Open |
| M2 | Medium | Traefik / nginx | No HSTS header — HTTPS redirect exists but no `Strict-Transport-Security` → SSL-strip on first contact | Open |
| M3 | Medium | Backend (app-wide) | No rate limiting / brute-force protection on any endpoint | Open |
| M4 | Medium | `app.ts` error handler | Internal exception messages returned to clients on 500 → information disclosure | Open |
| M5 | Medium | Host `/root/clinicalmatch/.env` | Secrets file is world-readable (mode 0644) and contains `OPENAI_API_KEY` | Open |
| M6 | Medium | `docker-compose.yml` | Container hardening gaps — no `no-new-privileges`, no `cap_drop`, no read-only rootfs, frontend/Traefik run as root, no healthchecks | Open |
| L1 | Low | `routes/notifications.ts` (`PATCH /:id`) | Any identity can mark any notification read/unread (missing ownership check) | Open |
| L2 | Low | `docker-compose.yml` | No container log rotation limits → disk-exhaustion risk | Open |
| L3 | Low | Backend content schemas | No maximum length on discussion/reply/message content → storage-abuse | Open |
| L4 | Low | `config.ts` / CORS | `CORS_ORIGIN` silently defaults to `localhost:5173` if blank in prod (fail-safe but a misconfiguration foot-gun) | Open |
| I1 | Info | `db/*` | SQL injection assessed — **not vulnerable** (parameterized queries throughout) | N/A |
| I2 | Info | Repo/CI | Secret scanners / SAST / image scanners not run in CI | Open |
| I3 | Info | Secrets | `.env` git-ignored & absent from history; OpenAI key not in frontend bundle | N/A |
| I4 | Info | `routes/ai.ts` | Prompt injection possible but low-impact (output schema-validated, informational-only, not stored) | Open |
| I5 | Info | Dependencies | `npm audit` clean (0 vulns) in backend & frontend | N/A |
| I6 | Info | Infra | Internal services (n8n, Mailpit, Ollama) localhost-bound; Traefik dashboard not exposed | N/A |
| I7 | Info | HTTP | CSRF not exploitable (header-based identity, no cookies/sessions) | N/A |

---

## 5. Detailed findings

### C1 — No authentication: spoofable `x-user-id` header grants admin (Critical)

**Component:** `backend/src/middleware/identity.ts`, `backend/src/routes/users.ts`

**Description.** The application has no authentication mechanism. Identity is taken
directly from a client-controlled header and trusted without any verification:

```ts
// middleware/identity.ts
export function identity(req, _res, next) {
  const header = req.header('x-user-id')
  if (header && header.trim()) req.userId = header.trim()   // trusted verbatim
  next()
}
export function isAdmin(userId) {
  const row = db.prepare('SELECT role FROM users WHERE id = ?').get(userId)
  return row?.role === 'admin'                              // role by unverified id
}
```

There is no token, signature, shared secret, or session — knowing (or guessing) a
user id **is** authenticating as that user. The admin id is the fixed, seeded value
`u-admin` (`db/seed-data.ts`). An attacker does not even have to guess it: the
unauthenticated `GET /users` endpoint returns every user's `id` **and** `role`
(see H1), directly naming the admin account.

**Impact.** Complete authentication/authorization bypass. Any anonymous internet
client sending `x-user-id: u-admin` gains full admin: create/edit/**delete** any
trial, support group, discussion, reply, and announcement; moderate all community
content; trigger/pause the CTIS sync; and post per-user notifications. Sending any
other user's id fully impersonates that user (read/modify their saved trials,
memberships, posts, invitations). The design comment "role can't be forged in a
body" is true but irrelevant — the *identity* it is keyed to is forgeable. This
undermines every other correctly-implemented guard in the codebase.

**Evidence.** `middleware/identity.ts:18-24` (verbatim header), `:37-42` (`isAdmin`);
admin id `u-admin` seeded in `db/seed-data.ts:20-23`; admin surface reachable at
`https://czajka.aibr.cz/api/*`. Live confirmation was intentionally **not** performed
(exploiting production was out of scope).

**Remediation.** See §6 C1. This is an architectural change (the "device-based, no
login" model is intentional per the brief), so it needs a product decision — but it
must be made before real patient data is trusted to the system.

---

### H1 — Unauthenticated disclosure of all users' PII (High)

**Component:** `backend/src/routes/users.ts:98-145`, `db/serialise.ts` (`rowToUser`)

**Description.** `GET /users` (list all), `GET /users?interest=` /`?search=`, and
`GET /users/:id` have **no** `requireUser`/`requireAdmin` guard, and the serializer
returns the full record including `email` and `role`:

```ts
// serialise.ts rowToUser → returns id, display_name, age, city, country,
//                          interests, created_at, email, role
usersRouter.get('/', (req, res) => { /* no guard */ ... res.json(all users) })
usersRouter.get('/:id', (req, res) => { /* no guard */ ... })
```

**Impact.** Any anonymous user can enumerate the entire user base and harvest, per
user: email address, city, country, age, and **disease interests** (i.e. sensitive
health-condition data — special-category personal data under GDPR), plus the id and
role that enable C1. Serious privacy breach and regulatory exposure for a health app.

**Evidence.** `routes/users.ts:98-145` (no guards); `db/serialise.ts` `rowToUser`
returns `email`/`role`; `types.ts:138-139` (`email?`, `role` on `User`).

**Remediation.** Require authentication for user reads; scope `GET /users/:id` to the
caller (or admin); make bulk `GET /users` admin-only; and **never** serialize `email`
or `role` in public responses (add a `toPublicUser` projection). The admin-only
workflow that needs all users should use a dedicated authenticated admin endpoint.

---

### H2 — Profile-overwrite IDOR on `PATCH /users/:id` (High)

**Component:** `backend/src/routes/users.ts:148-173`

**Description.** `PATCH /users/:id` validates the body but performs **no ownership
check** — it does not verify that `req.userId === req.params.id` (nor require an
identity at all). Any caller can overwrite any user's `display_name`, `age`, `city`,
`country`, and `interests`.

**Impact.** Cross-user data tampering: an attacker can rewrite arbitrary users'
profiles (e.g. deface display names shown on community posts, corrupt the
country/interest data the recommendation workflow relies on). `role`/`email` are not
writable here (good), so this is High rather than Critical.

**Evidence.** `routes/users.ts:148-173` — no `requireUser`, no owner comparison.

**Remediation.** Add `requireUser` and enforce `req.userId === req.params.id` (or
`isAdmin`) before applying the patch; 403 otherwise.

---

### H3 — Public, unthrottled AI endpoint → LLM cost-amplification / DoS (High)

**Component:** `backend/src/routes/ai.ts:77`, `backend/src/ai/llm.ts`

**Description.** `POST /ai/eligibility-check` is **public** (no `requireUser`) and each
call makes a paid OpenAI Chat Completions request (up to 700–800 tokens). There is no
rate limiting anywhere in the app (no `helmet`, `express-rate-limit`, or Traefik rate
middleware — confirmed by grep). `POST /ai/enhance-post` requires an identity, but
since identity is a free, spoofable header (C1) that is not a meaningful barrier.

**Impact.** An attacker can loop requests to run up an unbounded OpenAI bill
(financial DoS) and/or exhaust the single-process backend's capacity, degrading the
app for real users. Because the trial id is validated first, the attacker can also
enumerate which trial ids exist.

**Evidence.** `routes/ai.ts:77-101` (public route); `ai/llm.ts:156-181` (OpenAI call
per request); no rate-limit dependency in `backend/package.json`.

**Remediation.** Add per-IP (and, once C1 is fixed, per-user) rate limiting via
`express-rate-limit` or a Traefik `rateLimit` middleware, tighter on `/ai/*`. Cap
daily spend on the OpenAI key. Consider requiring authentication for AI endpoints.

---

### M1 — Missing HTTP security headers (Medium)

**Component:** `frontend/nginx.conf`, `docker-compose.yml` (Traefik), `backend/src/app.ts`

**Description.** No security headers are set anywhere. The backend has no `helmet`;
`nginx.conf` sets only cache headers; Traefik defines no `headers` middleware. Live
check of `https://czajka.aibr.cz/` returns none of `Content-Security-Policy`,
`X-Frame-Options`/CSP `frame-ancestors`, `X-Content-Type-Options`, `Referrer-Policy`,
or `Permissions-Policy`.

**Impact.** The PWA can be framed by any site (**clickjacking**); no CSP means an
injected script (e.g. via a future XSS in user-generated community content) runs
unrestricted; missing `X-Content-Type-Options: nosniff` allows MIME-sniffing.

**Evidence.** `frontend/nginx.conf` (cache headers only), no `helmet` in `app.ts`,
no `headers` middleware in `docker-compose.yml`.

**Remediation.** Add a Traefik `headers` middleware (applies to both frontend and API
from one place) or set headers in nginx + `helmet` on the backend: a restrictive
`Content-Security-Policy`, `X-Frame-Options: DENY` / CSP `frame-ancestors 'none'`,
`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`,
and a minimal `Permissions-Policy`.

---

### M2 — No HSTS (Medium)

**Component:** Traefik (`docker-compose.yml`), nginx

**Description.** Traefik redirects `web`→`websecure` (HTTP→HTTPS), but no
`Strict-Transport-Security` response header is set, so browsers are not told to force
HTTPS on subsequent visits.

**Impact.** A first-visit or network-level attacker can attempt SSL-strip / downgrade
before the redirect completes; the domain also cannot be HSTS-preloaded.

**Evidence.** `docker-compose.yml:28-30` (redirect only); no `stsSeconds` /
`Strict-Transport-Security` anywhere.

**Remediation.** Add HSTS via the same Traefik `headers` middleware
(`stsSeconds=31536000`, `stsIncludeSubdomains=true`, `stsPreload=true`) once HTTPS is
confirmed stable across all subdomains.

---

### M3 — No rate limiting / brute-force protection (Medium)

**Component:** Backend, app-wide

**Description.** Beyond the AI-specific concern in H3, no endpoint is rate-limited.
Given the guessable-id identity model, endpoints like `GET /users`, `POST /users`
(user creation), notifications, and community posting can be hammered with no throttle.

**Impact.** Enables enumeration, spam/abuse of community content, and volumetric DoS
against the single-process synchronous SQLite backend.

**Evidence.** No `express-rate-limit`/`helmet`/Traefik `rateLimit` present.

**Remediation.** Global baseline rate limit (Traefik `rateLimit` middleware or
`express-rate-limit`) plus stricter buckets on write and AI routes.

---

### M4 — Internal error messages leaked to clients (Medium)

**Component:** `backend/src/app.ts:68-71`

**Description.** The final error handler returns the raw exception message:

```ts
const message = err instanceof Error ? err.message : 'Internal server error'
res.status(500).json({ error: message })
```

**Impact.** Unhandled errors (e.g. SQLite constraint text, file paths, stack-derived
messages) are disclosed to clients, aiding reconnaissance.

**Evidence.** `app.ts:68-71`.

**Remediation.** In production, return a generic `{ error: 'Internal server error' }`
and log the detail server-side (gated on `NODE_ENV`).

---

### M5 — `.env` secrets file world-readable (Medium)

**Component:** Host `/root/clinicalmatch/.env`

**Description.** The production `.env` (which holds `OPENAI_API_KEY` and other config)
is mode **0644** (`-rw-r--r--`) — readable by every local account.

**Impact.** Any non-root local user or compromised low-privilege process can read the
OpenAI API key and other secrets. Defense-in-depth issue (the box is currently
single-tenant root, which limits real exposure today).

**Evidence.** `ls -la /root/clinicalmatch/.env` → `-rw-r--r-- root root`.

**Remediation.** `chmod 600 /root/clinicalmatch/.env` (and any sibling secret files).
Non-destructive and reversible; safe to apply immediately.

---

### M6 — Container hardening gaps (Medium)

**Component:** `docker-compose.yml`, live `docker inspect`

**Description.** From `docker inspect` of the running stack:
- `frontend` (nginx) and `traefik` run as **root** inside the container
  (`User=""`); only `backend` drops to `node` (good).
- No `security_opt: [no-new-privileges:true]`, no `cap_drop: [ALL]`, no
  `read_only: true` rootfs on any service.
- **No healthchecks** on any service (`restart: always` can't detect a hung-but-alive
  process).

**Impact.** A container-escape or in-container compromise has more privileges than
necessary; a wedged process is never auto-restarted.

**Evidence.** `docker inspect` → `User=`, `CapDrop=[]`, `SecurityOpt=[]`,
`ReadonlyRootfs=false`, `Health=none` for frontend/traefik (backend `User=node`).

**Remediation.** Add `security_opt: ["no-new-privileges:true"]` and `cap_drop:
["ALL"]` to all services; run nginx as an unprivileged image
(`nginxinc/nginx-unprivileged`) or set a non-root user; add `read_only: true` with
explicit `tmpfs` where needed; add container `healthcheck`s (backend `GET /health`
already exists).

---

### L1 — Any identity can toggle any notification's read state (Low)

**Component:** `backend/src/routes/notifications.ts:107-125`

**Description.** `PATCH /notifications/:id` has no ownership check (comment even says
"open to any user"). Any caller can mark any notification (including another user's
recommendation record) read/unread.

**Impact.** Low — no data disclosure or destruction, only a boolean flip on records
that are mostly global announcements; but it is unauthorized state change.

**Evidence.** `routes/notifications.ts:107-125`.

**Remediation.** Require identity; for user-scoped notifications enforce
`user_id === req.userId` (or admin); leave global-announcement read state client-local.

---

### L2 — No container log rotation (Low)

**Component:** `docker-compose.yml`

**Description.** No `logging` driver limits are configured; container stdout/stderr
grows unbounded on the 75 GB root FS.

**Impact.** Slow disk-exhaustion / availability risk over time.

**Evidence.** `docker-compose.yml` — no `logging:` block.

**Remediation.** Add `logging: { driver: json-file, options: { max-size: 10m,
max-file: "3" } }` (or configure the daemon default).

---

### L3 — No maximum length on user-generated content (Low)

**Component:** discussion/reply/message Zod schemas

**Description.** Content fields validate `min(1)` but set no `max()`. Combined with
the lack of rate limiting (M3), a client can store very large / many records.

**Impact.** Storage-abuse / cost, potential UI degradation.

**Evidence.** `routes/discussions.ts`, `routes/replies.ts`, `routes/groups.ts`
message schemas (`.min(1)`, no `.max()`).

**Remediation.** Add sensible `.max()` bounds (e.g. 5–10 KB) to content fields.

---

### L4 — `CORS_ORIGIN` silently defaults to localhost (Low)

**Component:** `backend/src/config.ts:18-21`

**Description.** A blank `CORS_ORIGIN` in `.env` degrades to
`http://localhost:5173`. This fails *safe* (real browsers on the prod domain would be
blocked), but a misconfiguration would silently break the app rather than warn, and
the pattern invites a future permissive default.

**Impact.** Low — availability foot-gun, not a direct vulnerability.

**Evidence.** `config.ts:18-21`, `.env.example:22-24`.

**Remediation.** In production require `CORS_ORIGIN` explicitly (fail fast if unset);
never default it to a wildcard.

---

### Informational

- **I1 — SQL injection: not vulnerable.** All queries use better-sqlite3 bound
  parameters (`?` / named `@param`), including the dynamic filter builder in
  `db/trials.ts` (`buildWhere` parameterizes every value; only the *column names* are
  static string literals). The one place that interpolates identifiers,
  `db/index.ts` `ensureColumn`, uses hardcoded constant table/column names, not user
  input. No string concatenation of request data into SQL was found.
- **I2 — No SAST/secret/image scanners in CI.** Semgrep, Trivy/Grype, gitleaks, and
  Checkov were not runnable here and are not in the pipeline. Recommend adding them.
- **I3 — Secrets hygiene good.** `.env` is git-ignored (`.gitignore`), absent from
  git history (checked), and the OpenAI key is server-side only — it is **not** in
  the frontend bundle (only `VITE_API_URL` is a build arg). No hardcoded credentials
  found in source.
- **I4 — Prompt injection.** User-supplied fields (`condition`, `treatment`,
  `message`) are embedded in LLM prompts. Blast radius is low: outputs are
  strict-schema-validated, informational-only, not stored, and not used for
  authorization. Worth a note in the AI safety framing.
- **I5 — Dependencies clean.** `npm audit` reports 0 vulnerabilities in both backend
  and frontend.
- **I6 — Network exposure good.** Only Traefik publishes host ports (80/443).
  n8n (5678) and Mailpit (8025) are bound to `127.0.0.1`; Ollama (11434) has no host
  port. Traefik runs with no `--api`/`--api.insecure`/dashboard flags. Docker socket
  is mounted read-only.
- **I7 — CSRF not exploitable.** Identity is a custom request header with no cookies
  or server sessions, so a cross-site request cannot silently carry the victim's
  identity (and CORS is restricted). Standard CSRF does not apply. (The flip side is
  that the header provides no authentication — see C1.)

---

## 6. Recommended fixes

**C1 (Critical) — Introduce real authentication.** Options, in rough order of effort:
1. **Signed identity token.** Keep the device-identity UX but issue a signed token
   (e.g. HMAC/JWT with a server secret) at first `POST /users`; require and verify it
   on every request instead of trusting `x-user-id`. The server derives `userId` from
   the verified token, never from a plain header.
2. **Session-based auth** (httpOnly, Secure, SameSite=Strict cookie) with a minimal
   login/registration — the more conventional choice if accounts become first-class.
3. **Interim compensating controls** (do *now*, even before the redesign): put the
   admin surface (`POST/PATCH/DELETE /trials`, `/groups`, `/notifications`,
   `/admin/sync`) behind a Traefik `basicAuth` (or IP-allowlist) middleware so admin
   endpoints are not reachable by an anonymous header. This does not fix user
   impersonation but stops the anonymous-admin takeover immediately.

**H1** — Guard user reads; add a `toPublicUser` projection that omits `email`/`role`;
make bulk listing admin-only.
**H2** — `requireUser` + `req.userId === :id` (or admin) on `PATCH /users/:id`.
**H3 / M3** — Add `express-rate-limit` (or Traefik `rateLimit`), strictest on `/ai/*`
and write routes; set an OpenAI spend cap.
**M1 / M2** — One Traefik `headers` middleware applied to both routers: CSP,
`X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, and HSTS.
**M4** — Generic 500 body in production; log details server-side.
**M5** — `chmod 600 .env`.
**M6** — `no-new-privileges`, `cap_drop: [ALL]`, unprivileged nginx, healthchecks.
**L1–L4** — ownership check on notification PATCH; log-rotation limits; `max()` on
content; require `CORS_ORIGIN` in prod.
**I2** — Add Semgrep + Trivy + gitleaks + Checkov to CI.

---

## 7. Immediate actions (do first)

1. **Restrict the admin surface now (compensating control for C1).** Add a Traefik
   `basicAuth` middleware to the backend router (or an IP allowlist) so
   `POST/PATCH/DELETE` trial/group/notification and `/admin/sync` endpoints require a
   credential no anonymous header can satisfy. Verify the app still works, then plan
   the full auth redesign (§6 C1).
2. **`chmod 600 /root/clinicalmatch/.env`** (M5) — non-destructive, reversible, safe
   to apply immediately.
3. **Add rate limiting** on `/ai/*` (H3) and cap the OpenAI key's monthly spend to
   bound financial-DoS exposure.
4. **Stop leaking PII (H1)** — remove `email`/`role` from public user responses and
   gate bulk `GET /users`.

I did **not** apply any of these automatically: #1 and the C1 redesign are
outward-facing/architectural product decisions, and the live stack is running with
real (if sparse) user data. I recommend confirming the approach, then implementing
behind tests. I'm ready to implement any of the low-risk fixes (M5 chmod, security
headers, rate limiting, PATCH guards, error sanitization) on request — each with a
failing-test-first change and a `docker compose up -d --build` verification.

---

## 8. Residual risks

- **Auth redesign is the linchpin.** Until C1 is resolved, all other server-side
  guards are only as strong as an unverified header. Compensating controls (§7 #1)
  reduce but do not eliminate the impersonation risk.
- **No automated scanning in CI.** Semgrep/Trivy/gitleaks/Checkov could not be run in
  this environment; latent issues those tools would catch (transitive-dep CVEs,
  image-layer CVEs, IaC misconfigs) are unassessed. Add them to the pipeline.
- **Live exploitation not verified.** Per scope, findings are from static/config
  evidence and read-only inspection; no finding was confirmed by exploiting
  production. The C1/H1/H2 code paths are unambiguous, but exact runtime behavior of
  the *currently deployed* backend image (root `CLAUDE.md` notes it predates
  2026-07-16) was not exercised.
- **GDPR / special-category data.** Disease interests + emails are personal health
  data; H1 (and C1) likely constitute reportable exposure. Legal/DPO review advised
  before real-patient rollout.
- **Adjacent stacks.** n8n and the AI-services stack share the Docker network and the
  n8n workflow authenticates as admin; their own review is out of scope here but
  inherits C1's trust assumptions.

---

*Report generated 2026-07-16. No secrets are included. Conclusions are backed by the
cited source files, `docker inspect`/`docker ps` output, `npm audit`, and git history
inspection. Live exploitation against production was intentionally avoided.*

<br>

---
---

# CI/CD Pipeline — Setup & Operations

**Added:** 2026-07-16
**Scope:** Automated test-on-push + safe deploy-on-green to the VPS
(`czajka.aibr.cz`). Complements the security report above.

## 1. Prior state

- **Remote:** `git@github.com:czajeczka/clinicalmatch.git`, single `main` branch.
- **CI/CD:** none — no `.github/workflows`, no deploy scripts.
- **Deploys:** manual, on the box — `docker compose up -d --build` from
  `/root/clinicalmatch`. The server checkout is the *same* repo and was **dirty**
  (uncommitted WIP), i.e. the running code did not correspond to any committed SHA.
- **Runtime:** Node 24; backend health at `/health` (public `/api/health`); named
  volumes `backend-data` (SQLite) + `letsencrypt` persist across rebuilds.

## 2. Chosen design & why

**SSH deploy from GitHub-hosted runners** — *not* a self-hosted runner.
A self-hosted runner executes workflow code on the production host, and the deploy
user must be in the `docker` group (≈ root); any malicious PR or compromised
third-party action would then run on the live box. With SSH deploy, all build/test
runs in ephemeral GitHub infrastructure and the server only ever runs one vetted,
forced-command-restricted script. The deploy key **cannot** open a shell — it can
only ask the server to deploy a specific Git SHA.

**Runtime secrets stay on the server.** The production `.env` already lives on the
VPS and is the source of truth for `OPENAI_API_KEY`, `DOMAIN`, etc. The deploy does
`git checkout <sha>` + `docker compose up -d --build`, reading that local `.env`. So
application secrets **never traverse GitHub Actions at all** — strictly better for
secret hygiene than injecting them per-deploy. GitHub Secrets hold *only* the SSH
connection material. (If you later prefer CI-managed runtime secrets, see §8.)

## 3. Flow

```
 push / PR ──► CI (test.yml)
                 ├─ backend:  npm ci · lint · format:check · typecheck · vitest · build · npm audit
                 ├─ frontend: npm ci · lint · format:check · typecheck · vitest · build · npm audit
                 ├─ security: Trivy (vuln+secret, fail HIGH/CRIT) · Checkov (IaC, soft-fail)
                 └─ docker-build: build both prod images (no push)
                          │
             all jobs green?  ── no ──► stop (nothing deploys)
                          │ yes  AND  branch == main
                          ▼
              Deploy (deploy.yml, on: workflow_run "CI" completed)
                 ├─ checkout the exact tested SHA
                 ├─ write SSH key + pinned known_hosts (masked, never echoed)
                 ├─ ssh deploy_user@host "<SHA>"   ──►  server forced command
                 │                                        └─ deploy/deploy.sh <SHA>
                 │                                              guard clean tree
                 │                                              fetch + checkout SHA
                 │                                              docker compose build (tag=SHA)
                 │                                              idempotent migrate
                 │                                              docker compose up -d
                 │                                              healthcheck FE + BE
                 │                                              └─ FAIL ⇒ rollback to prev SHA
                 └─ independent post-deploy healthcheck from the runner
```

## 4. Files added / changed (committed artifacts)

| File | Purpose |
| --- | --- |
| `.github/workflows/test.yml` | **CI** — backend + frontend (lint/format/typecheck/test/build/audit), Trivy + Checkov scans, Docker build validation. Runs on every push + PR. |
| `.github/workflows/deploy.yml` | **Deploy** — triggers on **successful** CI via `workflow_run`, `main` only; SSH to the VPS; `production` environment; concurrency-guarded; post-deploy healthcheck. |
| `deploy/deploy.sh` | Server-side safe deploy: clean-tree guard → fetch/checkout SHA → build (SHA-tagged) → idempotent migrate → `up -d` → healthcheck → **rollback on failure**. |
| `deploy/ssh-forced-command.sh` | Forced command pinned to the deploy key: accepts only a bare Git SHA, then runs `deploy.sh`. No shell, no arbitrary commands. |
| `docker-compose.yml` | Images tagged `:${IMAGE_TAG:-latest}`; `GIT_SHA`/`SENTRY_RELEASE` passed to backend; `VITE_APP_VERSION` build arg; **healthchecks** added to backend + frontend. |
| `frontend/Dockerfile` | Declares `VITE_APP_VERSION` build arg. |
| `.env.example` | Documents `IMAGE_TAG`/`GIT_SHA`/`SENTRY_RELEASE` (deploy-managed). |

`vitest run` already covers unit + integration (`ai.integration.test.ts`) + the e2e
golden-path smoke (`e2e.test.ts`) against an in-memory DB, so a single `npm test` is
the unit+integration+e2e gate.

## 5. Required GitHub Secrets

Set under **Repo → Settings → Secrets and variables → Actions**. Never commit these.

| Secret | Example / notes |
| --- | --- |
| `SSH_HOST` | `65.21.50.186` (or `czajka.aibr.cz`) |
| `SSH_USER` | `deploy` (the least-privilege deploy account) |
| `SSH_PRIVATE_KEY` | The **private** key of the CI deploy keypair (ed25519). Paste the full PEM. Auto-masked in logs. |
| `SSH_KNOWN_HOSTS` | Output of `ssh-keyscan -t ed25519 <host>` — pins the server host key so the runner can't be MITM'd. |
| `DEPLOY_PATH` | Where the checkout lives, e.g. `/home/deploy/clinicalmatch`. (The forced command also hardcodes this; kept as a secret for documentation/manual runs.) |

Runtime app secrets (`OPENAI_API_KEY`, …) are intentionally **not** here — they stay
in the server `.env` (§2).

## 6. One-time server setup (run on the VPS)

> These steps create a user and change SSH authorized_keys — per the root
> `CLAUDE.md` that is a "STOP and confirm" class of change, so they are documented
> here for you to run/approve rather than executed automatically.

```bash
# 1) Least-privilege deploy user, able to run docker (docker group ≈ root — the
#    forced command below is what actually constrains the key).
sudo adduser --disabled-password --gecos "" deploy
sudo usermod -aG docker deploy

# 2) Give it a CLEAN checkout at DEPLOY_PATH (named volumes persist regardless of
#    path, so this does not touch the live DB/certs).
sudo -u deploy git clone git@github.com:czajeczka/clinicalmatch.git /home/deploy/clinicalmatch
sudo -u deploy cp /root/clinicalmatch/.env /home/deploy/clinicalmatch/.env   # move secrets over
sudo chown deploy:deploy /home/deploy/clinicalmatch/.env
sudo -u deploy chmod 600 /home/deploy/clinicalmatch/.env

# 3) CI deploy keypair (generate on your workstation, NOT on the server):
#      ssh-keygen -t ed25519 -f ci-deploy -C "ci-deploy@clinicalmatch" -N ""
#    Put the PRIVATE key in the SSH_PRIVATE_KEY GitHub secret. Install the PUBLIC
#    key on the server, pinned to the forced command:
sudo -u deploy mkdir -p /home/deploy/.ssh && sudo -u deploy chmod 700 /home/deploy/.ssh
# authorized_keys line (one line):
#   command="/home/deploy/clinicalmatch/deploy/ssh-forced-command.sh",no-port-forwarding,no-agent-forwarding,no-X11-forwarding,no-pty ssh-ed25519 AAAA...PUBLIC... ci-deploy@clinicalmatch

# 4) Pin host key for the SSH_KNOWN_HOSTS secret:
ssh-keyscan -t ed25519 65.21.50.186
```

**Precondition — the current dirty checkout.** `deploy.sh` refuses to run over
uncommitted **tracked** changes (it would otherwise discard them). Before the first
CI deploy, the WIP currently in `/root/clinicalmatch` must be committed (or discarded)
so `main` reflects the running code. Note also that `backend/CLAUDE.md` and
`backend/src/routes/users.test.ts` currently fail `prettier --check`, so **run
`npm run format` in each app and commit** or CI's `format:check` step will (correctly)
fail. Migrating the deploy path to the `deploy` user (step 2) sidesteps touching
`/root/clinicalmatch` directly.

## 7. How the "no deploy on failed tests" guarantee works

- `deploy.yml` triggers on `workflow_run` for the **CI** workflow's *completion*,
  and its job `if:` requires `github.event.workflow_run.conclusion == 'success'`
  **and** `head_branch == 'main'`. A failed or non-main CI run yields no deploy job.
- CI `conclusion == success` requires **every** job (backend, frontend, security,
  docker-build) to pass, so a lint/test/build/scan failure blocks deploy.
- Belt-and-suspenders: `deploy.sh` healthchecks and self-rolls-back, and `deploy.yml`
  runs an **independent** post-deploy healthcheck so a bad deploy still turns the
  Actions run red.
- Verified locally: workflow YAML parses, `deploy.sh`/wrapper pass `bash -n`,
  `docker compose config` validates, and backend `lint`/`typecheck` pass
  (`format:check` correctly flags the WIP files above).

## 8. Rollback procedure

**Automatic:** if the post-`up` healthcheck fails, `deploy.sh` checks out the
previously-deployed SHA, rebuilds, `up -d`, and re-healthchecks — exit 10 = rolled
back, 11 = rollback also failed (manual intervention). Because images are tagged by
SHA and volumes are external, rollback is a clean rebuild of the last-good commit; no
registry is required.

**Manual:**
```bash
sudo -u deploy DEPLOY_PATH=/home/deploy/clinicalmatch \
  /home/deploy/clinicalmatch/deploy/deploy.sh <known-good-sha>
```
or re-run the last green **Deploy** action for that SHA from the Actions tab.

## 9. Releases / traceability

`deploy.sh` derives, from the deployed Git SHA:
`IMAGE_TAG` (SHA[:12], the Docker image tag), `GIT_SHA` (full SHA, exposed to the
backend and baked into the frontend as `VITE_APP_VERSION`), and `SENTRY_RELEASE`
(= full SHA, ready to wire to Sentry when added). Every production deploy is
therefore traceable from the Actions log to an exact commit and image tag.

## 10. Recommended branch protection (GitHub → Settings → Branches → `main`)

- **Require a pull request before merging** (≥1 review).
- **Require status checks to pass:** select `Backend …`, `Frontend …`,
  `Security scans …`, `Docker image build validation`.
- **Require branches up to date before merging.**
- **Block force-pushes** and **block deletions** on `main`.
- Optionally add required reviewers / a wait timer on the `production`
  **Environment** for a human gate before deploy.

CLI equivalent (run with a `gh` token that has admin on the repo):
```bash
gh api -X PUT repos/czajeczka/clinicalmatch/branches/main/protection \
  -F required_pull_request_reviews.required_approving_review_count=1 \
  -F required_status_checks.strict=true \
  -f 'required_status_checks.contexts[]=Backend (lint · typecheck · test · build)' \
  -f 'required_status_checks.contexts[]=Frontend (lint · typecheck · test · build)' \
  -f 'required_status_checks.contexts[]=Security scans (Trivy · Checkov)' \
  -f 'required_status_checks.contexts[]=Docker image build validation' \
  -F enforce_admins=true -F restrictions=null -F allow_force_pushes=false -F allow_deletions=false
```

## 11. Activation checklist

1. `npm run format` in `backend/` and `frontend/`; commit CI files + formatting.
2. Do the §6 server setup (deploy user, key + forced command, clean checkout, move
   `.env`); add the five GitHub Secrets.
3. Push the workflows to `main` (required for `workflow_run` to fire).
4. Configure branch protection (§10) and, optionally, the `production` environment.
5. Push a trivial change → watch CI go green → watch Deploy run → confirm
   `https://czajka.aibr.cz` + `/api/health` healthy.

*No SSH keys, tokens, or real `.env` are committed. Deploys are auditable from the
Actions logs; the deploy key is constrained to a single forced command.*
