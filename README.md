# Issue Discussion Platform

University research prototype for short AI-mediated disagreement conversations.

This project is paused. The hosted Study API on Railway was deleted on 2026-08-28, and the FastAPI server was removed from this repository. The participant UI in `ui/` remains. Git history still has the previous backend.

## Apps

- `ui/` — participant Next.js prototype (Phase 1–2). Next.js is the web framework used in `ui/`.
- There is no Study API in this checkout. Do not create a Railway project unless work on this study starts again.

## UI quick start

```bash
cd ui
npm install
npm run dev
```

Edit participant wording in `ui/content/` rather than in React files. See [Where to edit participant wording](docs/runbooks/setup/HOW_TO_SETUP_APP.md#where-to-edit-participant-wording).

Setup and hosted accounts: [How to set up the app](docs/runbooks/setup/HOW_TO_SETUP_APP.md). How to run the UI: [How to run the app](docs/runbooks/HOW_TO_RUN_APP.md).
