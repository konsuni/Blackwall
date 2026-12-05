"""Тохиргоо — бүгдийг environment variable (эсвэл .env файл)-аас уншина.

API key-г кодонд хэзээ ч бичихгүй.
"""

import os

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

# Агентын loop-ийн хязгаар (нэг alert дээр хэдэн удаа LLM дуудах вэ).
MAX_TURNS = int(os.getenv("AGENT_MAX_TURNS", "8"))
# Нэг LLM дуудлагын timeout (секунд).
REQUEST_TIMEOUT = float(os.getenv("AGENT_TIMEOUT", "120"))

# Үүнээс бага confidence-тэй дүгнэлтийг хүн рүү шилжүүлнэ.
CONFIDENCE_THRESHOLD = float(os.getenv("AGENT_CONFIDENCE_THRESHOLD", "0.6"))

# Claude татгалзвал (refusal) өөр загвараар автоматаар дахин ажиллуулах.
USE_FALLBACKS = _bool("AGENT_USE_FALLBACKS", True)
