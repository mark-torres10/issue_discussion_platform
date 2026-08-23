"""Tests for the writer-invitation seed helper."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

SCRIPTS_DIR = Path(__file__).resolve().parents[1] / "scripts"
sys.path.insert(0, str(SCRIPTS_DIR))

from seed_writer_invitation import (  # noqa: E402
    MissingDatabaseUrlError,
    require_database_url,
    resolve_invitation_token,
)


def test_require_database_url_raises_when_unset(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("DATABASE_URL", raising=False)
    with pytest.raises(MissingDatabaseUrlError, match="DATABASE_URL is unset"):
        require_database_url()


def test_require_database_url_returns_trimmed_value(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("DATABASE_URL", "  postgres://example/db  ")
    assert require_database_url() == "postgres://example/db"


def test_resolve_invitation_token_prefers_argument(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("E2E_INVITATION_TOKEN", "from-env-token-value-xxxxxxxx")
    assert (
        resolve_invitation_token("cli-token-value-xxxxxxxx")
        == "cli-token-value-xxxxxxxx"
    )


def test_resolve_invitation_token_uses_env_then_random(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("E2E_INVITATION_TOKEN", "from-env-token-value-xxxxxxxx")
    assert resolve_invitation_token(None) == "from-env-token-value-xxxxxxxx"
    monkeypatch.delenv("E2E_INVITATION_TOKEN", raising=False)
    generated = resolve_invitation_token(None)
    assert len(generated) >= 32
