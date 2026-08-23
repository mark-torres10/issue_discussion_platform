# Step 3: Run the live proof and attach artifacts

## Goal

Execute the driver and collector against the deployed Vercel UI and Railway API. Store video with audio, screenshots, Railway JSON, Supabase row output, and a LangSmith trace link in this plan folder. Confirm export was on for the run. Do not treat in-memory sample mode as success.

## Files to inspect

- `/workspace/scripts/agent_voice_e2e.mjs`
- `/workspace/scripts/collect_session_proof.py`
- `/workspace/docs/runbooks/testing/AGENT_VOICE_E2E.md`
- `/workspace/docs/runbooks/deploy/STUDY_API_ENV.md`

## Files allowed to change

- `/workspace/docs/plans/2026-08-23_agent-e2e-voice-proof_c4e911/images/after/**`
- `/workspace/docs/plans/2026-08-23_agent-e2e-voice-proof_c4e911/VERIFY.md` (new)
- `/workspace/CHANGELOG.md` (only in the later PR step, not required in this slice if the PR skill owns it)

## Files forbidden to change

- Product UI and backend except emergency fixes, which must go back to step 1 or 2 as a new commit with a closed file set.

## Commands

```bash
curl -sS https://api-production-198a.up.railway.app/health
curl -sS https://api-production-198a.up.railway.app/ready
```

Expected: JSON with status ok. Ready must show postgres reachable, not memory-only sample mode.

```bash
E2E_UI_ORIGIN=https://issue-discussion-platform.vercel.app \
E2E_API_ORIGIN=https://api-production-198a.up.railway.app \
E2E_HEADED=1 \
node /workspace/scripts/agent_voice_e2e.mjs
```

Expected: `e2e-results.json` with all pass, `voice-walkthrough.webm` or `.webm` from Playwright, `voice-conversation.png`.

```bash
REQUIRE_LANGSMITH=1 uv run python /workspace/scripts/collect_session_proof.py
```

Expected: `railway-proof.json`, `supabase-rows.json` (or documented skip only if DATABASE_URL is missing after trying Railway/Supabase CLIs), `langsmith-trace.json` with a https trace URL.

From `/workspace/ui`:

```bash
npm test
npm run lint
npm run build
```

From `/workspace/backend`:

```bash
uv run pytest -q
```

Expected: pass, or failures proven pre-existing and unrelated.

## VERIFY.md contents

Write `/workspace/docs/plans/2026-08-23_agent-e2e-voice-proof_c4e911/VERIFY.md` with:

- Timestamp of the run
- Railway health and ready excerpts (no secrets)
- Session id (public id if the API exposes one; never invitation token)
- Paths to video and screenshots
- Whether Supabase rows were seen
- LangSmith trace URL
- Whether `TRACE_EXPORT_ENABLED` was true for the run
- Any blocker (read-only writer slot, missing DATABASE_URL, export still false on Railway)

## Pass / fail for this step

Pass: video exists, Railway proof exists, LangSmith URL exists if export could be enabled, VERIFY.md lists results honestly.

Fail: claiming success from localhost memory mode, video without a voice conversation screenshot, hiding a failed ready check.

If Railway export cannot be flipped because of missing CLI or permissions, record that in VERIFY.md and still open the PR with the driver plus local headed capture against the live URLs. Do not fake LangSmith URLs.
