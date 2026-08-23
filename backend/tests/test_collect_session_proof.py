"""Tests for collect_session_proof helpers."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

SCRIPTS_DIR = Path(__file__).resolve().parents[2] / "scripts"
sys.path.insert(0, str(SCRIPTS_DIR))

from collect_session_proof import (  # noqa: E402
    DEFAULT_LANGSMITH_PROJECT,
    LANGSMITH_METADATA_KEYS,
    _langsmith_metadata_filter,
    _langsmith_project,
    _lookup_langsmith_trace,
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


class TestLangsmithProject:
    def test_defaults_to_issue_discussion_local_when_env_unset(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.delenv("LANGSMITH_PROJECT", raising=False)
        assert _langsmith_project() == DEFAULT_LANGSMITH_PROJECT
        assert _langsmith_project() == "issue-discussion-local"

    def test_respects_explicit_env_override(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setenv("LANGSMITH_PROJECT", "issue-discussion-prod")
        assert _langsmith_project() == "issue-discussion-prod"


class TestLangsmithMetadataFilter:
    def test_builds_filter_for_each_metadata_key(self) -> None:
        thread_id = "018f5a20-7c3a-7000-8000-000000000004"
        for key in LANGSMITH_METADATA_KEYS:
            query = _langsmith_metadata_filter(key, thread_id)
            assert f'eq(metadata_key, "{key}")' in query
            assert f'eq(metadata_value, "{thread_id}")' in query


class TestLookupLangsmithTrace:
    def test_skips_when_api_key_unset(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.delenv("LANGSMITH_API_KEY", raising=False)
        monkeypatch.delenv("LANGSMITH_PROJECT", raising=False)
        payload = _lookup_langsmith_trace("018f5a20-7c3a-7000-8000-000000000004")
        assert payload["skipped"] is True
        assert payload["project"] == "issue-discussion-local"
        assert "LANGSMITH_API_KEY" in payload["reason"]
