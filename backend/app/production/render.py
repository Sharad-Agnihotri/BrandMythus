"""Renders the animatic (9:16 MP4) and meme images. All text goes through libass, which shapes
every Indian script correctly; Pillow only draws backgrounds and layouts."""
import os
import re
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

from .common import (BONE, FONTS_DIR, FPS, H, HALDI, INK, KUMKUM, W, ass_escape, ass_time, ffmpeg, spoken,
                     script_of)

# ASS colours are &HAABBGGRR
WHITE, INK_A, HALDI_A, KUMKUM_A, BONE_A = "&H00FFFFFF", "&H000A0C0D", "&H004AA6D6", "&H003A64D0", "&H00D6E4EC"


def _font_override(text: str) -> str:
    font = script_of(text)[0]
    return "" if font == "Bricolage Grotesque" else f"{{\\fn{font}}}"


def _fonts_rel(cwd: Path) -> str:
    return os.path.relpath(FONTS_DIR, cwd).replace("\\", "/")


def _ass_header(w: int, h: int, styles: list[str]) -> str:
    return ("[Script Info]\nScriptType: v4.00+\nPlayResX: %d\nPlayResY: %d\nWrapStyle: 0\nScaledBorderAndShadow: yes\n\n"
            "[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, "
            "Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, "
            "Alignment, MarginL, MarginR, MarginV, Encoding\n%s\n\n[Events]\n"
            "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n") % (w, h, "\n".join(styles))


def _style(name, font, size, colour, back="&H00000000", bold=0, italic=0, border=1, outline=0, shadow=0,
           align=2, ml=40, mr=40, mv=40, outline_col="&H00000000") -> str:
    return (f"Style: {name},{font},{size},{colour},{colour},{outline_col},{back},{bold},{italic},0,0,100,100,0,0,"
            f"{border},{outline},{shadow},{align},{ml},{mr},{mv},1")


def _event(start, end, style, text, layer=0) -> str:
    return f"Dialogue: {layer},{ass_time(start)},{ass_time(end)},{style},,0,0,0,,{text}"


# ------------------------------------------------------------------ animatic
def end_card(path: Path) -> None:
    img = Image.new("RGB", (W, H), INK)
    d = ImageDraw.Draw(img)
    d.ellipse([W * 0.1, H * 0.25, W * 1.1, H * 0.85], fill=(70, 32, 18))
    d.ellipse([-W * 0.3, H * 0.55, W * 0.5, H * 1.1], fill=(60, 48, 22))
    img.filter(ImageFilter.GaussianBlur(140)).save(path, quality=92)


def write_ass(path: Path, scenes: list[dict], durations: list[float], brand: str, end_line: str) -> list[tuple]:
    styles = [
        _style("Cap", "Bricolage Grotesque", 44, WHITE, back="&H6E0D0C0A", bold=1, border=3, outline=14, align=2, ml=56, mr=56, mv=250),
        _style("Label", "Bricolage Grotesque", 21, HALDI_A, bold=1, border=1, outline=0, align=7, ml=40, mr=40, mv=110),
        _style("Brand", "Instrument Serif", 128, BONE_A, border=1, outline=0, align=5, mv=0),
        _style("End", "Bricolage Grotesque", 36, BONE_A, border=1, outline=0, align=8, ml=70, mr=70, mv=760),
        _style("Disc", "Bricolage Grotesque", 17, "&H6ED6E4EC", border=1, outline=0, align=7, ml=40, mv=60),
    ]
    events, cues, t = [], [], 0.0
    for i, (sc, dur) in enumerate(zip(scenes, durations)):
        a, b = t, t + dur
        label = f"SCENE {i + 1}  ·  {(sc.get('shot') or '').upper()}"[:48]
        events.append(_event(a, b, "Label", ass_escape(label)))
        line = spoken(sc.get("dialogue") or "") or sc.get("super") or ""
        if line:
            events.append(_event(a + 0.1, b - 0.05, "Cap", "{\\fad(140,120)}" + _font_override(line) + ass_escape(line)))
            cues.append((a + 0.1, b - 0.05, line))
        t = b
    end_a, end_b = t, t + durations[-1]
    events.append(_event(end_a + 0.15, end_b, "Brand", "{\\fad(400,0)}" + _font_override(brand) + ass_escape(brand)))
    if end_line:
        events.append(_event(end_a + 0.6, end_b, "End", "{\\fad(400,0)}" + _font_override(end_line) + ass_escape(end_line)))
        cues.append((end_a + 0.6, end_b, end_line))
    events.append(_event(0, end_b, "Disc", "AI-ASSISTED ANIMATIC  ·  BRANDMYTHUS"))
    path.write_text(_ass_header(W, H, styles) + "\n".join(events) + "\n", encoding="utf-8")
    return cues


def write_srt(path: Path, cues: list[tuple]) -> None:
    def ts(x):
        ms = int(round(x * 1000))
        return f"{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}"
    path.write_text("\n".join(f"{i + 1}\n{ts(a)} --> {ts(b)}\n{txt}\n" for i, (a, b, txt) in enumerate(cues)), encoding="utf-8")


