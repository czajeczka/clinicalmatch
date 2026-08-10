# CLAUDE.md — ClinicalMatch frontend

Standing guide for the `frontend/` app. Read the root `CLAUDE.md` for the whole
project and its engineering rules; this file is the frontend-specific contract.
`README.md` has the fuller tour; this file is the working rules.

**Keep this file current:** when you add a screen, change data flow, or change
the run/test workflow, update this file in the **same** change.

## Stack

React 19 + TypeScript, Vite 8, TailwindCSS v4 (tokens in `src/index.css`),
react-router 7, vite-plugin-pwa. Vitest + Testing Library, oxlint, Prettier.
Self-hosted fonts (Fraunces / Inter / IBM Plex Mono).

## Commands

```bash
npm install
npm run dev          # vite dev server, http://localhost:5173
npm run build        # tsc -b + vite build (generates the PWA service worker)
npm run preview
npm test             # vitest run
npm run typecheck    # tsc -b --noEmit
npm run lint         # oxlint
npm run format       # prettier --write .
```

Env: copy `.env.example` → `.env` and set `VITE_API_URL` (defaults to
`http://localhost:3001` if unset). Never commit `.env`.

## Backend integration (chunk 11)

The app now calls the real backend for all **non-AI** data:

- `src/lib/apiClient.ts` — typed `fetch` wrapper. Reads `VITE_API_URL`, attaches
  the device identity as the **`x-user-id`** header on every request, and throws
  `ApiError` on non-2xx (so `useAsync` / `useAiAction` error states light up).
- `src/mock/mockApi.ts` (the `api` object) is the single call site. Its non-AI
  methods (trials, groups, discussions, replies, saved trials, memberships,
  users, notifications) call `apiClient`. Screens/store import `api` — they do
  not call `fetch` directly.
- `src/store/store.tsx` holds identity + **saved-trial ids** and **joined-group
  ids** (backend-hydrated when a user is known; optimistic on toggle with revert
  on failure; mirrored to localStorage for offline resilience). Community
  content (discussions/replies) is **not** cached in the store — Board and
  Thread fetch it per-screen via `useAsync` and reload after mutations.
- Onboarding `POST /users` (fire-and-forget) persists the device identity so the
  backend can resolve `author_name`; Profile interest edits `PATCH /users/:id`.

### AI features — live vs. still mocked

- **Live (seminar 6):**
  - `findMatchingTrials` (**the primary AI feature — a recommendation engine**
    → `POST /ai/find-matching-trials`, **reasoned by OpenAI**). The AI
    Assistant's "Eligibility check" tab (`pages/Assistant.tsx` → `SelfCheck`)
    takes only the patient profile (age, gender, diagnosed condition, optional
    treatment) — **no trial selector** — and renders a ranked list of
    `TrialMatchCard`s (title, match %, verdict badge, explanation, matched /
    missing criteria, **View Trial** → `/trials/:id`). Empty result → a calm
    "no strong matches" card.
  - `selfCheck` (single-trial eligibility check → `POST /ai/eligibility-check`,
    OpenAI) — kept in the API for deep-linked "check this trial" flows;
    `ConfidenceMeter` renders its `probability` + `verdict`.
  - `enhancePost` (community post assistant → `POST /ai/enhance-post`, OpenAI).
  - `askTrial` (**grounded "Ask about this trial" Q&A** → `POST /ai/ask`, RAG on
    OpenAI). Used by `pages/Assistant.tsx` → `AskTrial` (pick a trial + question)
    and `pages/TrialDetail.tsx`. Sends `{ trial_id, question }`; the backend
    grounds the answer in that trial's own text and returns
    `TrialAnswer { answer, citedSection, note }`. The Ask button is disabled on
    an empty question; errors fall back to the calm "couldn't answer" card.

  All call the real backend via `apiClient`, route through the shared LLM
  abstraction layer with validated JSON and a calm 502 fallback, and carry the
  informational-only disclaimer. "Unlikely" stays neutral grey, never red.
- **Still mocked — deferred (do NOT wire to the backend here):**
  `summariseTrial`, `explainCriteria` → `TODO: LLM API (seminar 6)`. They keep
  the informational-only framing, the retry-once-then-fallback behaviour, and
  the `FAILTEST` escape hatch. Community posting works fully without the AI.

## Admin role

Two roles: `user` (default) and a single predefined `admin`. There is no login —
role is resolved from the backend by `store.tsx`, which fetches
`GET /users/:id` for the current `x-user-id` and exposes `isAdmin`.

- `pages/Admin.tsx` (`/admin`) — the Admin Panel: manage trials, support groups,
  and announcements (create/edit/delete), each via `api.*` admin calls. Guarded
  client-side (redirects non-admins) **and** server-side (every call is an admin
  endpoint returning 403 otherwise — the UI gate is convenience, not security).
