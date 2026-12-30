"""Motion-design engine for the campaign reel (9:16, 30 fps).

  one continuous voice take  ->  scene timing follows the voice
  scenes: animated gradient type cards, a photo card that slides in, a full-bleed push-in payoff
  edit:   xfade transitions, story-style progress bars, word-by-word kinetic type, animated end card
  sound:  original music bed + whooshes/pops/riser, ducked under the voice, loudness-normalised
  finish: film grain + vignette"""
import asyncio
import os
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

from . import common, music, render, voice
from .common import FPS, ass_escape, ass_time, ffmpeg, script_of
from .kit_render import ass_col, clean, cover, gradient, lum, on, rgb

W, H = 720, 1280
T = 0.32  # transition length
LEAD = 0.45  # voice starts after a short breath
TRANSITIONS = ["smoothup", "slideleft", "circleopen", "smoothleft", "wipeup", "slideright"]
MOOD = {"absurd": "playful", "internet": "playful", "relatable": "upbeat", "roast": "upbeat",
        "nostalgic": "warm", "wholesome": "warm", "dramatic": "dramatic"}


def _hex(c) -> str:
    return "0x{:02X}{:02X}{:02X}".format(*c)


def _shade(c, f):
    return tuple(max(0, min(255, int(v * f))) for v in c)


def _fo(text: str, latin: str) -> str:
    f = script_of(text)[0]
    return f"{{\\fn{latin}}}" if f == "Bricolage Grotesque" else f"{{\\fn{f}}}"


def _ev(a, b, style, text, layer=0):
    return f"Dialogue: {layer},{ass_time(a)},{ass_time(b)},{style},,0,0,0,,{text}"


def _style(name, font, size, colour, align=5, ml=60, mr=60, mv=0, bold=0, border=1, outline=0, back="&H00000000", spacing=0):
    oc = back if border == 3 else "&H00000000"
    return (f"Style: {name},{font},{size},{colour},{colour},{oc},{back},{bold},0,0,0,100,100,{spacing},0,"
            f"{border},{outline},0,{align},{ml},{mr},{mv},1")


# ------------------------------------------------------------------ scene clips
async def _gradient_clip(c0, c1, dur, out: Path, seed: int):
    src = (f"gradients=s={W}x{H}:c0={_hex(c0)}:c1={_hex(c1)}:x0={[0, W, 0][seed % 3]}:y0=0:x1={[W, 0, W // 2][seed % 3]}:y1={H}"
           f":speed=0.012:duration={dur:.3f}:rate={FPS}:seed={seed}")
    await ffmpeg("-f", "lavfi", "-i", src, "-t", f"{dur:.3f}", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
                 "-pix_fmt", "yuv420p", out.name, cwd=out.parent)


def _card_png(photo: Path, out: Path):
    cw, ch, pad = 560, 700, 60
    img = cover(Image.open(photo).convert("RGB"), cw, ch, 0.45)
    canvas = Image.new("RGBA", (cw + pad * 2, ch + pad * 2), (0, 0, 0, 0))
    shadow = Image.new("L", canvas.size, 0)
    ImageDraw.Draw(shadow).rounded_rectangle([pad, pad + 24, pad + cw, pad + ch + 24], 34, fill=150)
    canvas.putalpha(shadow.filter(ImageFilter.GaussianBlur(26)))
    canvas = Image.merge("RGBA", (*Image.new("RGB", canvas.size, (0, 0, 0)).split(), canvas.getchannel("A")))
    mask = Image.new("L", (cw, ch), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, cw, ch], 34, fill=255)
    canvas.paste(img, (pad, pad), mask)
    canvas.save(out)


