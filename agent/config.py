"""Тохиргоо — бүгдийг environment variable (эсвэл .env файл)-аас уншина.

API key-г кодонд хэзээ ч бичихгүй.
"""

import os
from pathlib import Path

try:  # .env файл байвал ачаална (заавал биш)
    from dotenv import load_dotenv

    load_dotenv()
except ImportError:
    pass


def _bool(name: str, default: bool) -> bool:
    return os.getenv(name, str(default)).strip().lower() in ("1", "true", "yes", "on")


# LLM нийлүүлэгч: "ollama" — локал, үнэгүй; "claude" — Anthropic API (төлбөртэй, илүү чанартай).
PROVIDER = os.getenv("AGENT_PROVIDER", "ollama").strip().lower()

# "llm" — агент ажиллана; "stub" — LLM-гүй хуурамч горим.
# Хоосон бол: ollama эсвэл ANTHROPIC_API_KEY байвал llm, үгүй бол stub.
AGENT_MODE = os.getenv("AGENT_MODE") or (
    "llm" if PROVIDER == "ollama" or os.getenv("ANTHROPIC_API_KEY") else "stub"
)

# --- Claude ---
MODEL = os.getenv("AGENT_MODEL", "claude-opus-5-5")

# --- Ollama ---
OLLAMA_URL = os.getenv("OLLAMA_URL", "http://localhost:11434").rstrip("/")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "qwen2.5:7b")
# Context бага байх тусам VRAM-д илүү багтаж хурдан ажиллана (4GB GPU-д 8192 тохиромжтой).
OLLAMA_NUM_CTX = int(os.getenv("OLLAMA_NUM_CTX", "8192"))
# Локал загвар удаан тул нэг дуудлагын timeout-ийг урт байлгана (секунд).
OLLAMA_TIMEOUT = float(os.getenv("OLLAMA_TIMEOUT", "300"))


# Ollama нэг хариунд гаргах токены дээд хязгаар — давталтад гацахаас сэргийлнэ.
OLLAMA_NUM_PREDICT = int(os.getenv("OLLAMA_NUM_PREDICT", "1024"))

# summary/reasoning-ийн хэл. Жижиг локал загварууд англиар хамаагүй сайн бичдэг тул
# ollama-д анхдагч нь English, Claude-д Mongolian.
OUTPUT_LANGUAGE = os.getenv(
    "AGENT_OUTPUT_LANGUAGE", "English" if PROVIDER == "ollama" else "Mongolian (Cyrillic)"
)


def active_model() -> str:
    return OLLAMA_MODEL if PROVIDER == "ollama" else MODEL
# Claude Opus 5.5 дээр effort-ийн анхдагч утга "medium"; triage-д тохиромжтой.
EFFORT = os.getenv("AGENT_EFFORT", "medium")
MAX_TOKENS = int(os.getenv("AGENT_MAX_TOKENS", "16000"))

# Нэг alert-д зөвшөөрөх tool дуудлагын дээд тоо, хугацааны төсөв (секунд).
# Хязгаарт хүрвэл агент шинэ tool дуудахаа больж шууд эцсийн дүгнэлтээ гаргана.
MAX_TOOL_CALLS = int(os.getenv("AGENT_MAX_TOOL_CALLS", "6"))
TIME_BUDGET = float(os.getenv("AGENT_TIME_BUDGET", "60"))

# --- Threat intel / Wazuh ---
# auto: key байгаа эх сурвалжид жинхэнэ API, бусдад mock. mock: үргэлж mock (eval-ийн зохиомол IP-д).
INTEL_MODE = os.getenv("AGENT_INTEL_MODE", "auto").strip().lower()
ABUSEIPDB_API_KEY = os.getenv("ABUSEIPDB_API_KEY", "")
VT_API_KEY = os.getenv("VT_API_KEY", "")
INTEL_TIMEOUT = float(os.getenv("INTEL_TIMEOUT", "10"))
INTEL_CACHE_PATH = os.getenv("INTEL_CACHE_PATH", str(Path(__file__).parent / ".cache" / "intel_cache.sqlite"))
INTEL_CACHE_TTL_HOURS = float(os.getenv("INTEL_CACHE_TTL_HOURS", "24"))
WAZUH_INDEXER_URL = os.getenv("WAZUH_INDEXER_URL", "")  # жишээ: https://192.168.56.10:9200
WAZUH_INDEXER_USER = os.getenv("WAZUH_INDEXER_USER", "admin")
WAZUH_INDEXER_PASSWORD = os.getenv("WAZUH_INDEXER_PASSWORD", "")
# Лабын Wazuh өөрөө гарын үсэг зурсан сертификаттай бол false болгоно.
WAZUH_INDEXER_VERIFY_TLS = _bool("WAZUH_INDEXER_VERIFY_TLS", True)

# Агентын loop-ийн хязгаар (нэг alert дээр хэдэн удаа LLM дуудах вэ).
MAX_TURNS = int(os.getenv("AGENT_MAX_TURNS", "8"))
# Нэг LLM дуудлагын timeout (секунд).
REQUEST_TIMEOUT = float(os.getenv("AGENT_TIMEOUT", "120"))

# Үүнээс бага confidence-тэй дүгнэлтийг хүн рүү шилжүүлнэ.
CONFIDENCE_THRESHOLD = float(os.getenv("AGENT_CONFIDENCE_THRESHOLD", "0.6"))

# Claude татгалзвал (refusal) өөр загвараар автоматаар дахин ажиллуулах.
USE_FALLBACKS = _bool("AGENT_USE_FALLBACKS", True)
