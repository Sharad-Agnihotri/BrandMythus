"""Generates the sample campaigns shown on the homepage 'Our work' section.
Run:  python -m backend.make_showcase   (about 2 minutes per brand on the free AI tier)"""
import asyncio
import json
import sys

from .app.agents import pipeline
from .app import store
from .app.config import DATA_DIR

BRIEFS = [
    {"brand": "Chillr", "product": "instant cold coffee sachets", "truth": "turns into café-style cold coffee in 10 seconds",
     "audience": "college students and first-jobbers", "tone": ["absurd", "relatable"], "language": "English"},
    {"brand": "Paisa Pal", "product": "a UPI app that saves your spare change", "truth": "rounds up every payment and quietly saves the change",
     "audience": "first-jobbers who are broke by the 20th", "tone": ["relatable", "roast"], "language": "English"},
    {"brand": "Nani's Achaar Co.", "product": "small-batch homemade pickles", "truth": "tastes exactly like the pickle your nani made",
     "audience": "young people living away from home", "tone": ["nostalgic", "wholesome"], "language": "English"},
    {"brand": "Snoozy", "product": "a memory-foam mattress", "truth": "makes you sleep so well you forgive your alarm",
     "audience": "overworked young professionals in big cities", "tone": ["absurd"], "language": "English"},
]


async def main():
    path = DATA_DIR / "showcase.json"
    out = [r for r in (json.loads(path.read_text()) if path.exists() else [])
           if "kit" in (store.get_run(r) or {}) and store.get_run(r)["brief"].get("language") != "Hinglish"]
    done = {(store.get_run(r) or {}).get("brief", {}).get("brand") for r in out}
    for b in BRIEFS:
        if b["brand"] in done:
            continue
        brief = {**b, "market": "IN", "avoid": "", "sample": True}
        r = await pipeline.run(brief)
        out.append(r["run_id"])
        print(b["brand"], r["run_id"], "ai" if r.get("ai") else "rule", flush=True)
        (DATA_DIR / "showcase.json").write_text(json.dumps(out, indent=2))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    asyncio.run(main())