async def _card_clip(photo: Path, c0, c1, dur, out: Path, seed: int):
    card = out.with_suffix(".card.png")
    _card_png(photo, card)
    src = (f"gradients=s={W}x{H}:c0={_hex(c0)}:c1={_hex(c1)}:x0=0:y0=0:x1={W}:y1={H}:speed=0.012:duration={dur:.3f}:rate={FPS}:seed={seed}")
    # the card rises into place with an ease-out and keeps drifting slowly
    ov = "overlay=x=(W-w)/2:y='130+260*exp(-6*t)-14*t':shortest=1"
    await ffmpeg("-f", "lavfi", "-i", src, "-loop", "1", "-i", card.name, "-filter_complex", f"[0:v][1:v]{ov},format=yuv420p[v]",
                 "-map", "[v]", "-t", f"{dur:.3f}", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", out.name, cwd=out.parent)
    card.unlink(missing_ok=True)


async def _photo_clip(photo: Path, D, dur, out: Path):
    still = out.with_suffix(".still.jpg")
    img = cover(Image.open(photo).convert("RGB"), W, H, 0.42).convert("RGBA")
    img.alpha_composite(gradient(W, int(H * 0.55), 0, 230, D), (0, H - int(H * 0.55)))
    img.convert("RGB").save(still, quality=94)
    n = max(2, int(dur * FPS))
    await ffmpeg("-loop", "1", "-i", still.name, "-vf",
                 f"scale={W * 2}:{H * 2},zoompan=z='1.0+0.10*on/{n}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={n}:s={W}x{H}:fps={FPS},format=yuv420p",
                 "-t", f"{dur:.3f}", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", out.name, cwd=out.parent)
    still.unlink(missing_ok=True)


async def _end_clip(c0, c1, dur, out: Path, logo: Path | None):
    if not logo:
        return await _gradient_clip(c0, c1, dur, out, 11)
    badge = out.with_suffix(".logo.png")
    lg = Image.open(logo).convert("RGBA")
    h = 150
    lg = lg.resize((max(1, int(lg.width * h / lg.height)), h), Image.LANCZOS)
    if lg.width > 520:
        lg = lg.resize((520, max(1, int(lg.height * 520 / lg.width))), Image.LANCZOS)
    pad = 34
    b = Image.new("RGBA", (lg.width + pad * 2, lg.height + pad * 2), (0, 0, 0, 0))
    ImageDraw.Draw(b).rounded_rectangle([0, 0, *b.size], 40, fill=(250, 247, 240, 245))
    b.alpha_composite(lg, (pad, pad))
    b.save(badge)
    src = f"gradients=s={W}x{H}:c0={_hex(c0)}:c1={_hex(c1)}:x0=0:y0=0:x1={W}:y1={H}:speed=0.012:duration={dur:.3f}:rate={FPS}:seed=11"
    await ffmpeg("-f", "lavfi", "-i", src, "-loop", "1", "-i", badge.name, "-filter_complex",
                 "[1:v]format=rgba,fade=in:st=0.15:d=0.5:alpha=1[lg];[0:v][lg]overlay=x=(W-w)/2:y='(H-h)/2-150+40*exp(-6*t)':shortest=1,format=yuv420p[v]",
                 "-map", "[v]", "-t", f"{dur:.3f}", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", out.name, cwd=out.parent)
    badge.unlink(missing_ok=True)


# ------------------------------------------------------------------ captions & graphics
def _ass(beats, starts, durs, end_start, end_dur, kit, brief, kinds, cols, word_times=None, has_logo=False) -> str:
    P, D, L = cols
    total = end_start + end_dur
    styles = [
        _style("Type", "Archivo Black", 96, ass_col((255, 255, 255)), align=5, ml=64, mr=64, spacing=-1),
        _style("Low", "Archivo Black", 70, ass_col((255, 255, 255)), align=8, ml=60, mr=60, spacing=-1),
        _style("Tag", "Instrument Serif", 30, ass_col((255, 255, 255)), align=7),
        _style("Bar", "Poppins", 10, ass_col((255, 255, 255)), align=7),
        _style("Logo", "Instrument Serif", 138, ass_col(on(P)), align=5),
        _style("Line", "Poppins", 40, ass_col(on(P)), align=8, bold=1, ml=70, mr=70),
        _style("Pill", "Poppins", 32, ass_col(L if lum(D) < 0.3 else D), align=8, bold=1, border=3, outline=22, back=ass_col(D if lum(D) < 0.3 else L)),
        _style("Disc", "Poppins", 15, ass_col(on(P), 0x80), align=2, mv=46),
    ]
    ev = []
    # story-style progress bars
    n = len(beats) + 1
    gap, x0, x1 = 6, 34, W - 34
    seg = (x1 - x0 - gap * (n - 1)) / n
    shape = f"m 0 0 l {seg:.1f} 0 {seg:.1f} 5 0 5"
    seg_starts = list(starts) + [end_start]
    seg_durs = list(durs) + [end_dur]
    for i in range(n):
        x = x0 + i * (seg + gap)
        ev.append(_ev(0, total, "Bar", f"{{\\pos({x:.1f},34)\\alpha&H9F&\\p1}}{shape}"))
        ms = int(seg_durs[i] * 1000)
        ev.append(_ev(seg_starts[i], total, "Bar", f"{{\\pos({x:.1f},34)\\fscx0\\t(0,{ms},\\fscx100)\\p1}}{shape}", layer=1))
    # scenes
    for i, b in enumerate(beats):
        a, e = starts[i], starts[i] + durs[i]
        text = clean(b.get("text"))
        bg = b["_bg"]
        tc = ass_col(on(bg)) if kinds[i] == "type" else ass_col((255, 255, 255))
        ev.append(_ev(a, e, "Tag", f"{{\\pos(34,54)\\i1\\c{tc}}}" + ass_escape(brief["brand"])))
        if not text:
            continue
        words = text.split()
        latin = script_of(text)[0] == "Bricolage Grotesque"
        accent = P if bg != P else (L if lum(L) > lum(P) else D)
        use_accent = kinds[i] == "type" and latin and abs(lum(accent) - lum(bg)) > 0.18 and len(words) > 1
        size = 132 if len(text) <= 12 else 108 if len(text) <= 22 else 90
        parts = []
        # words appear exactly when they are spoken (when the voice timing lines up with the on-screen words)
        spoken_at = (word_times or {}).get(i) or []
        synced = len(spoken_at) == len(words)
        for k, w in enumerate(words):
            t1 = max(0, int((spoken_at[k] - a) * 1000) - 60) if synced else int(90 + k * 130)
            col = f"\\c{ass_col(accent)}" if use_accent and k == len(words) - 1 else ""
            parts.append(f"{{\\alpha&HFF&{col}\\t({t1},{t1 + 140},\\alpha&H00&)}}{ass_escape(w)}")
        body = " ".join(parts) if latin else ass_escape(text)
        intro = f"{{\\fs{size}\\c{tc}\\fscx94\\fscy94\\t(0,420,\\fscx100\\fscy100)}}"
        if kinds[i] == "type":
            # depth: a soft glow of the accent colour drifting behind the words
            gx, gy = [(170, 420), (560, 760), (220, 860), (520, 380)][i % 4]
            glow = accent if abs(lum(accent) - lum(bg)) > 0.1 else _shade(bg, 1.6)
            circle = "m 0 -260 b 144 -260 260 -144 260 0 b 260 144 144 260 0 260 b -144 260 -260 144 -260 0 b -260 -144 -144 -260 0 -260"
            ev.append(_ev(a, e + T, "Bar", f"{{\\move({gx},{gy},{gx + 60},{gy - 70})\\c{ass_col(glow)}\\alpha&HB8&\\blur60\\fscx70\\fscy70\\t(\\fscx110\\fscy110)\\p1}}{circle}"))
            ev.append(_ev(a + 0.04, e, "Type", f"{{\\pos(360,610)}}" + intro + _fo(text, "Archivo Black") + body))
        elif kinds[i] == "card":
            ev.append(_ev(a + 0.15, e, "Low", f"{{\\pos(360,1000)}}" + intro.replace(f"\\fs{size}", f"\\fs{min(size, 76)}") + _fo(text, "Archivo Black") + body))
        else:
            ev.append(_ev(a + 0.1, e, "Low", f"{{\\pos(360,930)}}" + intro.replace(f"\\fs{size}", f"\\fs{min(size, 80)}") + _fo(text, "Archivo Black") + body))
    # end card: logo letters arrive one by one, tagline, call-to-action
    brand = brief["brand"]
    a = end_start
    if script_of(brand)[0] == "Bricolage Grotesque":
        letters = "".join(f"{{\\alpha&HFF&\\t({120 + k * 55},{300 + k * 55},\\alpha&H00&)}}{ass_escape(ch)}" for k, ch in enumerate(brand))
    else:
        letters = ass_escape(brand)
    if not has_logo:
        ev.append(_ev(a + 0.05, total, "Logo", "{\\pos(360,560)\\fscx88\\fscy88\\t(0,600,\\fscx100\\fscy100)}" + _fo(brand, "Instrument Serif") + letters))
    line = clean(kit["idea"]["line"])
    ev.append(_ev(a + 0.55, total, "Line", "{\\pos(360,680)\\fad(350,0)}" + _fo(line, "Poppins") + ass_escape(line)))
    cta = clean((kit["posts"][0].get("cta") if kit.get("posts") else "") or "Try it today")
    ev.append(_ev(a + 0.95, total, "Pill", "{\\pos(360,860)\\fad(300,0)}" + _fo(cta, "Poppins") + ass_escape(cta)))
    ev.append(_ev(a, total, "Disc", "AI-ASSISTED"))
    return render._ass_header(W, H, styles) + "\n".join(ev) + "\n"


# ------------------------------------------------------------------ the reel
async def reel(kit: dict, brief: dict, photo: Path, base: Path) -> dict:
    cols = [rgb(c) for c in kit["brand"]["colors"]]
    P, D, L = cols
    beats = [dict(b) for b in kit["reel"]]

    # 1. voice: one continuous take; the edit follows it
    lines = [b.get("vo") or b.get("text") or "" for b in beats] + [f"{brief['brand']}. {kit['idea']['line']}"]
    lines = [l if l.strip() else "." for l in lines]
    vo_path = base / "voice.mp3"
    from .direction import plan
    profile = plan(brief)
    vo = await voice.take(lines, vo_path) if profile.get("voice") != "none" else {"duration": 0}
    if vo["duration"] and len(vo["starts"]) == len(lines):
        s = vo["starts"]
        starts = [0.0] + [LEAD + s[i] - 0.12 for i in range(1, len(beats))]
        end_start = LEAD + s[-1] - 0.15
        durs = [max(1.0, starts[i + 1] - starts[i]) for i in range(len(beats) - 1)] + [max(1.0, end_start - starts[-1])]
        end_dur = min(3.8, max(2.8, LEAD + vo["duration"] - end_start + 1.2))
    else:  # no voice available: a clean, musical edit
        durs = [max(1.1, (profile["seconds"]-3)/len(beats)) if profile["seconds"] else 1.9] * len(beats)
        starts = [sum(durs[:i]) for i in range(len(beats))]
        end_start, end_dur = sum(durs), 3.0
        vo_path = None
    # re-derive starts from durations so clips and captions agree exactly
    starts = [sum(durs[:i]) for i in range(len(durs))]
    end_start = sum(durs)

    # 2. scenes
    product = Path(brief["_product"]) if brief.get("_product") and Path(brief["_product"]).exists() else None
    logo = Path(brief["_logo"]) if brief.get("_logo") and Path(brief["_logo"]).exists() else None
    photo_idx = [i for i, b in enumerate(beats) if b.get("show") == "photo"]
    kinds = []
    for i, b in enumerate(beats):
        show = b.get("show", "type")
        role = b.get("role", "")
        if show == "product" or role in ("twist_hero", "tagline"):
            kinds.append("card" if product else "full")
        elif show in ("photo", "video") or role in ("hook", "conflict"):
            kinds.append("full")
        else:
            kinds.append("type")
    cycle = [D, P, D, L, P]
    k = 0
    clips = []
    for i, b in enumerate(beats):
        out = base / f"scene{i + 1:02d}.mp4"
        length = durs[i] + T
        if kinds[i] == "type":
            bg = cycle[k % len(cycle)]
            k += 1
            b["_bg"] = bg
            # drift the gradient AWAY from the text colour so words stay readable
            light_text = on(bg)[0] > 128
            await _gradient_clip(bg, _shade(bg, 0.62 if light_text else 1.08), length, out, i + 3)
        elif kinds[i] == "card":
            b["_bg"] = D
            await _card_clip(product or photo, D, _shade(P, 0.55), length, out, i + 3)
        else:
            b["_bg"] = D
            await _photo_clip(photo, D, length, out)
        clips.append(out)
    end_clip = base / "scene_end.mp4"
    await _end_clip(P, _shade(P, 0.72 if lum(P) > 0.3 else 1.4), end_dur, end_clip, logo)
    clips.append(end_clip)

    # 3. edit: chain xfades
    inputs = []
    for c in clips:
        inputs += ["-i", c.name]
    graph, last = [], "[0:v]"
    for i in range(1, len(clips)):
        tr = "fade" if i == len(clips) - 1 else TRANSITIONS[(i - 1) % len(TRANSITIONS)]
        off = starts[i] if i < len(beats) else end_start
        graph.append(f"{last}[{i}:v]xfade=transition={tr}:duration={T}:offset={off:.3f}[x{i}]")
        last = f"[x{i}]"
    cut = base / "cut.mp4"
    if common.LEAN:  # small hosts: join two clips at a time so only two decoders are ever open
        acc = clips[0]
        for i in range(1, len(clips)):
            tr = "fade" if i == len(clips) - 1 else TRANSITIONS[(i - 1) % len(TRANSITIONS)]
            off = starts[i] if i < len(beats) else end_start
            step = base / f"join{i:02d}.mp4"
            await ffmpeg("-i", acc.name, "-i", clips[i].name, "-filter_complex", f"[0:v][1:v]xfade=transition={tr}:duration={T}:offset={off:.3f}[v]",
                         "-map", "[v]", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", step.name, cwd=base)
            if acc != clips[0]:
                acc.unlink(missing_ok=True)
            acc = step
        acc.replace(cut)
    else:
        await ffmpeg(*inputs, "-filter_complex", ";".join(graph), "-map", last, "-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
                     "-pix_fmt", "yuv420p", cut.name, cwd=base)

    # 4. graphics + sound
    ass = base / "reel.ass"
    word_times = {}
    if vo_path and vo.get("line_words"):
        for i in range(len(beats)):
            if i < len(vo["line_words"]):
                word_times[i] = [LEAD + o for o in vo["line_words"][i]]
    ass.write_text(_ass(beats, starts, durs, end_start, end_dur, kit, brief, kinds, cols, word_times, bool(logo)), encoding="utf-8")
    total = end_start + end_dur
    mood = profile["music"]
    pops = [starts[i] + 0.09 for i in range(len(beats))] + [end_start + 0.12]
    score = base / "music.wav"
    if mood == "none":
        await asyncio.to_thread(music.sfx, [], total, score)
    else:
        await asyncio.to_thread(music.score, total + 0.2, starts[1:] + [end_start], pops, end_start, mood, score)

    fonts = os.path.relpath(render.FONTS_DIR, base).replace("\\", "/")
    out = base / "reel.mp4"
    args = ["-i", cut.name, "-i", score.name]
    if vo_path:
        args += ["-i", vo_path.name]
        afilter = (f"[2:a]aresample=44100,adelay={int(LEAD * 1000)}|{int(LEAD * 1000)},volume=1.5,asplit=2[vo1][vo2];"
                   f"[1:a]volume=0.5[m];[m][vo1]sidechaincompress=threshold=0.025:ratio=9:attack=8:release=380[md];"
                   f"[md][vo2]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=9[a]")
    else:
        afilter = "[1:a]loudnorm=I=-14:TP=-1.5[a]"
    vfilter = f"[0:v]ass=filename={ass.name}:fontsdir={fonts},noise=alls=3:allf=t,vignette=PI/5,format=yuv420p[v]"
    if common.LEAN:  # small hosts: picture, sound and the final join as three light passes instead of one heavy one
        pic, snd = base / "graded.mp4", base / "mix.m4a"
        small = vfilter.replace("[0:v]ass=", "[0:v]scale=540:960,ass=")  # half the pixels: fits a 256 MB host
        await ffmpeg("-i", cut.name, "-filter_complex", small, "-map", "[v]", "-an", "-t", f"{total:.3f}",
                     "-c:v", "libx264", "-preset", "medium", "-crf", "19", pic.name, cwd=base)
        await ffmpeg(*args[2:], "-filter_complex", afilter.replace("[1:a]", "[0:a]").replace("[2:a]", "[1:a]"), "-map", "[a]",
                     "-t", f"{total:.3f}", "-c:a", "aac", "-b:a", "160k", snd.name, cwd=base)
        await ffmpeg("-i", pic.name, "-i", snd.name, "-map", "0:v", "-map", "1:a", "-c", "copy", "-movflags", "+faststart", out.name, cwd=base)
        pic.unlink(missing_ok=True)
        snd.unlink(missing_ok=True)
    else:
        await ffmpeg(*args, "-filter_complex", vfilter + ";" + afilter, "-map", "[v]", "-map", "[a]", "-t", f"{total:.3f}",
                     "-c:v", "libx264", "-preset", "medium", "-crf", "25", "-maxrate", "3500k", "-bufsize", "7000k", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart",
                     out.name, cwd=base)

    poster = base / "reel_poster.jpg"
    await render.poster(base, out, poster, min(total - 0.5, (starts[1] if len(starts) > 1 else 0) + 0.8))
    for c in clips + [cut]:
        c.unlink(missing_ok=True)
    return {"path": out, "poster": poster, "duration": round(total, 1)}
