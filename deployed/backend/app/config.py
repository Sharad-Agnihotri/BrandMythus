"""Runtime configuration. Every key is optional: sources without a key are skipped,
and the agents fall back to the rule-based engine when no LLM is configured."""
import os
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
# hosts like Embarko hand the app a DATA_DIR that survives redeploys; locally it is backend/data
DATA_DIR = Path(os.getenv("DATA_DIR") or ROOT / "backend" / "data")
FRONTEND_DIR = ROOT / "frontend"
DB_PATH = DATA_DIR / "signals.db"


def _load_dotenv() -> None:
    env = ROOT / ".env"
    if not env.exists():
        return
    for line in env.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        v = re.split(r"\s+#", v, maxsplit=1)[0]  # allow trailing comments
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


_load_dotenv()

# Wikimedia rejects user agents without a real contact URL/email - set your own in .env
USER_AGENT = os.getenv("USER_AGENT", "NukkadNetwork/0.1 (https://github.com/nukkad-network; nukkad@example.org) httpx")

# Optional free-tier keys
YOUTUBE_API_KEY = os.getenv("YOUTUBE_API_KEY", "")
CALENDARIFIC_API_KEY = os.getenv("CALENDARIFIC_API_KEY", "")
REDDIT_CLIENT_ID = os.getenv("REDDIT_CLIENT_ID", "")
REDDIT_CLIENT_SECRET = os.getenv("REDDIT_CLIENT_SECRET", "")

# LLM providers, tried in this order. Gemini, Groq and Ollama have free options.
LLM_PROVIDER = os.getenv("LLM_PROVIDER", "auto")  # auto | gemini | groq | ollama | anthropic | none
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
GROQ_API_KEY = os.getenv("GROQ_API_KEY", "")
GROQ_MODEL = os.getenv("GROQ_MODEL", "")  # empty = pick the strongest model the key can use
OLLAMA_URL = os.getenv("OLLAMA_URL", "")  # e.g. http://localhost:11434
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "llama3.1")
ANTHROPIC_API_KEY = os.getenv("ANTHROPIC_API_KEY", "")
ANTHROPIC_MODEL = os.getenv("ANTHROPIC_MODEL", "claude-sonnet-5-5")

# Production desk: free AI images (a free Pollinations token removes the watermark)
POLLINATIONS_TOKEN = os.getenv("POLLINATIONS_TOKEN", "")
POLLINATIONS_MODEL = os.getenv("POLLINATIONS_MODEL", "openai")

# Editor: real stock photos AND video footage (free key from pexels.com/api). Without it, photos come from
# Openverse / Wikimedia Commons and video scenes use your photos.
PEXELS_API_KEY = os.getenv("PEXELS_API_KEY", "")

CACHE_TTL_SECONDS =int(os.getenv("CACHE_TTL_SECONDS", "1800"))

# Publishing (optional): Instagram Graph API for a Business/Creator account, and a public URL where
# Instagram can fetch the media (Instagram cannot read files from your laptop).
IG_USER_ID = os.getenv("IG_USER_ID", "")
IG_ACCESS_TOKEN = os.getenv("IG_ACCESS_TOKEN", "")
PUBLIC_BASE_URL = os.getenv("PUBLIC_BASE_URL", "").rstrip("/")
AUTOPILOT_INTERVAL_MIN = int(os.getenv("AUTOPILOT_INTERVAL_MIN", "30"))
