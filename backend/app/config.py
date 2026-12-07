"""Backend settings, read from environment variables (or a .env file). Never hard-code keys."""

import os

try:
    from dotenv import load_dotenv

    load_dotenv()
except ImportError:
    pass


def _bool(name: str, default: bool) -> bool:
    return os.getenv(name, str(default)).strip().lower() in ("1", "true", "yes", "on")


# Storage: "supabase" in real use, "memory" for local tests without a Supabase project.
STORE = os.getenv("BACKEND_STORE", "supabase" if os.getenv("SUPABASE_URL") else "memory").lower()
SUPABASE_URL = os.getenv("SUPABASE_URL", "")
# Service-role key: server side only, never give it to the dashboard.
SUPABASE_KEY = os.getenv("SUPABASE_SERVICE_KEY", "")

# Member 3's triage agent service (agent/main.py).
AGENT_URL = os.getenv("AGENT_URL", "http://127.0.0.1:8000").rstrip("/")
AGENT_TIMEOUT = float(os.getenv("AGENT_TIMEOUT", "300"))  # API.md asks for >= 5 min

# Threat intel.
ABUSEIPDB_KEY = os.getenv("ABUSEIPDB_API_KEY", "")
VIRUSTOTAL_KEY = os.getenv("VIRUSTOTAL_API_KEY", "")
INTEL_CACHE_DAYS = int(os.getenv("INTEL_CACHE_DAYS", "7"))
VT_PER_MINUTE = int(os.getenv("VT_PER_MINUTE", "4"))

# Response actions. DRY_RUN=true only logs what would happen (teacher's requirement for the demo).
DRY_RUN = _bool("DRY_RUN", True)
# Member 1's response endpoints, used only when DRY_RUN=false.
LAB_RESPONSE_URL = os.getenv("LAB_RESPONSE_URL", "").rstrip("/")

# Comma-separated origins allowed to call the API (the Next.js dashboard).
CORS_ORIGINS = [o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:3000").split(",") if o.strip()]
