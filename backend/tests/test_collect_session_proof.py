"""Tests for collect_session_proof helpers."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

SCRIPTS_DIR = Path(__file__).resolve().parents[2] / "scripts"
sys.path.insert(0, str(SCRIPTS_DIR))

from collect_session_proof import (  # noqa: E402
    hash_invitation_token,
    mask_secret,
    parse_health_payload,
)


class TestMaskSecret:
    def test_empty_value(self) -> None:
        assert mask_secret("") == ""
        assert mask_secret(None) == ""

    def test_short_value(self) -> None:
        assert mask_secret("abcd") == "***"

    def test_long_value_keeps_edges(self) -> None:
        assert mask_secret("abcdefghijklmnop") == "abcd…mnop"


class TestParseHealthPayload:
    def test_parses_ok_status_from_dict(self) -> None:
        payload = parse_health_payload({"status": "ok", "commit": "abc"})
        assert payload["ok"] is True
        assert payload["status"] == "ok"

    def test_parses_non_ok_status(self) -> None:
        payload = parse_health_payload({"status": "degraded", "reason": "db"})
        assert payload["ok"] is False

    def test_parses_json_string(self) -> None:
        payload = parse_health_payload(json.dumps({"status": "ok"}))
        assert payload["ok"] is True

    def test_missing_status_raises(self) -> None:
        with pytest.raises(ValueError, match="missing status"):
            parse_health_payload("{}")


class TestHashInvitationToken:
    def test_known_digest_is_stable(self) -> None:
        token = "demo-campus-speech-001-invitation-token-for-contract-tests"
        digest = hash_invitation_token(token)
        assert len(digest) == 64
        assert digest == hash_invitation_token(token)