async def animatic(cwd: Path, frames: list[Path], audios: list[Path | None], durations: list[float], ass: Path, out: Path) -> None:
    """frames/audios/durations include the end card as the last item."""
    args, graph, labels = [], [], []
    for f in frames:
        args += ["-i", f.name if f.parent == cwd else str(f)]
    audio_idx = {}
    for i, a in enumerate(audios):
        if a:
            audio_idx[i] = len(frames) + len(audio_idx)
            args += ["-i", os.path.relpath(a, cwd)]
    for i, dur in enumerate(durations):
        n = max(2, int(dur * FPS))
        zin = i % 2 == 0
        z = f"1+0.13*on/{n}" if zin else f"1.13-0.13*on/{n}"
        dx = (-1 if i % 3 == 0 else 1) * 60
        graph.append(f"[{i}:v]scale={W * 2}:{H * 2},zoompan=z='{z}':x='iw/2-(iw/zoom/2)+{dx}*on/{n}':y='ih/2-(ih/zoom/2)':"
                     f"d={n}:s={W}x{H}:fps={FPS},setsar=1,format=yuv420p[v{i}]")
        if i in audio_idx:
            graph.append(f"[{audio_idx[i]}:a]aresample=44100,aformat=channel_layouts=stereo,apad,atrim=0:{dur:.3f},asetpts=PTS-STARTPTS[a{i}]")
        else:
            graph.append(f"anullsrc=r=44100:cl=stereo,atrim=0:{dur:.3f}[a{i}]")
        labels.append(f"[v{i}][a{i}]")
    graph.append(f"{''.join(labels)}concat=n={len(durations)}:v=1:a=1[vc][ac]")
    graph.append(f"[vc]ass=filename={ass.name}:fontsdir={_fonts_rel(cwd)}[vout]")
    await ffmpeg(*args, "-filter_complex", ";".join(graph), "-map", "[vout]", "-map", "[ac]",
                 "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p",
                 "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", out.name, cwd=cwd)


async def poster(cwd: Path, video: Path, out: Path, at: float) -> None:
    await ffmpeg("-ss", f"{at:.2f}", "-i", video.name, "-frames:v", "1", "-q:v", "3", out.name, cwd=cwd)


# ------------------------------------------------------------------ memes
def _cover(img: Image.Image, w: int, h: int) -> Image.Image:
    s = max(w / img.width, h / img.height)
    img = img.resize((round(img.width * s), round(img.height * s)), Image.LANCZOS)
    l, t = (img.width - w) // 2, (img.height - h) // 2
    return img.crop((l, t, l + w, t + h))


async def meme(template: str, top: str, bottom: str, photo: Path, brand: str, out: Path) -> None:
    S = 1080
    bg = Image.new("RGB", (S, S), INK)
    d = ImageDraw.Draw(bg)
    styles, ev = [], []
    handle = "@" + re.sub(r"\W+", "", brand.lower())
    if template == "pov":
        d.rectangle([0, 0, S, 300], fill=(10, 10, 10))
        bg.paste(_cover(Image.open(photo).convert("RGB"), S, 560), (0, 300))
        d.rectangle([0, 860, S, S], fill=KUMKUM)
        styles = [_style("T", "Bricolage Grotesque", 58, WHITE, bold=1, align=7, ml=64, mr=64, mv=0),
                  _style("B", "Bricolage Grotesque", 50, INK_A, bold=1, align=7, ml=64, mr=64, mv=0)]
        ev = [_event(0, 5, "T", "{\\pos(64,64)}" + _font_override(top) + ass_escape(top)),
              _event(0, 5, "B", "{\\pos(64,912)}" + _font_override(bottom) + ass_escape(bottom))]
    elif template == "two_panel":
        top_img = _cover(Image.open(photo).convert("RGB"), S, 540)
        bg.paste(Image.blend(top_img, Image.new("RGB", top_img.size, (0, 0, 0)), 0.45), (0, 0))
        d.rectangle([0, 540, S, S], fill=HALDI)
        styles = [_style("T", "Bricolage Grotesque", 64, WHITE, bold=1, align=5, ml=80, mr=80),
                  _style("B", "Bricolage Grotesque", 60, INK_A, bold=1, align=5, ml=80, mr=80)]
        ev = [_event(0, 5, "T", "{\\pos(540,270)}" + _font_override(top) + ass_escape(top)),
              _event(0, 5, "B", "{\\pos(540,810)}" + _font_override(bottom) + ass_escape(bottom))]
    else:  # "nobody" / "tweet": a social post card
        light = template == "nobody"
        bg = Image.new("RGB", (S, S), (244, 239, 230) if light else (21, 24, 28))
        d = ImageDraw.Draw(bg)
        d.ellipse([64, 64, 164, 164], fill=KUMKUM)
        thumb = _cover(Image.open(photo).convert("RGB"), S - 128, 380)
        mask = Image.new("L", thumb.size, 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, *thumb.size], 28, fill=255)
        bg.paste(thumb, (64, S - 64 - 380), mask)
        col = INK_A if light else WHITE
        styles = [_style("H", "Bricolage Grotesque", 34, "&H00777777", bold=1, align=7),
                  _style("T", "Bricolage Grotesque", 50, col, bold=1, align=7, ml=64, mr=64)]
        ev = [_event(0, 5, "H", "{\\pos(190,92)}" + ass_escape(f"{brand}  {handle}")),
              _event(0, 5, "T", "{\\pos(64,210)}" + _font_override(top + bottom) + ass_escape(top) + "\\N\\N" + ass_escape(bottom))]
    bg_path = out.with_suffix(".bg.png")
    bg.save(bg_path)
    ass = out.with_suffix(".ass")
    ass.write_text(_ass_header(S, S, styles) + "\n".join(ev) + "\n", encoding="utf-8")
    cwd = out.parent
    await ffmpeg("-i", bg_path.name, "-vf", f"ass=filename={ass.name}:fontsdir={_fonts_rel(cwd)}", "-frames:v", "1", out.name, cwd=cwd)
    bg_path.unlink(missing_ok=True)
    ass.unlink(missing_ok=True)
