import json
import os
import sys

# Тестүүд жинхэнэ API дуудахгүй: .env-д key байсан ч mock горимд ажиллана.
os.environ["AGENT_INTEL_MODE"] = "mock"
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from schemas import Alert  # noqa: E402


@pytest.fixture
def sample_alert() -> Alert:
    return Alert.model_validate(json.loads((ROOT / "sample_alert.json").read_text(encoding="utf-8")))
