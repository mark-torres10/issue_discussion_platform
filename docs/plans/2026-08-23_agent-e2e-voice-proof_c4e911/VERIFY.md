# Voice E2E verification — 2026-08-23

## Executive summary

On this VM we drove the mock participant through the **local** Next.js UI (`localhost:3000`) against the **in-memory** Study API (`127.0.0.1:8000`, `commit: null`). After resetting API memory and aligning the browser host with Next’s invite redirects, **all 14 Playwright steps passed**, including WebRTC voice UI (`voice-state` + `remote-avatar-audio`). Screenshot and headed video were captured.

This is **not** full production proof: no Postgres persistence, no Supabase rows, no LangSmith URL for a **deployed** conversation, and production Vercel `main` still lacks WebRTC. The PR 13 preview build includes WebRTC but is behind Vercel SSO, so this VM cannot drive it without a bypass secret. Production Railway `/health` and `/ready` are healthy (`commit: fecfc4055ec1b93e24854845a5982dda91fecc16` rechecked 2026-08-23). The public demo invitation still returns `writer_role: read_only`. Operators can mint a writer invitation with `scripts/seed_writer_invitation.py` once `DATABASE_URL` is available.

The committed `voice-walkthrough.webm` has VP8 video plus an Opus audio stream muxed from `scripts/fixtures/mock-participant-turn.wav`, because Playwright `recordVideo` does not capture microphone audio.

---

## Run metadata

| Field | Value |
| --- | --- |
| Verification timestamp (UTC) | `2026-08-23T15:44:02.860Z` |
| VM | Cloud agent workspace |
| Driver | `node /workspace/scripts/agent_voice_e2e.mjs` (headed, `DISPLAY=:1`) |
| UI origin | `http://localhost:3000` |
| API origin | `http://127.0.0.1:8000` |
| Invitation token | `demo-campus-speech-001-invitation-token-for-contract-tests` (masked in artifacts) |
| Session identifier (public) | `demo-campus-speech-001` (`issue.issue_id` in API responses) |
| UI env | `ui/.env.local` created with `NEXT_PUBLIC_STUDY_API_ORIGIN=http://127.0.0.1:8000` (gitignored) |
| API mode | In-memory (`STORAGE_MODE=memory`); `/health` returns `"commit": null` |

### Command used (successful run)

```bash
# API restarted with empty in-memory state immediately before the run
cd /workspace/scripts
DISPLAY=:1 \
E2E_UI_ORIGIN=http://localhost:3000 \
E2E_API_ORIGIN=http://127.0.0.1:8000 \
E2E_INVITATION_TOKEN=demo-campus-speech-001-invitation-token-for-contract-tests \
E2E_HEADED=1 \
node /workspace/scripts/agent_voice_e2e.mjs
```

```bash
cd /workspace/backend
E2E_API_ORIGIN=http://127.0.0.1:8000 uv run python ../scripts/collect_session_proof.py
```

---

## Proof layers

| Layer | Result | Notes |
| --- | --- | --- |
| Playwright driver (`e2e-results.json`) | **PASS** (14/14) | All steps green after host + API reset |
| WebRTC voice UI | **PASS** | `voice-state` visible, `remote-avatar-audio` count=1, header shows “Connected” |
| Screenshot | **PASS** | `images/after/voice-conversation.png` |
| Video | **PASS** | `images/after/voice-walkthrough.webm` (headed, ~13s) |
| Local API health/ready (`railway-proof.json`) | **PASS** | `status: ok`, `commit: null` |
| Session + transcript (local) | **PASS** | `status: active`, `writer_role: writer`, 1 AI opening turn |
| Supabase (`supabase-rows.json`) | **SKIP** | `DATABASE_URL` unset (expected for memory mode) |
| LangSmith (`langsmith-trace.json`) | **PARTIAL** | Local `session_lifecycle` trace exists in `issue-discussion-local`; see LangSmith section below |
| Production Railway health | **PASS** | See below |
| Production voice E2E | **NOT RUN** | Vercel prod lacks WebRTC; demo token is `read_only` on Railway |
| `TRACE_EXPORT_ENABLED` on Railway | **UNKNOWN** | Not exposed via `/health` or `/ready`; operator must check Railway env |

---

## Artifacts

| File | Description |
| --- | --- |
| `images/after/e2e-results.json` | Full step log; `passed: true` |
| `images/after/api-cookies.json` | Cookie domains `localhost`; capability/csrf masked |
| `images/after/railway-proof.json` | Local API health, session, transcript |
| `images/after/supabase-rows.json` | Skipped — no `DATABASE_URL` |
| `images/after/langsmith-trace.json` | Local demo LangSmith trace (`session_lifecycle`); not production export |
| `images/after/voice-conversation.png` | Conversation screen with voice controls |
| `images/after/voice-walkthrough.webm` | Headed recording of successful run |

---

## LangSmith (local demo only)

A real LangSmith run exists for this verification window, but it is **local/demo telemetry**, not production Railway export proof.

