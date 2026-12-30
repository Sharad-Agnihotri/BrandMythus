"""Plan the edit locally. The campaign writer supplies the scene actions and search terms."""
import json
import re
import subprocess
from typing import Literal

from pydantic import BaseModel, Field

from ..config import FRONTEND_DIR
from .common import FFMPEG

STYLES = json.loads((FRONTEND_DIR / "reel-styles.json").read_text(encoding="utf8"))


class Direction(BaseModel):
    style: Literal["auto", "luxury", "energy", "editorial", "ugc", "documentary", "product", "motion"] = "auto"
    note: str = Field("", max_length=500)
    seconds: Literal[0, 10, 15, 20, 30] = 0
    camera: Literal["auto", "push", "glide", "hand", "still", "snap"] = "auto"
    grade: Literal["auto", "filmic", "clean", "warm", "moody", "mono", "vintage", "pastel", "teal"] = "auto"
    pace: Literal["auto", "story", "cinematic", "punchy"] = "auto"
    music: Literal["auto", "warm", "dramatic", "upbeat", "playful", "none"] = "auto"
    type: Literal["auto", "brand", "serif", "bold", "quiet", "spoken", "none"] = "auto"
    cut: Literal["auto", "cut", "fade", "wipe", "whip", "slide", "zoom"] = "auto"
    focus: Literal["auto", "product", "people"] = "auto"
    voice: Literal["auto", "none"] = "auto"


def plan(brief):
    opt = Direction.model_validate(brief.get("direction_reel") or {}).model_dump()
    key = opt["style"]
    if key == "auto":
        cues = [("ugc", "ugc|selfie|creator"), ("motion", "motion graphics|saas|software|typography"),
                ("documentary", "documentary|craftsman|founder|nonprofit"), ("editorial", "editorial|fashion"),
                ("energy", "sport|running|fitness|high energy|gym"), ("luxury", "perfume|luxury|jewell?ery|fragrance")]
        key = next((name for source in (opt["note"], brief.get("product", "")) for name, pattern in cues
                    if re.search(pattern, source, re.I)), "product")
    profile = STYLES[key].copy()
    profile.update({k: v for k, v in opt.items() if v != "auto"})
    profile["style"] = key
    note = opt["note"].lower()
    for field, pattern, value in [
        ("grade", "black.and.white|monochrome", "mono"), ("grade", "vintage", "vintage"),
        ("camera", "locked.off|static camera", "still"), ("camera", "handheld", "hand"),
        ("camera", "push.in", "push"), ("music", "no music|without music", "none"),
        ("voice", "no voice|no narration|without voice", "none"), ("pace", "fast cuts", "punchy"),
        ("pace", "slow.paced|slow cuts", "story"), ("cut", "hard cuts", "cut"),
        ("type", "no (?:text|captions)", "none"), ("focus", "product.only|no people", "product")
    ]:
        if opt[field] == "auto" and re.search(pattern, note):
            profile[field] = value
    return profile


def instructions(brief):
    p = plan(brief)
    seconds = p["seconds"] or 15
    return (f"Reel only: {p['name']}. {p['hint']} Camera {p['camera']}, pace {p['pace']}, "
            f"focus {p.get('focus', 'balanced')}, grade {p['grade']}. Target {seconds}s including 3s end card. "
            f"Use {min(7, max(3, round((seconds-3)/2.6)))} distinct shots, at most {int((seconds-3)*2.1)} spoken words total. "
            "Use matchable action, motivated changes of shot scale, consistent location, light and subject. "
            "Follow the client's shot sequence and exclusions. Give each broll field a distinct 2-4 word stock search naming the subject and action. Keep the final product unobstructed. "
            f"Client's reel direction: {p['note']}")


def apply(reel, brief, products=()):
    # Rebuilding an older saved brief should preserve its original timeline.
    if "direction_reel" not in brief:
        return reel
    p = plan(brief)
    reel.update(style=p["style"], grade=p["grade"], pace=p["pace"], mood=p["music"],
                cameraMove=p["camera"], typography=p["type"], target=p["seconds"],
                voice=p.get("voice", "auto"), captions=p["type"] == "spoken",
                letterbox=False, direction=p["note"], focus=p.get("focus", "auto"))
    for i, scene in enumerate(reel["scenes"]):
        scene["transition"] = (p.get("cut") or p["cuts"][(i-1) % len(p["cuts"])]) if i else "cut"
        if (p["style"] != "motion" and scene.get("role") != "tagline"
                and scene.get("visual", {}).get("type") != "product"):
            scene["stock_auto"] = True
        scene["anim"] = {"bold": "zoom", "spoken": "pop"}.get(p["type"], "slide")
        if p["style"] == "motion" and scene["role"] not in ("twist_hero", "tagline"):
            scene.update(visual={"type": "color"}, wants="photo")
        elif products and (scene["role"] == "twist_hero" or
                           (p.get("focus") == "product" and scene["role"] != "tagline")):
            scene["stock_auto"] = False
            scene.update(visual={"type": "product", "asset": products[i % len(products)]}, wants="photo")
        elif p.get("focus") == "people" and scene["role"] not in ("twist_hero", "tagline"):
            scene["wants"] = "video"
    return reel