- The **Admin** tab in `BottomNav` and moderation controls in `Thread` (edit/
  delete any post, edit/delete any reply) render only when `isAdmin`.
- To act as admin, the device identity must be the seeded admin id (`u-admin`);
  no API path can grant `role='admin'`.

## Conventions

- **Safety UX (from the brief):** every AI surface shows the informational-only
  disclaimer; the "unlikely" verdict is neutral grey (`#8A8F8C`), never red.
- **States:** every data screen handles loading (skeletons), empty (directive
  copy), and error (calm retry). Offline shows a banner; AI/search controls read
  "Unavailable offline". _(Runtime caching of API GETs for full offline data is
  a known follow-up — the service worker currently precaches the app shell.)_
- **Structure:** `pages/` (11 screens), `components/` (design system + domain),
  `layout/` (shell, nav, header), `store/`, `hooks/`, `lib/`, `mock/`.

## Community (Support)

The Support section is a full peer-support community platform. Data that the
backend models is real; the richer social layer lives in `lib/community.ts` —
a **deterministic, device-local layer** (seeded mock data + localStorage), so
no backend/schema changes were needed.

- **Real (backend):** communities list + join/leave (`getGroups`,
  memberships), the discussion feed and posts (`getGroupDiscussions`,
  `createDiscussion` with title/body/tags/summary), comments (`replies`), the
  AI post assistant (`enhancePost` → `/ai/enhance-post`), the **real member
  roster + roles** (`getGroupMembers` → `/groups/:id/members`, `GroupMembers`
  component behind the Board's Members tab — moderators first, role badges),
  and the member-gated **community chat** (`getGroupMessages` /
  `postGroupMessage` → `/groups/:id/messages`), surfaced by the `GroupChat`
  panel in the `Board` sidebar. The chat only fetches when the device is a
  member (non-members see a join prompt; the backend also enforces 403);
  posting reloads the thread. Plus **invitations**: members invite others via
  the `InviteDialog` on the Board Members tab (`searchUsers` →
  `inviteToGroup`), and invitees accept/decline in the `InvitationsInbox` at the
  top of the Communities page (`getInvitations` / `acceptInvitation` /
  `declineInvitation`); accepting calls the store's `markJoined` so the chat and
  Board gates unlock immediately. NB: the real member roster is distinct from
  the local-mock member _directory_ below, which still powers buddy discovery.
- **`lib/community.ts` (local layer):** reactions (❤️ Support · 🤗 Hug · 🙏
  Thinking of you · 💙 Helpful), reports, community meta (cover gradient, online
  count, moderators, guidelines), member directory + profiles, buddy candidates
  - requests, meetups, the 8 post tags, and the anonymous-post convention. All
    seeded from stable ids and persisted per device. `TODO:` promote to real
    endpoints in a future backend seminar.
- **Pages:** `Support` (community list + search + safety notice + pending
  invitations inbox), `Board`
  (community home with **Discussions / Members** tabs: cover, safety notice,
  search over discussions/members/tags, create post, pinned, trending, feed,
  chat, meetups, real member roster, rules), `Buddy`
  (`/support/buddies` — filter + send requests), `Thread` (post detail with
  reactions + reporting).
- **Components:** `CommunityCard`, `CommunityCover`, `PostCard`, `ReactionBar`,
  `ReportDialog`, `MemberCard`, `MemberProfileSheet`, `MeetupCard`, `GroupChat`
  (member-gated community chat), `GroupMembers` (real roster + role badges),
  `InvitationsInbox` (accept/decline pending invites), `InviteDialog` (search +
  invite members), `SafetyNotice`, `Avatar`, and the extended `ComposeSheet`
  (tags, anonymous, AI). Every community surface shows the peer-support safety
  notice.

## Dashboard (Home)

The Home dashboard is the app's production-grade landing surface. It composes:

- `layout/DashboardTopBar` — the top navigation bar (Home only): brand, a
  **global search** that deep-links into `/trials?query=…`, a **notifications**
  popover (reuses `getNotifications` / `markNotificationRead`), and an
  **account menu** with the theme toggle (`useTheme`) and admin link. All data
  and navigation reuse existing routes/APIs — no backend changes.
- `components/Popover` — accessible dropdown (Escape + click-outside to close)
  used by the top bar.
- `components/FeatureCard` — premium action card (tinted icon tile, title,
  copy, animated arrow) for Quick Actions.
- `components/MedicalIllustration` — self-contained, theme-aware hero SVG.
- Hero **live platform statistics** (active trials, recruiting now, countries,
  disease areas) come from the existing `getTrialsPage` (total counts, `limit:1`)
  and `getFacets` endpoints. Trial grids reuse `TrialCard`; personal metrics
  reuse `StatTile`. `Home.test.tsx` is a mounting smoke test.
