# Study API environment variables

This project is paused. The Railway Study API was deleted on 2026-08-28, and the FastAPI server was removed from this repository. The names below are the last documented host variables. Do not recreate a Railway `api` service unless this study starts again.

Names only. Store values in a password manager. Do not commit secrets to git.

Older account notes: `strategy_planning/CREDENTIALS_AND_SETUP.md` (planning text, not current deploy steps).

## Hosted API (removed)

| | Last value |
| --- | --- |
| Railway workspace | `mark-torres10's Projects` |
| Project | `issue-discussion-platform` |
| Project ID | `dbbb5f8f-5e8d-4ec9-85d5-ed44f0bb8474` (deleted) |
| Service | `api` (deleted) |
| Public URL | `https://api-production-198a.up.railway.app` (returns 404 `Application not found`) |
| Health | `https://api-production-198a.up.railway.app/health` (same 404) |

`GET /health` and `GET /ready` are not available. `scripts/smoke_study_api.sh` was removed with the server.

The FastAPI source that used to live in `backend/` is in git history (last on `main` before this pause).

## Postgres

Study Postgres is the hosted Supabase Postgres project linked from [How to set up the app](../setup/HOW_TO_SETUP_APP.md#supabase-database). That project was not deleted with Railway. There is no running API that reads it.

## Names that used to sit on Railway `api`

These names are unused while the project is paused. If work resumes, restore the server from git history and set them on the new host, not by copying old Railway secrets from git (they were never committed).

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Supabase Postgres connection string |
| `STORAGE_MODE` | `postgres` in production, `memory` for local sample contracts |
| `OPENAI_API_KEY` | Text and Realtime (server only) |
| `INTERNAL_WORKER_TOKEN` | Internal worker ingest auth |
| `PARTICIPANT_UI_ORIGINS` | Allowed browser origins |
| `PARTICIPANT_COOKIE_SECRET` | Sign participant capability cookies |
| `INVITATION_TOKEN_PEPPER` | Hash invitations |
| `SUPABASE_URL` | Staff auth (Supabase project URL) |
| `SUPABASE_JWT_SECRET` | Verify staff JWTs |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only Supabase admin key |
| `STUDY_API_ROLE` | `api` for Postgres readiness on `/ready` |
| `TRACE_EXPORT_ENABLED` | Default **`false`** |
| `LANGSMITH_TRACING` | Default **`false`** |
| `LANGSMITH_API_KEY` | Optional until tracing approved |
| `LANGSMITH_PROJECT` | Environment-specific project name |
| `LANGSMITH_WORKSPACE_ID` | Optional; only if LangSmith requires it |

Runtime aliases that used to exist: `CORS_ALLOWED_ORIGINS` for `PARTICIPANT_UI_ORIGINS`, and `CAPABILITY_SIGNING_SECRET` for `PARTICIPANT_COOKIE_SECRET`.

## Vercel UI (`ui/`)

| Variable | Required | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_STUDY_API_ORIGIN` | No while paused | Public Study API origin the browser calls. Leave unset. |
| `NEXT_PUBLIC_SUPABASE_URL` | Staff login | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Staff login | Supabase publishable (anon) key |

Never set on Vercel: `OPENAI_API_KEY`, `DATABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `LANGSMITH_API_KEY`, `INTERNAL_WORKER_TOKEN`, or any participant cookie secret.

## Production tracing defaults

Keep these off until a written trace retention policy is attached, if the Study API is ever restored:

- `TRACE_EXPORT_ENABLED=false`
- `LANGSMITH_TRACING=false`

No LangGraph services run in this stack.
