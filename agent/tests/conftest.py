import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from schemas import Alert  # noqa: E402


@pytest.fixture
def sample_alert() -> Alert:
    return Alert.model_validate(json.loads((ROOT / "sample_alert.json").read_text(encoding="utf-8")))
