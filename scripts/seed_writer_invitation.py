#!/usr/bin/env python3
"""Mint a fresh Postgres writer invitation for the live voice E2E proof."""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import secrets
import sys
from pathlib import Path
from uuid import UUID

BACKEND_DIR = Path(__file__).resolve().parents[1] / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


class MissingDatabaseUrlError(RuntimeError):
    """Raised when Postgres is not configured for invitation seeding."""


def require_database_url() -> str:
    """Return ``DATABASE_URL`` or raise if the operator has not configured it."""
    url = os.environ.get("DATABASE_URL", "").strip()
    if not url:
        raise MissingDatabaseUrlError(
            "DATABASE_URL is unset. Set it to the Railway/Supabase Postgres URL "
            "that backs the Study API, then rerun this command to mint a writer invitation."
        )
    return url


def resolve_invitation_token(explicit_token: str | None = None) -> str:
    """Return an operator-supplied token or a newly generated URL-safe token."""
    if explicit_token:
        return explicit_token.strip()
    from_env = os.environ.get("E2E_INVITATION_TOKEN", "").strip()
    if from_env:
        return from_env
    return secrets.token_urlsafe(32)


async def seed_invitation(invitation_token: str) -> UUID:
    """Insert a demo invitation row and return the new session id."""
    from app.services.sessions import seed_postgres_invitation

    return await seed_postgres_invitation(invitation_token)


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    """Parse CLI flags for invitation seeding."""
    parser = argparse.ArgumentParser(
        description="Mint a Postgres writer invitation for the agent voice E2E."
    )
    parser.add_argument(
        "--token",
        default=None,
        help="Invitation token to store. Defaults to E2E_INVITATION_TOKEN or a random token.",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    """CLI entrypoint. Prints JSON with session_id and invitation_token."""
    args = parse_args(argv)
    try:
        require_database_url()
    except MissingDatabaseUrlError as exc:
        print(str(exc), file=sys.stderr)
        return 2

    token = resolve_invitation_token(args.token)

    async def _run() -> UUID:
        return await seed_invitation(token)

    session_id = asyncio.run(_run())
    payload = {
        "session_id": str(session_id),
        "invitation_token": token,
    }
    print(json.dumps(payload, indent=2))
    print(file=sys.stderr)
    print(
        "Pass the token to the driver as E2E_INVITATION_TOKEN. Do not commit the token.",
        file=sys.stderr,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
