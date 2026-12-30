"""Renders the film page frame by frame (deterministic: every frame is seek(t) + screenshot).

  python promo/render.py            -> all frames, 3 browser pages in parallel
  python promo/render.py --stills   -> one still per scene, for checking the design"""
import asyncio, json, sys
from pathlib import Path

from playwright.async_api import async_playwright

HERE = Path(__file__).parent
FRAMES = HERE / "build" / "frames"
FPS = 30
CHROME = "C:/Users/user/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe"
URL = (HERE / "promo.html").resolve().as_uri()
TL = json.loads((HERE / "build" / "timeline.json").read_text(encoding="utf-8"))


async def page(br):
    pg = await br.new_page(viewport={"width": 1920, "height": 1080})
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    await pg.goto(URL)
    await pg.evaluate("ready()")
    await pg.wait_for_timeout(400)
    return pg, errs


async def worker(br, frames):
    pg, errs = await page(br)
    for i in frames:
        await pg.evaluate(f"seek({i / FPS})")
        await pg.screenshot(path=str(FRAMES / f"{i:05d}.jpg"), type="jpeg", quality=93)
    return errs


async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path=CHROME, args=["--force-color-profile=srgb"])
        if "--stills" in sys.argv:
            pg, errs = await page(br)
            out = HERE / "build" / "stills"; out.mkdir(exist_ok=True)
            for s in TL["scenes"]:
                for f in (0.45, 0.85):
                    t = s["start"] + (s["end"] - s["start"]) * f
                    await pg.evaluate(f"seek({t})")
                    await pg.screenshot(path=str(out / f"{s['name']}_{int(f * 100)}.jpg"), type="jpeg", quality=85)
            print("\n".join(errs) or "stills ok")
        else:
            FRAMES.mkdir(parents=True, exist_ok=True)
            n = int(TL["total"] * FPS)
            todo = [i for i in range(n) if not (FRAMES / f"{i:05d}.jpg").exists()]
            k = 3
            res = await asyncio.gather(*[worker(br, todo[j::k]) for j in range(k)])
            print(f"{n} frames", "\n".join(sum(res, [])) or "no errors")
        await br.close()

asyncio.run(main())