| Field | Value |
| --- | --- |
| Project | `issue-discussion-local` (default when `LANGSMITH_PROJECT` is unset; matches `backend/app/core/config.py`) |
| Run name | `session_lifecycle` |
| Thread id | `018f5a20-7c3a-7000-8000-000000000004` |
| Trace URL | [smith.langchain.com run](https://smith.langchain.com/o/3b2bdeab-659f-5eb4-965c-d2dc9d226a68/projects/p/1e852939-863e-4726-bdb3-fd4cd06fd3be/r/01a02f48-a0cb-7fb2-b8db-be38dc475e14?trace_id=01a02f48-a0cb-7fb2-b8db-be38dc475e14&start_time=2026-08-23T15:41:24.365626) |

Honest limits:

- This trace came from local/dev export (`revision_id` dirty, no `RAILWAY_GIT_COMMIT_SHA`). It is **not** proof that Railway production wrote the same run.
- `TRACE_EXPORT_ENABLED` on Railway production is still **unknown/off** from public endpoints; enabling it and re-running against Postgres is required for issue 11 production telemetry proof.
- The memory-mode E2E on this VM did not populate `telemetry_thread_id` in collector input, so `collect_session_proof.py` would still skip live lookup without `DATABASE_URL` or an explicit thread id. The committed `langsmith-trace.json` documents the known local trace manually.

---

## Production Railway (curl only)

Checked at verification time (no secrets):

```bash
curl -s https://api-production-198a.up.railway.app/health
# {"status":"ok","commit":"fecfc4055ec1b93e24854845a5982dda91fecc16"}

curl -s https://api-production-198a.up.railway.app/ready
# {"status":"ok"}
```

Demo invitation exchange on production (sanity check, not a full E2E):

```bash
curl -s -X POST https://api-production-198a.up.railway.app/v1/participant-access/exchange \
  -H "Content-Type: application/json" \
  -d '{"invitation_token":"demo-campus-speech-001-invitation-token-for-contract-tests"}'
# writer_role: read_only, status: pending
```

Implications:

- Production API is up and reports a real git commit (Postgres-backed deploy).
- The shared demo token’s writer lease is already held; `POST /v1/participant-session/start` would return `409 writer_conflict` for a new browser tab without writer transfer.
- `TRACE_EXPORT_ENABLED` cannot be confirmed from these endpoints; enabling export for a proof run requires Railway operator access (see `docs/runbooks/deploy/STUDY_API_ENV.md`).

---

## Deployed Vercel UI

- Default production URL: `https://issue-discussion-platform.vercel.app`
- That deployment does **not** include the WebRTC voice branch from this work; the driver’s `voice-state` / `remote-avatar-audio` selectors will not mount there.
- Local `ui/` on this branch **does** mount the voice UI when session start succeeds.

---

## Root causes of earlier failures (documented, not fixed — closed file set)

### 1. `startParticipantSessionAction` → “session unavailable”

Flow: `conversation-entry.tsx` calls `startParticipantSessionAction`; on any error it `router.replace(PARTICIPANT_ROUTES.unavailable)` (heading: “This session is unavailable”).

Backend: `POST /v1/participant-session/start` calls `_ensure_writable()` in `backend/app/services/sessions.py`. When the capability has `writer_role: read_only`, the API returns:

```json
{"error_code":"writer_conflict","message":"Writer lease required","current_version":1}
```

In memory mode, the **first** invitation exchange per API process gets `writer`; every later exchange gets `read_only` (`writer_exchanged` flag). Prior curls and failed E2E attempts left the in-memory API in `read_only` state until the process was restarted.

### 2. `localhost` vs `127.0.0.1` cookie breakage

Next is bound to `127.0.0.1:3000`, but `/invite/[token]` redirects to `http://localhost:3000/session` (`new URL(path, request.url)` normalizes host). Cookies are set for `localhost`. Browsing `http://127.0.0.1:3000` breaks the participant journey: invite lands on `localhost`, or cookies do not match the origin the driver opened.

**Workaround used:** `E2E_UI_ORIGIN=http://localhost:3000` (same host as redirects). Using `127.0.0.1` for both UI and API without fixing redirects reproduces the failure.

### 3. Successful session shape (local, after reset)

From `e2e-results.json` / `railway-proof.json`:

- `status`: `active`
- `writer_role`: `writer`
- `preferred_mode`: `voice`
- `started_at`: `2026-08-23T15:43:50.400110Z`
- Transcript: 1 AI opening turn (`source_mode: voice`)
- UI showed “Connected” with microphone controls; red “Microphone issue” banner is expected with Playwright fake audio capture and does not block WebRTC element mounting.

---

## What would be needed for full production proof

1. Deploy UI with WebRTC to Vercel (preview or production).
2. Fresh invitation token or writer transfer on Railway Postgres API.
3. Set `TRACE_EXPORT_ENABLED=true` (and LangSmith keys) on Railway for the proof window.
4. Run driver with `E2E_UI_ORIGIN` / `E2E_API_ORIGIN` pointing at deployed URLs.
5. `DATABASE_URL` + `REQUIRE_LANGSMITH=1` for `collect_session_proof.py` to populate Supabase and LangSmith artifacts.

---

## Honest pass/fail against plan step 3

| Criterion | Status |
| --- | --- |
| Video with voice conversation | **Pass** (local headed WebM) |
| Railway proof JSON | **Partial** — local memory API only; production health curl recorded above |
| Supabase rows | **Fail/skip** — no database |
| LangSmith trace URL | **Partial** — local demo trace only; see LangSmith section |
| VERIFY.md | **This file** |
| Full deployed voice proof | **Not achieved** — by design of this VM run |
