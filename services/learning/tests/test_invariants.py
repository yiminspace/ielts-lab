import re
from pathlib import Path

import pydantic_ai.models

from ielts_learning import models
from ielts_learning.gateway import gateway_from_env
from ielts_learning.profiles import CONVERSATION_PROFILES, PROFILES, WRITING_PROFILES

SRC_ROOT = Path(__file__).resolve().parents[1] / "src" / "ielts_learning"


def test_offline_model_requests_are_disabled_in_test_suite():
    assert pydantic_ai.models.ALLOW_MODEL_REQUESTS is False


def test_part_domain_profiles_are_complete_and_distinct():
    for mapping in (PROFILES, CONVERSATION_PROFILES, WRITING_PROFILES):
        assert set(mapping.keys()) == {1, 2, 3, 4}
        values = [text.strip() for text in mapping.values()]
        assert all(values)
        assert len(set(values)) == 4


def test_gateway_from_env_fails_closed_when_incomplete(monkeypatch):
    for var in ("IELTS_MODEL", "IELTS_LLM_BASE_URL", "IELTS_LLM_API_KEY"):
        monkeypatch.delenv(var, raising=False)
    assert gateway_from_env().model is None
    monkeypatch.setenv("IELTS_MODEL", "synthetic-model")
    assert gateway_from_env().model is None


def test_models_enforce_strict_extra_forbid_and_whitespace_stripping():
    for value in vars(models).values():
        if isinstance(value, type) and issubclass(value, models.Model):
            assert value.model_config.get("extra") == "forbid"
            assert value.model_config.get("str_strip_whitespace") is True


def test_learning_sources_contain_no_machine_paths_or_embedded_keys():
    forbidden = re.compile(
        r"/Users/|/home/|BEGIN [A-Z ]*PRIVATE " + "KEY|" + "AGE-SECRET-" + "KEY-1"
    )
    for path in SRC_ROOT.rglob("*.py"):
        assert not forbidden.search(path.read_text(encoding="utf-8")), path
