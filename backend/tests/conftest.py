import os
import sys
from pathlib import Path

# Tests never touch Supabase or real APIs.
os.environ["BACKEND_STORE"] = "memory"
os.environ.pop("SUPABASE_URL", None)
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
