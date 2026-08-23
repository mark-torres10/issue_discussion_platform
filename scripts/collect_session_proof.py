#!/usr/bin/env python3
"""Collect Railway, Supabase, and LangSmith proof for a voice E2E session."""

from __future__ import annotations

import asyncio
import hashlib
import json
import os
import sys
from pathlib import Path
from typing import Any

import httpx

DEFAULT_API_ORIGIN = "https://api-production-198a.up.railway.app"
DEFAULT_LANGSMITH_PROJECT = "issue-discussion-local"
LANGSMITH_METADATA_KEYS = ("thread_id", "session_id_compat")
DEFAULT_OUT_DIR = (
    Path(__file__).resolve().parents[1]
    / "docs"
    / "plans"
    / "2026-08-23_agent-e2e-voice-proof_c4e911"
    / "images"
    / "after"
)
CAPABILITY_COOKIE_NAME = "participant_capability"
CSRF_HEADER_NAME = "X-CSRF-Token"


def mask_secret(value: str | None) -> str:
    """Return a redacted form of a secret suitable for logs and JSON output.

    Parameters
    ----------
    value:
        Raw secret string. ``None`` and empty strings are returned unchanged.

    Returns
    -------
    str
        A masked value that keeps short prefixes and suffixes for debugging.
    """
    if not value:
        return ""
    text = str(value)
    if len(text) <= 8:
        return "***"
    return f"{text[:4]}…{text[-4:]}"


def parse_health_payload(body: str | dict[str, Any]) -> dict[str, Any]:
    """Parse and validate a Study API health or readiness JSON payload.

    Parameters
    ----------
    body:
        Raw response text or an already-parsed JSON object.

    Returns
    -------
    dict[str, Any]
        Parsed payload with a boolean ``ok`` field when ``status`` equals
        ``ok``.

    Raises
    ------
    ValueError
        If the body is not valid JSON or lacks a ``status`` field.
    """
    payload = body if isinstance(body, dict) else json.loads(body)
    status = payload.get("status")
    if status is None:
        raise ValueError("health payload missing status")
    return {**payload, "ok": status == "ok"}