def inspect_clip(path, length=1.5, pace="cinematic"):
    """Sample up to 24s. Score portrait framing and action across usable cut windows."""
    import numpy as np
    rate, width, height = 4, 192, 108
    try:
        result = subprocess.run([FFMPEG, "-hide_banner", "-nostats", "-threads", "2", "-i", str(path),
                                 "-an", "-t", "24", "-vf", f"fps={rate},scale={width}:{height},format=rgb24",
                                 "-f", "rawvideo", "-"], capture_output=True, timeout=15)
    except subprocess.TimeoutExpired:
        return None
    samples = len(result.stdout) // (width*height*3)
    count = max(3, int(np.ceil((length+.4)*rate)))
    if result.returncode or samples < count:
        return None
    frames = np.frombuffer(result.stdout, dtype=np.uint8).reshape(-1,height,width,3)
    shape = re.search(r"Video: [^\n]*? (\d{2,5})x(\d{2,5})", result.stderr.decode(errors="ignore"))
    ratio = int(shape[1])/int(shape[2]) if shape else 16/9
    span = min(width, max(16,round(width*9/16/ratio)))
    best = None
    for x in ([.5] if span == width else [.5,.24,.76,.06,.94]):
        left = round((width-span)*x)
        rgb = frames[:,:,left:left+span].astype("float32")
        gray = rgb @ np.array([.299,.587,.114], dtype="float32")
        edges = np.abs(np.diff(gray,axis=2))
        detail = edges.mean(axis=(1,2))
        light = gray.mean(axis=(1,2))
        motion = np.abs(np.diff(gray,axis=0)).mean(axis=(1,2))
        for start in range(samples-count+1):
            stop = start+count
            m = motion[start:stop-1]
            l = light[start:stop]
            sharp = float(detail[start:stop].mean())
            if sharp < .6 or l.min()<4 or l.max()>251 or m.max()<1 or m.max()>90:
                continue
            # Prefer a clean lead-in, with the action inside the cut and room to settle.
            target = {"story":5,"punchy":20}.get(pace,11)
            motion_fit = 1 - min(1,abs(float(m.mean())-target)/target)
            peak = 1 - abs(float(m.argmax())/max(1,len(m)-1)-.46)
            quality = (2.1*motion_fit + peak + min(sharp/7,1.4) + min(float(m.max())/20,1)
                       - float((m<.45).mean()) - abs(x-.5)*1.5 - float(l.std())/90)
            if best and best["quality"] >= quality:
                continue
            region = edges[start:stop]
            high = region[:,64:91].mean() > region[:,10:39].mean()*1.25
            best = dict(x=x,y=.7 if high else .4,offset=start/rate,available=(samples-start)/rate,
                        quality=round(quality,3),tone=round(float(rgb[start:stop,:,:,0].mean()-rgb[start:stop,:,:,2].mean()),1))
    return best


def timing(natural, manual, target, end, bpm, roles, voiced, pace):
    """Quantise cumulative cuts, preserving manual lengths and room for speech."""
    free = [i for i in range(len(natural)) if not manual[i]]
    lengths = list(manual)
    beat = 60 / bpm
    minimum = {i: natural[i] if voiced else .8 for i in free}
    budget = target - end - sum(x or 0 for x in manual) if target else sum(
        natural[i] * (1 if voiced else {"punchy": .76, "story": 1.2}.get(pace, 1)) for i in free)
    if voiced and not target and free:
        # Allow a fraction of a beat for breaths without truncating a single line.
        budget += min(1.25, beat*.38*len(free))
    spare = max(0, budget - sum(minimum.values()))
    # Holds for the reveal, short connective cuts for faster edits, breathing room for openers.
    rhythm = {"punchy": (.78, .65, .8, 1.55, 1.15), "story": (1.2, .85, 1, 1.45, 1.1),
              "cinematic": (1, .78, .92, 1.55, 1.12)}.get(pace, (1,1,1,1.5,1))
    by_role = dict(zip(("hook","conflict","escalation","twist_hero","payoff"), rhythm))
    weights = {i: by_role.get(roles[i], 1) * min(1.4, max(.8,natural[i]/2.2)) for i in free}
    total = sum(weights.values())
    elapsed = 0
    for i in range(len(lengths)):
        if i in minimum:
            dur = minimum[i] + spare * weights[i] / total
            if i != free[-1] and spare > 0:
                dur = min(minimum[i]+spare, max(minimum[i], round((elapsed+dur)/beat)*beat-elapsed))
            lengths[i] = round(dur, 3)
            spare = max(0, spare - (dur-minimum[i]))
            total -= weights[i]
        elapsed += lengths[i]
    return lengths
