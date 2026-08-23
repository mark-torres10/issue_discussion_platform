# Agent voice end-to-end proof

This runbook explains how to run the Playwright voice driver and the proof collector against the live participant UI and Study API. The flow keeps voice mode selected, feeds a fake microphone audio file into Chromium, records a walkthrough video, and writes JSON proof files for Railway, Supabase, and LangSmith.

## Live origins

The default UI origin is https://issue-discussion-platform.vercel.app. The default Study API origin is https://api-production-198a.up.railway.app. Override either value with `E2E_UI_ORIGIN` or `E2E_API_ORIGIN` when you need a preview deployment or a staging API.

The default production UI may not include WebRTC voice yet. The driver expects `[data-testid="voice-state"]` and `[data-testid="remote-avatar-audio"]` on the conversation page (see `ui/src/components/conversation/conversation-shell.tsx` and `avatar-presence.tsx`). Against production without WebRTC, the driver fails on the WebRTC voice UI step with a message to set `E2E_UI_ORIGIN` to a local or preview build that has WebRTC.

For local UI with WebRTC:

```bash
# Terminal 1 — Study API (optional; production API also works)
cd backend && uv run fastapi dev app/main.py --port 8000

# Terminal 2 — participant UI
cd ui && npm run dev
```

Then run the driver with:

```bash
E2E_UI_ORIGIN=http://localhost:3000 node /workspace/scripts/agent_voice_e2e.mjs
```

Use `localhost`, not `127.0.0.1`, for `E2E_UI_ORIGIN`. Next.js invite redirects use `localhost`, and mixed hosts drop capability cookies.

If the UI talks to a local API, also set `NEXT_PUBLIC_STUDY_API_ORIGIN` in `ui/.env.local` before starting `npm run dev`, and set `E2E_API_ORIGIN` to the same API origin when running the driver.

## Mint a writer invitation

The shared demo invitation on production is usually `read_only` because another client already holds the writer lease. Mint a fresh Postgres invitation before a live proof run:

```bash
DATABASE_URL="postgres://..." uv run python /workspace/scripts/seed_writer_invitation.py
```

The command prints JSON with `session_id` and `invitation_token`. Pass that token to the driver as `E2E_INVITATION_TOKEN`. Do not commit the token. The command exits with status 2 when `DATABASE_URL` is unset.

## Tracing for the proof run

Set `TRACE_EXPORT_ENABLED=true` on the Railway Study API service before you run the proof. LangSmith export only happens after study records commit, and the collector looks for traces tied to the session telemetry thread id. After the proof finishes, set `TRACE_EXPORT_ENABLED=false` on Railway unless your team policy says to leave export enabled.

## Prerequisites

Install Playwright and Chromium from the scripts package directory.

```bash
cd /workspace/scripts && npm install && npx playwright install chromium
```

The driver uses a short WAV fixture at `/workspace/scripts/fixtures/mock-participant-turn.wav`. Chromium reads that file through `--use-file-for-fake-audio-capture`.

## Health checks

Confirm the API responds before you start the browser driver.

```bash
curl -sS https://api-production-198a.up.railway.app/health
curl -sS https://api-production-198a.up.railway.app/ready
```

Both responses should include `"status":"ok"`. The ready check should show Postgres is reachable, not memory-only sample mode.

## Run the voice driver

Headed mode is useful when you want to watch the flow. Headless mode is the default.

Against production (expected to fail WebRTC step until prod ships WebRTC):

```bash
curl -sS https://api-production-198a.up.railway.app/health
curl -sS https://api-production-198a.up.railway.app/ready
cd /workspace/scripts && npm install && npx playwright install chromium
node /workspace/scripts/agent_voice_e2e.mjs
```

Against local UI with WebRTC:

```bash
curl -sS https://api-production-198a.up.railway.app/health
curl -sS https://api-production-198a.up.railway.app/ready
cd /workspace/scripts && npm install && npx playwright install chromium
E2E_UI_ORIGIN=http://localhost:3000 E2E_HEADED=1 node /workspace/scripts/agent_voice_e2e.mjs
```

Artifacts are written to `/workspace/docs/plans/2026-08-23_agent-e2e-voice-proof_c4e911/images/after` unless you set `E2E_OUT_DIR`.

Expected outputs from the driver:

- `e2e-results.json` with every step marked pass (local WebRTC UI) or a clear fail on the WebRTC voice UI step (production without WebRTC)
- `voice-walkthrough.webm` with non-zero size (headed recordings mux the fixture WAV onto Playwright’s silent video via ffmpeg when available)
- `voice-conversation.png` screenshot from the conversation page
- `api-cookies.json` with masked cookie values for the collector

Selectors used (must match the UI):

| Step | `data-testid` |
|------|----------------|
| Home sample invite | `open-sample-invite` |
| Introduction continue | `continue-to-audio-check` |
| Audio check voice mode | `select-voice` |
| Microphone grant | `enable-microphone` (if shown) |
| Start discussion | `start-discussion` |
| Voice state label | `voice-state` |
| Remote avatar audio | `remote-avatar-audio` |
| End session | `end-conversation` |
| Confirm end | `confirm-end` |

## Run the proof collector

The collector reads cookies and session hints from the driver output, calls Railway session and transcript routes, optionally queries Supabase when `DATABASE_URL` is set, and optionally looks up LangSmith traces when `LANGSMITH_API_KEY` and `LANGSMITH_PROJECT` are set.

```bash
uv run python /workspace/scripts/collect_session_proof.py
```

Run the collector from the repository root with the backend virtual environment, or from `/workspace/backend` with the same command.

Set `REQUIRE_LANGSMITH=1` when you want the collector to fail if no LangSmith trace is found. Set `E2E_SESSION_ID` when you already know the session id. Set `CAPABILITY_SIGNING_SECRET` when you want the collector to decode the session id from the signed capability cookie. Set `STAFF_EXPORT_TOKEN` to attempt a staff export request with a bearer token.

Expected outputs from the collector:

- `railway-proof.json` with health, ready, session, and transcript payloads
- `supabase-rows.json` with session rows, or `"skipped": true` with a reason when `DATABASE_URL` is unset
- `langsmith-trace.json` with a trace URL when tracing was enabled and export succeeded

## Syntax check

Validate the driver script parses without running the browser flow.

```bash
node --check /workspace/scripts/agent_voice_e2e.mjs
```

## Unit tests for collector helpers

```bash
cd /workspace && uv run pytest tests/test_collect_session_proof.py tests/test_seed_writer_invitation.py -q
cd /workspace/backend && uv run pytest tests/test_collect_session_proof.py -q
```

## What success looks like

Health and ready return `"status":"ok"`. The driver completes without clicking text mode. On a WebRTC-enabled UI (`E2E_UI_ORIGIN=http://localhost:3000` or a preview with WebRTC), `[data-testid="voice-state"]` is visible and `[data-testid="remote-avatar-audio"]` is present. The video file is present and not empty. `e2e-results.json` reports `"passed": true`. Proof JSON files are present in the output directory. When tracing was enabled for the run, `langsmith-trace.json` includes an https trace URL.

Against the default production UI without WebRTC, expect `e2e-results.json` with `"passed": false` and a failing WebRTC voice UI step that names `E2E_UI_ORIGIN`.
