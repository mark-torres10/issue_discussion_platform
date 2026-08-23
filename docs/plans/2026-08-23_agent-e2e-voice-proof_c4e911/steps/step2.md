# Step 2: Add the mock participant driver and proof scripts

## Goal

Add a repeatable agent driver that uses Playwright against the real participant UI, keeps voice selected, feeds a microphone audio file, records video with audio, then writes Railway, Supabase, and LangSmith proof files. Add a runbook with exact commands. Do not use in-memory sample mode as the target.

## Files to inspect

- `/workspace/docs/plans/2026-08-22_study-api-langsmith-backend_a1b2c3/images/after/e2e-capture.mjs`
- `/workspace/docs/plans/2026-08-22_study-api-langsmith-backend_a1b2c3/images/after/walkthrough-headed.mjs`
- `/workspace/scripts/smoke_study_api.sh`
- `/workspace/ui/src/app/page.tsx`
- `/workspace/ui/src/lib/api/study-backend.ts` (`SAMPLE_INVITATION_TOKEN`)
- `/workspace/docs/runbooks/deploy/STUDY_API_ENV.md`
- `/workspace/docs/runbooks/HOW_TO_RUN_APP.md`
- `/workspace/backend/app/core/config.py`

## Files allowed to change

- `/workspace/scripts/agent_voice_e2e.mjs` (new)
- `/workspace/scripts/collect_session_proof.py` (new)
- `/workspace/scripts/fixtures/mock-participant-turn.wav` (new, short spoken fixture)
- `/workspace/docs/runbooks/testing/AGENT_VOICE_E2E.md` (new)
- `/workspace/docs/plans/2026-08-23_agent-e2e-voice-proof_c4e911/images/after/` (output dir; may be empty until step 3)
- `/workspace/scripts/smoke_study_api.sh` (only if a voice health note is needed; prefer not to change)
- `/workspace/ui/package.json` (only if Playwright must be added as a root or ui devDependency; prefer adding playwright in `scripts/` via `npx playwright` like the existing capture script)

## Files forbidden to change

- `/workspace/ui/src/components/conversation/conversation-shell.tsx` (owned by step 1)
- `/workspace/ui/src/lib/realtime/voice-session.ts` (owned by step 1)
- `/workspace/backend/app/**` product code
- Production default of `TRACE_EXPORT_ENABLED` in `/workspace/docs/runbooks/deploy/STUDY_API_ENV.md` (must remain documented as default false). The new runbook may say to set it true for this proof run only.

## Driver contract (`scripts/agent_voice_e2e.mjs`)

Environment variables (names only):

- `E2E_UI_ORIGIN` default `https://issue-discussion-platform.vercel.app`
- `E2E_API_ORIGIN` default `https://api-production-198a.up.railway.app`
- `E2E_INVITATION_TOKEN` default the sample invitation token from `ui/src/lib/api/study-backend.ts`
- `E2E_AUDIO_FILE` default `/workspace/scripts/fixtures/mock-participant-turn.wav`
- `E2E_OUT_DIR` default `/workspace/docs/plans/2026-08-23_agent-e2e-voice-proof_c4e911/images/after`

Behavior:

1. `GET ${E2E_API_ORIGIN}/health` and `/ready`. Fail if not 200 with status ok.
2. Launch Chromium with:
   - `--use-fake-ui-for-media-stream`
   - `--use-fake-device-for-media-stream`
   - `--use-file-for-fake-audio-capture=${E2E_AUDIO_FILE}`
   - headed if `E2E_HEADED=1`, else headless
   - `recordVideo: { dir: E2E_OUT_DIR }`
3. Grant microphone permission.
4. Open `${E2E_UI_ORIGIN}/`.
5. Click `[data-testid="open-sample-invite"]` unless `E2E_INVITATION_TOKEN` is set, in which case open `/invite/${token}`.
6. Wait for `/session`. Click `[data-testid="continue-to-audio-check"]`.
7. Click `[data-testid="select-voice"]`. Click `[data-testid="enable-microphone"]` if visible. Click `[data-testid="start-discussion"]`.
8. Wait for `/session/conversation`. Wait at least 12 seconds so fake audio can flow. Assert `[data-testid="voice-state"]` is visible. Do not click `[data-testid="select-text"]` or `[data-testid="send-message"]`.
9. Screenshot conversation to `voice-conversation.png`.
10. Click `[data-testid="end-conversation"]` then `[data-testid="confirm-end"]` if present.
11. Write `e2e-results.json` with pass or fail per step.
12. Copy the Playwright video to `voice-walkthrough.webm` in `E2E_OUT_DIR`.

## Proof collector (`scripts/collect_session_proof.py`)

Read cookies or session id from `e2e-results.json` if present, or from env `E2E_SESSION_ID`.

Must:

1. Call Railway `/health`, `/ready`, then session and transcript endpoints using the capability cookie captured by the driver (driver should save `api-cookies.txt` or JSON).
2. If `DATABASE_URL` is set, query Supabase Postgres for `sessions`, canonical turns, realtime calls, and `trace_runs` for that session. Write `supabase-rows.json`. If `DATABASE_URL` is unset, write `supabase-rows.json` with `"skipped": true` and a reason, then still attempt staff export if `STAFF_EXPORT_TOKEN` exists.
3. If `LANGSMITH_API_KEY` is set, look up runs in `LANGSMITH_PROJECT` filtered by telemetry thread id from the session payload. Write `langsmith-trace.json` with the trace URL. Fail the collector if export was required (`REQUIRE_LANGSMITH=1`) and no run is found.

Do not print secrets. Mask tokens in JSON output.

## Runbook `/workspace/docs/runbooks/testing/AGENT_VOICE_E2E.md`

Plain writing. Include:

- Live UI origin and Railway API origin.
- `TRACE_EXPORT_ENABLED` must be true on Railway for the proof run.
- Commands:

```bash
curl -sS https://api-production-198a.up.railway.app/health
curl -sS https://api-production-198a.up.railway.app/ready
cd /workspace/ui && npx playwright install chromium
E2E_HEADED=1 node /workspace/scripts/agent_voice_e2e.mjs
uv run python /workspace/scripts/collect_session_proof.py
```

- Expected: health JSON status ok, video file non-empty, `e2e-results.json` all pass, proof JSON files present.
- After the proof, set `TRACE_EXPORT_ENABLED=false` on Railway unless policy says to leave it on.

## Tests that must pass

```bash
node --check /workspace/scripts/agent_voice_e2e.mjs
```

Expected: no output, exit 0.

If the collector has unit-testable pure helpers, add `/workspace/backend/tests/test_collect_session_proof.py` or keep helpers small and tested inline with pytest under `/workspace/tests/` only if that matches repo layout. Prefer a function `mask_secret(value)` tested in `/workspace/backend/tests/test_collect_session_proof.py` if the collector lives as importable module. If the collector is a script only, still add `parse_health_payload` in the same file and a tiny pytest that imports it.

## Pass / fail for this step

Pass: driver and collector exist, runbook exists, fixture wav exists, node syntax check passes.

Fail: driver clicks text mode, driver targets localhost only with no env override, runbook tells operators to leave export on by default.

## What the orchestrator should spawn next

Step 3 to execute the live run and store artifacts.