def hash_invitation_token(token: str) -> str:
    """Return the SHA-256 hex digest used for invitation lookups."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _out_dir() -> Path:
    raw = os.environ.get("E2E_OUT_DIR")
    return Path(raw) if raw else DEFAULT_OUT_DIR


def _api_origin() -> str:
    return os.environ.get("E2E_API_ORIGIN", DEFAULT_API_ORIGIN).rstrip("/")


def _load_e2e_results(out_dir: Path) -> dict[str, Any]:
    path = out_dir / "e2e-results.json"
    if not path.is_file():
        return {}
    return json.loads(path.read_text(encoding="utf-8"))


def _load_api_cookies(out_dir: Path) -> dict[str, Any]:
    path = out_dir / "api-cookies.json"
    if not path.is_file():
        return {}
    return json.loads(path.read_text(encoding="utf-8"))


def _decode_session_id_from_capability(capability_value: str | None) -> str | None:
    """Decode ``session_id`` from a signed capability cookie when possible."""
    if not capability_value:
        return None
    secret = os.environ.get("CAPABILITY_SIGNING_SECRET")
    if not secret:
        return None
    try:
        from itsdangerous import URLSafeTimedSerializer

        serializer = URLSafeTimedSerializer(secret, salt="participant-capability")
        payload = serializer.loads(capability_value)
    except Exception:
        return None
    session_id = payload.get("session_id")
    return str(session_id) if session_id else None


def _langsmith_project() -> str:
    """Return the LangSmith project name, matching backend config defaults."""
    return os.environ.get("LANGSMITH_PROJECT", DEFAULT_LANGSMITH_PROJECT)


async def _query_supabase_rows(database_url: str, session_id: str) -> dict[str, Any]:
    """Load session-related rows from Postgres for proof output."""
    import asyncpg

    conn = await asyncpg.connect(database_url)
    try:
        session_rows = await conn.fetch(
            """
            SELECT session_id, study_id, telemetry_thread_id, status, version,
                   started_at, completed_at, created_at, updated_at
            FROM sessions
            WHERE session_id = $1::uuid
            """,
            session_id,
        )
        turn_rows = await conn.fetch(
            """
            SELECT turn_id, session_id, ordinal, speaker, origin, source_mode,
                   display_text, recorded_at
            FROM canonical_turns
            WHERE session_id = $1::uuid
            ORDER BY ordinal
            """,
            session_id,
        )
        call_rows = await conn.fetch(
            """
            SELECT realtime_call_id, session_id, openai_call_id, status,
                   created_at, expires_at, invalidated_at
            FROM realtime_calls
            WHERE session_id = $1::uuid
            ORDER BY created_at
            """,
            session_id,
        )
        trace_rows = await conn.fetch(
            """
            SELECT trace_run_id, session_id, export_kind, langsmith_root_run_id,
                   canonical_turn_id, trace_kind, created_at
            FROM trace_runs
            WHERE session_id = $1::uuid
            ORDER BY created_at
            """,
            session_id,
        )
    finally:
        await conn.close()

    def _rows_to_dicts(rows: list[Any]) -> list[dict[str, Any]]:
        return [dict(row) for row in rows]

    telemetry_thread_id = None
    if session_rows:
        telemetry_thread_id = str(session_rows[0]["telemetry_thread_id"])

    return {
        "session_id": session_id,
        "telemetry_thread_id": telemetry_thread_id,
        "sessions": _rows_to_dicts(session_rows),
        "canonical_turns": _rows_to_dicts(turn_rows),
        "realtime_calls": _rows_to_dicts(call_rows),
        "trace_runs": _rows_to_dicts(trace_rows),
    }


async def _resolve_session_id_from_invitation(
    database_url: str, invitation_token: str
) -> str | None:
    """Look up a session id from an invitation token hash."""
    import asyncpg

    token_hash = hash_invitation_token(invitation_token)
    conn = await asyncpg.connect(database_url)
    try:
        row = await conn.fetchrow(
            """
            SELECT session_id
            FROM invitations
            WHERE token_hash = $1
            """,
            token_hash,
        )
    finally:
        await conn.close()
    if row is None:
        return None
    return str(row["session_id"])


def _langsmith_metadata_filter(metadata_key: str, telemetry_thread_id: str) -> str:
    """Build a LangSmith filter for a telemetry thread id metadata key."""
    return (
        f'and(eq(metadata_key, "{metadata_key}"), '
        f'eq(metadata_value, "{telemetry_thread_id}"))'
    )


def _lookup_langsmith_trace(telemetry_thread_id: str) -> dict[str, Any]:
    """Find a LangSmith run for the telemetry thread id."""
    api_key = os.environ.get("LANGSMITH_API_KEY")
    project = _langsmith_project()
    if not api_key:
        return {
            "skipped": True,
            "reason": "LANGSMITH_API_KEY is unset",
            "project": project,
        }

    from langsmith import Client

    client = Client(api_key=api_key)
    runs: list[Any] = []
    filter_query = ""
    for metadata_key in LANGSMITH_METADATA_KEYS:
        filter_query = _langsmith_metadata_filter(metadata_key, telemetry_thread_id)
        runs = list(
            client.list_runs(
                project_name=project,
                filter=filter_query,
                limit=5,
            )
        )
        if runs:
            break

    if not runs:
        return {
            "found": False,
            "project": project,
            "telemetry_thread_id": telemetry_thread_id,
            "metadata_keys_searched": list(LANGSMITH_METADATA_KEYS),
            "filter": filter_query,
        }

    run = runs[0]
    trace_url = None
    if run.url:
        trace_url = run.url
    elif run.id:
        trace_url = f"https://smith.langchain.com/public/{run.id}/r"

    return {
        "found": True,
        "project": project,
        "telemetry_thread_id": telemetry_thread_id,
        "run_id": str(run.id),
        "trace_url": trace_url,
        "name": run.name,
    }


async def _fetch_railway_proof(
    client: httpx.AsyncClient,
    capability: str | None,
    csrf: str | None,
) -> dict[str, Any]:
    """Call health, ready, session, and transcript endpoints."""
    health = parse_health_payload((await client.get("/health")).json())
    ready = parse_health_payload((await client.get("/ready")).json())

    session_body: dict[str, Any] | None = None
    transcript_body: dict[str, Any] | None = None
    session_ok = False
    transcript_ok = False

    if capability:
        headers = {"cookie": f"{CAPABILITY_COOKIE_NAME}={capability}"}
        if csrf:
            headers[CSRF_HEADER_NAME] = csrf
        session_response = await client.get("/v1/participant-session", headers=headers)
        session_ok = session_response.is_success
        try:
            session_body = session_response.json()
        except json.JSONDecodeError:
            session_body = {"raw": session_response.text}

        transcript_response = await client.get(
            "/v1/participant-session/transcript",
            headers=headers,
        )
        transcript_ok = transcript_response.is_success
        try:
            transcript_body = transcript_response.json()
        except json.JSONDecodeError:
            transcript_body = {"raw": transcript_response.text}

    return {
        "api_origin": str(client.base_url).rstrip("/"),
        "health": health,
        "ready": ready,
        "session_ok": session_ok,
        "session": session_body,
        "transcript_ok": transcript_ok,
        "transcript": transcript_body,
        "capability_masked": mask_secret(capability),
        "csrf_masked": mask_secret(csrf),
    }


async def _attempt_staff_export(
    client: httpx.AsyncClient,
    session_id: str,
    staff_token: str,
) -> dict[str, Any]:
    """Try a staff export request when a bearer token is configured."""
    response = await client.get(
        f"/v1/staff/sessions/{session_id}/export",
        headers={"Authorization": f"Bearer {staff_token}"},
    )
    body: Any
    try:
        body = response.json()
    except json.JSONDecodeError:
        body = {"raw": response.text}
    return {
        "status_code": response.status_code,
        "ok": response.is_success,
        "body": body,
    }


async def collect_proof() -> int:
    """Gather proof artifacts into the configured output directory."""
    out_dir = _out_dir()
    out_dir.mkdir(parents=True, exist_ok=True)

    e2e = _load_e2e_results(out_dir)
    cookies = _load_api_cookies(out_dir)

    capability = cookies.get("capability_value") or None
    csrf = cookies.get("csrf_token") or None

    session_id = (
        os.environ.get("E2E_SESSION_ID")
        or e2e.get("session_id")
        or _decode_session_id_from_capability(capability)
    )

    api_origin = _api_origin()
    async with httpx.AsyncClient(base_url=api_origin, timeout=60.0) as client:
        railway_proof = await _fetch_railway_proof(client, capability, csrf)
        (out_dir / "railway-proof.json").write_text(
            json.dumps(railway_proof, indent=2, default=str),
            encoding="utf-8",
        )

        staff_token = os.environ.get("STAFF_EXPORT_TOKEN")
        if staff_token and session_id:
            staff_export = await _attempt_staff_export(client, session_id, staff_token)
            (out_dir / "staff-export.json").write_text(
                json.dumps(staff_export, indent=2, default=str),
                encoding="utf-8",
            )

    database_url = os.environ.get("DATABASE_URL")
    invitation_token = os.environ.get(
        "E2E_INVITATION_TOKEN",
        "demo-campus-speech-001-invitation-token-for-contract-tests",
    )

    supabase_payload: dict[str, Any]
    telemetry_thread_id: str | None = None

    if not session_id and database_url:
        session_id = await _resolve_session_id_from_invitation(
            database_url,
            invitation_token,
        )

    if database_url:
        if not session_id:
            supabase_payload = {
                "skipped": True,
                "reason": "session_id could not be resolved",
            }
        else:
            try:
                supabase_payload = await _query_supabase_rows(database_url, session_id)
                telemetry_thread_id = supabase_payload.get("telemetry_thread_id")
            except Exception as exc:  # noqa: BLE001
                supabase_payload = {
                    "skipped": True,
                    "reason": f"database query failed: {type(exc).__name__}",
                }
    else:
        supabase_payload = {
            "skipped": True,
            "reason": "DATABASE_URL is unset",
        }

    (out_dir / "supabase-rows.json").write_text(
        json.dumps(supabase_payload, indent=2, default=str),
        encoding="utf-8",
    )

    if telemetry_thread_id is None and isinstance(supabase_payload, dict):
        sessions = supabase_payload.get("sessions") or []
        if sessions:
            telemetry_thread_id = str(sessions[0].get("telemetry_thread_id"))

    langsmith_payload = (
        _lookup_langsmith_trace(telemetry_thread_id)
        if telemetry_thread_id
        else {
            "skipped": True,
            "reason": "telemetry_thread_id unavailable",
        }
    )
    (out_dir / "langsmith-trace.json").write_text(
        json.dumps(langsmith_payload, indent=2, default=str),
        encoding="utf-8",
    )

    require_langsmith = os.environ.get("REQUIRE_LANGSMITH") == "1"
    if require_langsmith and not langsmith_payload.get("found"):
        print("LangSmith trace required but not found", file=sys.stderr)
        return 1

    health_ok = railway_proof.get("health", {}).get("ok")
    ready_ok = railway_proof.get("ready", {}).get("ok")
    if not health_ok or not ready_ok:
        print("Railway health or ready check failed in collector", file=sys.stderr)
        return 1

    print(f"Proof files written to {out_dir}")
    return 0


def main() -> None:
    """CLI entrypoint."""
    raise SystemExit(asyncio.run(collect_proof()))


if __name__ == "__main__":
    main()
