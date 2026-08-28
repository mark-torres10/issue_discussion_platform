# How to set up the app

This project is paused. The Railway Study API is gone, and the FastAPI server is no longer in this repository. You only need the steps below if you want to run or deploy the participant UI, or to run Python lint and tests at the repo root.

## Tools to install

You need Node.js 20.x and npm to run the UI. You need Python 3.12 and uv to run lint or tests at the repo root. uv is the installer for Python packages in this repo. You need the Vercel CLI if you will inspect the hosted UI. You need the Supabase CLI if you will inspect the hosted Postgres and auth project. Supabase is the hosted Postgres and auth service that was used with the Study API.

You do not need the Railway CLI. The Railway project `issue-discussion-platform` (`dbbb5f8f-5e8d-4ec9-85d5-ed44f0bb8474`) was deleted on 2026-08-28. The old public URL `https://api-production-198a.up.railway.app` returns 404 (`Application not found`).

- Node.js 20.x
- npm (included with Node.js)
- Python 3.12
- uv
- Vercel CLI (`vercel`), only if you work with the hosted UI
- Supabase CLI (`supabase`), only if you work with the hosted database

Install the CLIs if they are missing:

```bash
npm install -g vercel
brew install supabase/tap/supabase
```

## Install UI packages

Run `npm install` in `ui/` so packages from `ui/package-lock.json` are in `ui/node_modules`.

```bash
cd ui
npm install
```

## Where to edit participant wording

Shared screen text (home, introduction labels, audio check, conversation controls, completion, unavailable) lives in `ui/content/ui-copy.yaml`.

Sample issue text, AI persona, opening line, and scripted replies live in `ui/content/sessions/demo-campus-speech-001.yaml`.

After you edit a YAML file, refresh the running Next.js app to see the new wording. If a required key is missing, the app throws and names the key.

## Install Python packages

Run `uv sync --group dev` at the repo root so packages from `uv.lock` are in `.venv`. Skip this step if you only want to start the UI.

```bash
uv sync --group dev
```

Python at the repo root is for lint and tests only. If you run `main.py`, you see a hello message. `main.py` is not the study app.

## Hosted projects

This repo is linked to one Vercel project for the Next.js UI in `ui/`. Next.js is the web framework used in `ui/`. GitHub is connected to Vercel. The Supabase CLI is linked from the repo root. There is no Railway project.

A pull request deploys a Vercel **preview** (a unique test URL for that branch). Merging into `main` deploys Vercel **production**.

Sign in once on this machine:

```bash
vercel login
supabase login
```

Confirm the links:

```bash
vercel whoami
vercel project inspect issue-discussion-platform --cwd ui --scope marktorres10s-projects
supabase projects list
```

### Vercel (UI)

| | |
| --- | --- |
| Team | `marktorres10s-projects` (`marktorres10's projects`) |
| Project | `issue-discussion-platform` |
| Project ID | `prj_0YS7IAFzIGvFSAD9sOtLGxMtW8Qu` |
| Root directory | `ui` |
| Framework | Next.js, Node 20.x |
| GitHub | [mark-torres10/issue_discussion_platform](https://github.com/mark-torres10/issue_discussion_platform) |
| Dashboard | [Vercel project](https://vercel.com/marktorres10s-projects/issue-discussion-platform) |

Push a branch and open a pull request. Vercel comments on the PR with the preview URL. Merge to `main` to update production. Open production and recent previews from the dashboard, or list them with:

```bash
vercel ls --scope marktorres10s-projects --cwd ui
```

Use a CLI deploy only when you need an upload that is not from GitHub:

```bash
cd ui
vercel deploy --scope marktorres10s-projects -y --no-wait
```

Add `--prod` only when you intend to update production from the CLI.

If Vercel still has `NEXT_PUBLIC_STUDY_API_ORIGIN` set to the old Railway URL, the browser will call a host that returns 404. Leave that variable unset, or point it at a local API only if you restore a server from git history.

### Railway (removed)

The Railway workspace project `issue-discussion-platform` was deleted on 2026-08-28. The `api` service is gone. `railway.toml` is gone from this repo, so a future GitHub connect would not find a Railway start command in the tree.

Do not recreate the Railway project unless this study starts again.

### Supabase (database)

| | |
| --- | --- |
| Organization | `mark-torres10's Org` (`ziawajuzavopbzcayxno`) |
| Project | `issue-discussion-platform` |
| Project ref | `unlvjgskqzdceihzacng` |
| Region | `us-east-1` (East US, North Virginia) |
| API URL | [[REDACTED]]([REDACTED]) |
| Dashboard | [Supabase project](https://supabase.com/dashboard/project/unlvjgskqzdceihzacng) |
| CLI config | `supabase/config.toml` at the repo root |

The repo root is already linked. `supabase projects list` marks this project with a filled circle when the link is in place. If the link is missing, run this from the repo root (the database password is the one set when the project was created):

```bash
supabase link --project-ref unlvjgskqzdceihzacng
```

Open the dashboard to use the Table Editor, SQL Editor, Auth, and API settings. The API URL is the host for client and server calls to this project.

The Study API that used this Postgres is no longer running. Schema and data in this project were not deleted as part of the Railway teardown. Treat the database as paused study data, not as a live API store.

Get API keys from the dashboard (Project Settings, then API Keys) or from the CLI:

```bash
supabase projects api-keys --project-ref unlvjgskqzdceihzacng
```

Use the publishable (anon) key in browser or Next.js `NEXT_PUBLIC_` env vars. Keep the secret (`service_role`) key on the server only. Do not commit keys or the database password. `*.env` and `supabase/.env.local` are gitignored.

A local Docker copy is optional. It is not required to use the hosted project:

```bash
supabase start
supabase status
```

## Environment variable names

Store values in Vercel or a local gitignored `.env` file. Never commit secret values to git. Names that used to belong to the Railway Study API are listed in [Study API environment](../deploy/STUDY_API_ENV.md).

### Vercel UI (`ui/`)

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_STUDY_API_ORIGIN` | Public Study API origin the browser calls. Leave unset while the project is paused. |
| `NEXT_PUBLIC_SUPABASE_URL` | Staff auth (Supabase project URL) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable key |

## After setup

Start the UI with [How to run the app](../HOW_TO_RUN_APP.md).
