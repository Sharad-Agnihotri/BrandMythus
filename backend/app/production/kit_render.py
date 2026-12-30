"""Campaign kit renderer: designed post creatives (PNG) and a kinetic-typography reel (MP4).

Pillow draws photos, shapes and colour fields; every word goes through libass so Indian scripts shape
correctly. Fonts: Archivo Black (punch), Instrument Serif (elegance), Poppins (body)."""
import re
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

from .common import FONTS_DIR, ass_escape, ass_time, ffmpeg, script_of
from . import render

POPPINS_BOLD = FONTS_DIR / "Poppins-Bold.ttf"


# ------------------------------------------------------------------ colour helpers
def rgb(hexc: str) -> tuple[int, int, int]:
    h = hexc.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def lum(c) -> float:
    def ch(v):
        v /= 255
        return v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
    r, g, b = c
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)


def on(c) -> tuple[int, int, int]:
    """Readable text colour on background c."""
    return (20, 17, 14) if lum(c) > 0.42 else (246, 240, 230)


def ass_col(c, alpha: int = 0) -> str:
    r, g, b = c
    return f"&H{alpha:02X}{b:02X}{g:02X}{r:02X}"


def clean(text: str) -> str:
    t = re.sub(r"\[[^\]]*\]|\([^)]*\)", "", str(text or ""))
    t = re.sub(r"^\s*[A-Za-z]{2,12}:\s+", "", t)  # "Friend: ..." speaker labels
    t = t.replace("“", "").replace("”", "").replace('"', "")
    return re.sub(r"\s+", " ", t).strip(" -—:")


def fo(text: str, latin: str) -> str:
    """Font override: Indian scripts need their Noto face; Latin keeps the design font."""
    f = script_of(text)[0]
    return f"{{\\fn{latin}}}" if f == "Bricolage Grotesque" else f"{{\\fn{f}}}"


def _style(name, font, size, colour, bold=0, align=7, ml=80, mr=80, mv=0, border=1, outline=0, back="&H00000000", spacing=0) -> str:
    # libass paints an opaque box (BorderStyle 3) with the outline colour, so boxes take their colour from `back`
    oc = back if border == 3 else "&H00000000"
    return (f"Style: {name},{font},{size},{colour},{colour},{oc},{back},{bold},0,0,0,100,100,{spacing},0,"
            f"{border},{outline},0,{align},{ml},{mr},{mv},1")


def _header(w, h, styles) -> str:
    return render._ass_header(w, h, styles)


def _ev(start, end, style, text, layer=0) -> str:
    return f"Dialogue: {layer},{ass_time(start)},{ass_time(end)},{style},,0,0,0,,{text}"


def cover(img: Image.Image, w: int, h: int, focus_y: float = 0.45) -> Image.Image:
    s = max(w / img.width, h / img.height)
    img = img.resize((round(img.width * s), round(img.height * s)), Image.LANCZOS)
    left = (img.width - w) // 2
    top = int(max(0, min(img.height - h, img.height * focus_y - h / 2)))
    return img.crop((left, top, left + w, top + h))


def gradient(w: int, h: int, start_alpha: int, end_alpha: int, colour=(0, 0, 0)) -> Image.Image:
    g = Image.new("L", (1, h))
    for y in range(h):
        g.putpixel((0, y), int(start_alpha + (end_alpha - start_alpha) * (y / max(h - 1, 1)) ** 1.6))
    g = g.resize((w, h))
    layer = Image.new("RGBA", (w, h), (*colour, 0))
    layer.putalpha(g)
    return layer


def grain(img: Image.Image, amount: int = 10) -> Image.Image:
    noise = Image.effect_noise(img.size, 40).convert("L").point(lambda v: 128 + (v - 128) * amount // 40)
    return Image.blend(img.convert("RGB"), Image.merge("RGB", [noise] * 3), 0.05)


def rounded(img: Image.Image, r: int) -> tuple[Image.Image, Image.Image]:
    mask = Image.new("L", img.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, *img.size], r, fill=255)
    return img, mask


def place_logo(bg: Image.Image, logo: Path, at: tuple[int, int], anchor: str = "lt", h: int = 64) -> None:
    """The client's logo on a soft light badge, so any logo colour reads on any background."""
    lg = Image.open(logo).convert("RGBA")
    lg = lg.resize((max(1, int(lg.width * h / lg.height)), h), Image.LANCZOS)
    if lg.width > 380:
        lg = lg.resize((380, max(1, int(lg.height * 380 / lg.width))), Image.LANCZOS)
    pad = 18
    badge = Image.new("RGBA", (lg.width + pad * 2, lg.height + pad * 2), (0, 0, 0, 0))
    ImageDraw.Draw(badge).rounded_rectangle([0, 0, *badge.size], 22, fill=(250, 247, 240, 235))
    badge.alpha_composite(lg, (pad, pad))
    x, y = at
    if anchor[0] == "r":
        x -= badge.width
    if bg.mode != "RGBA":
        bg_rgba = bg.convert("RGBA")
        bg_rgba.alpha_composite(badge, (x, y))
        bg.paste(bg_rgba.convert(bg.mode))
    else:
        bg.alpha_composite(badge, (x, y))


async def _burn(bg: Image.Image, ass_text: str, out: Path, logo: Path | None = None, at=(80, 60), anchor="lt") -> None:
    if logo:
        place_logo(bg, logo, at, anchor)
    bg_path, ass_path = out.with_suffix(".bg.png"), out.with_suffix(".ass")
    bg.convert("RGB").save(bg_path)
    ass_path.write_text(ass_text, encoding="utf-8")
    await ffmpeg("-i", bg_path.name, "-vf", f"ass=filename={ass_path.name}:fontsdir={render._fonts_rel(out.parent)}",
                 "-frames:v", "1", out.name, cwd=out.parent)
    bg_path.unlink(missing_ok=True)
    ass_path.unlink(missing_ok=True)


def _pill(d: ImageDraw.ImageDraw, x: int, y: int, text: str, fill, size: int = 34) -> int:
    f = ImageFont.truetype(str(POPPINS_BOLD), size)
    w = int(d.textlength(text, font=f)) + size * 2 if text else 0
    if w:
        d.rounded_rectangle([x, y, x + w, y + int(size * 2.1)], int(size * 1.05), fill=fill)
    return w


# ------------------------------------------------------------------ posts
async def post(layout: str, p: dict, kit: dict, brief: dict, photo: Path, out: Path) -> None:
    P, D, L = (rgb(c) for c in kit["brand"]["colors"])
    brand = brief["brand"]
    logo = Path(brief["_logo"]) if brief.get("_logo") and Path(brief["_logo"]).exists() else None
    product = Path(brief["_product"]) if brief.get("_product") and Path(brief["_product"]).exists() else None
    mark = "" if logo else brand  # the wordmark is replaced by the real logo when we have it
    head, sub, cta = clean(p.get("headline")), clean(p.get("sub")), clean(p.get("cta"))
    sub = re.sub(rf"^\s*{re.escape(brand)}\s*:\s*", "", sub, flags=re.I)  # chat replies already come "from" the brand
    # lifestyle photo for the poster; the client's real product everywhere it can be the hero
    src = product if (product and layout in ("bold", "chat", "story")) else photo
    world = (kit.get("worlds") or [{}])[0]
    board = world.get("boards", {}).get(p.get("type") or "product")
    if board and not brief.get("classic"):
        if product and p.get("type") == "product":
            src = product
        elif p.get("scene_file"):
            src = photo
        if world["dl"].get("hideLogo"):
            mark, logo = "", None
        if world["dl"].get("hideAction"):
            cta = ""
        if world["dl"].get("headlineOnly"):
            sub = ""
    pic = Image.open(src).convert("RGB")
    if board and not brief.get("classic"):
        if world["dl"]["treat"] == "mono":
            pic = pic.convert("L").convert("RGB")
        if board.get("imageOnly"):
            cover(pic, 1080, 1350).save(out)
            return
        if board["mode"] == "type":
            D = rgb(world["pal"][board["ground"]])
            pic = Image.new("RGB", (1080, 1350), D)
            layout = "poster"
        elif board["mode"] == "bleed":
            layout = "poster"

    if layout == "poster":
        W, H = 1080, 1350
        bg = cover(pic, W, H).convert("RGBA")
        bg.alpha_composite(gradient(W, int(H * 0.62), 0, 235, D), (0, H - int(H * 0.62)))
        d = ImageDraw.Draw(bg)
        _pill(d, 80, 1218, cta, P, 30)
        T = on(D)
        styles = [_style("Brand", "Instrument Serif", 56, ass_col((255, 255, 255))),
                  _style("Head", "Instrument Serif", 104, ass_col(T), mr=90),
                  _style("Sub", "Poppins", 36, ass_col(T, 0x30), mr=110),
                  _style("Cta", "Poppins", 30, ass_col(on(P)), bold=1)]
        ev = [_ev(0, 5, "Brand", "{\\an7\\pos(80,70)\\i1}" + ass_escape(mark)),
              _ev(0, 5, "Head", "{\\an1\\pos(80,1110)}" + fo(head, "Instrument Serif") + ass_escape(head)),
              _ev(0, 5, "Sub", "{\\an7\\pos(80,1130)}" + fo(sub, "Poppins") + ass_escape(sub))]
        if cta:
            ev.append(_ev(0, 5, "Cta", "{\\an7\\pos(110,1232)}" + fo(cta, "Poppins") + ass_escape(cta)))
        await _burn(grain(bg), _header(W, H, styles) + "\n".join(ev) + "\n", out, logo, (80, 50))

    elif layout == "bold":
        W, H = 1080, 1350
        bg = Image.new("RGB", (W, H), P)
        ph = cover(pic, W - 160, 560, 0.5)
        img, mask = rounded(ph, 40)
        bg.paste(img, (80, H - 80 - 560), mask)
        T = on(P)
        size = 118 if len(head) <= 22 else 96 if len(head) <= 38 else 78
        styles = [_style("Brand", "Instrument Serif", 46, ass_col(T)),
                  _style("Head", "Archivo Black", size, ass_col(T), mr=80, spacing=-1),
                  _style("Sub", "Poppins", 36, ass_col(T, 0x20), mr=120)]
        ev = [_ev(0, 5, "Brand", "{\\an9\\pos(1000,70)\\i1}" + ass_escape(mark)),
              _ev(0, 5, "Head", "{\\an7\\pos(80,150)}" + fo(head, "Archivo Black") + ass_escape(head)),
              _ev(0, 5, "Sub", "{\\an1\\pos(80,670)}" + fo(sub, "Poppins") + ass_escape(sub))]
        await _burn(grain(bg), _header(W, H, styles) + "\n".join(ev) + "\n", out, logo, (1000, 50), "rt")

    elif layout == "chat":
        W, H = 1080, 1350
        bg = Image.new("RGB", (W, H), L)
        d = ImageDraw.Draw(bg)
        d.rectangle([0, 0, W, 170], fill=D)
        d.ellipse([60, 45, 140, 125], fill=P)
        ph = cover(pic, W - 160, 420, 0.5)
        img, mask = rounded(ph, 36)
        bg.paste(img, (80, H - 80 - 420), mask)
        TL = on(L)
        styles = [_style("Name", "Poppins", 38, ass_col(on(D)), bold=1),
                  _style("Status", "Poppins", 26, ass_col(on(D), 0x60)),
                  _style("Them", "Poppins", 44, ass_col((20, 17, 14)), border=3, outline=26, back=ass_col((255, 255, 255)), ml=110, mr=260),
                  _style("Us", "Poppins", 44, ass_col(on(P)), border=3, outline=26, back=ass_col(P), ml=300, mr=110, align=9),
                  _style("Time", "Poppins", 24, ass_col(TL, 0x70))]
        ev = [_ev(0, 5, "Name", "{\\an7\\pos(165,52)}" + ass_escape(brand)),
              _ev(0, 5, "Status", "{\\an7\\pos(165,100)}online"),
              _ev(0, 5, "Them", "{\\an7\\pos(110,270)}" + fo(head, "Poppins") + ass_escape(head)),
              _ev(0, 5, "Us", "{\\an9\\pos(970,560)}" + fo(sub, "Poppins") + ass_escape(sub)),
              _ev(0, 5, "Time", "{\\an9\\pos(970,500)}just now")]
        await _burn(bg, _header(W, H, styles) + "\n".join(ev) + "\n", out, logo, (1020, 36), "rt")

    else:  # story
        W, H = 1080, 1920
        bg = Image.new("RGB", (W, H), D).convert("RGBA")
        bg.paste(cover(pic, W, 1180, 0.45), (0, 0))
        bg.alpha_composite(gradient(W, 360, 0, 255, D), (0, 1180 - 360))
        d = ImageDraw.Draw(bg)
        if cta:
            f = ImageFont.truetype(str(POPPINS_BOLD), 38)
            w = int(d.textlength(cta, font=f)) + 120
            d.rounded_rectangle([(W - w) // 2, 1700, (W + w) // 2, 1790], 45, fill=P)
        T = on(D)
        styles = [_style("Brand", "Instrument Serif", 58, ass_col((255, 255, 255))),
                  _style("Head", "Instrument Serif", 116, ass_col(T), mr=90),
                  _style("Sub", "Poppins", 40, ass_col(T, 0x30), mr=110),
                  _style("Cta", "Poppins", 38, ass_col(on(P)), bold=1, align=8)]
        ev = [_ev(0, 5, "Brand", "{\\an7\\pos(80,90)\\i1}" + ass_escape(mark)),
              _ev(0, 5, "Head", "{\\an7\\pos(80,1180)}" + fo(head, "Instrument Serif") + ass_escape(head)),
              _ev(0, 5, "Sub", "{\\an7\\pos(80,1520)}" + fo(sub, "Poppins") + ass_escape(sub))]
        if cta:
            ev.append(_ev(0, 5, "Cta", "{\\an8\\pos(540,1718)}" + fo(cta, "Poppins") + ass_escape(cta)))
        await _burn(grain(bg), _header(W, H, styles) + "\n".join(ev) + "\n", out, logo, (80, 70))


# ------------------------------------------------------------------ reel
RW, RH = 720, 1280


def _type_bg(c, path: Path, k: int) -> None:
    """A colour field with a soft light blob so the camera move has something to breathe on."""
    img = Image.new("RGB", (RW, RH), c)
    d = ImageDraw.Draw(img)
    lighter = tuple(min(255, int(v * 1.18 + 12)) for v in c)
    x = [RW * 0.2, RW * 0.8, RW * 0.5][k % 3]
    d.ellipse([x - 520, RH * 0.15 - 520, x + 520, RH * 0.15 + 520], fill=lighter)
    grain(img.filter(ImageFilter.GaussianBlur(160)), 14).save(path, quality=93)


def _photo_bg(photo: Path, path: Path, D, k: int) -> None:
    img = cover(Image.open(photo).convert("RGB"), RW, RH, [0.45, 0.35, 0.6][k % 3]).convert("RGBA")
    img.alpha_composite(gradient(RW, int(RH * 0.5), 0, 210, D), (0, RH // 2))
    img.convert("RGB").save(path, quality=93)


def reel_ass(path: Path, beats: list[dict], durations: list[float], kit: dict, brief: dict, cols: list) -> list[tuple]:
    P, D, L = cols
    styles = [_style("Big", "Archivo Black", 88, ass_col((255, 255, 255)), align=5, ml=60, mr=60, spacing=-1),
              _style("Low", "Archivo Black", 64, ass_col((255, 255, 255)), align=2, ml=60, mr=60, mv=230, spacing=-1),
              _style("Tag", "Instrument Serif", 34, ass_col((255, 255, 255))),
              _style("EndBrand", "Instrument Serif", 132, ass_col(on(P)), align=5),
              _style("EndLine", "Poppins", 38, ass_col(on(P)), bold=1, align=8, ml=70, mr=70),
              _style("Disc", "Poppins", 16, ass_col(on(P), 0x70), align=2, mv=50)]
    ev, cues, t = [], [], 0.0
    pop = "{\\fscx62\\fscy62\\alpha&HFF&\\t(0,160,\\fscx106\\fscy106\\alpha&H00&)\\t(160,260,\\fscx100\\fscy100)}"
    for i, (b, dur) in enumerate(zip(beats, durations)):
        a, e = t, t + dur
        text = clean(b.get("text"))
        bgc = b["_bg"]
        tc = ass_col(on(bgc)) if b["show"] == "type" else ass_col((255, 255, 255))
        ev.append(_ev(a, e, "Tag", f"{{\\an7\\pos(40,60)\\i1\\c{tc}}}" + ass_escape(brief["brand"])))
        if text:
            size = 124 if len(text) <= 12 else 100 if len(text) <= 22 else 80
            style = "Big" if b["show"] == "type" else "Low"
            if style == "Low":
                size = min(size, 78)
            body = ass_escape(text)
            # punch: the last word in the accent colour when it reads clearly on this background
            acc = P if bgc != P else (L if lum(L) > lum(P) else D)
            if b["show"] == "type" and abs(lum(acc) - lum(bgc)) > 0.18 and " " in text.strip() and script_of(text)[0] == "Bricolage Grotesque":
                head_, last = body.rsplit(" ", 1)
                body = f"{head_} {{\\c{ass_col(acc)}}}{last}"
            ev.append(_ev(a + 0.05, e, style, pop + f"{{\\fs{size}\\c{tc}}}" + fo(text, "Archivo Black") + body))
            cues.append((a + 0.05, e, text))
        t = e
    end_a, end_b = t, t + durations[-1]
    line = clean(kit["idea"]["line"])
    ev.append(_ev(end_a + 0.1, end_b, "EndBrand", "{\\fad(250,0)\\fscx90\\fscy90\\t(0,400,\\fscx100\\fscy100)}" + fo(brief["brand"], "Instrument Serif") + ass_escape(brief["brand"])))
    ev.append(_ev(end_a + 0.45, end_b, "EndLine", "{\\fad(300,0)\\pos(360,760)}" + fo(line, "Poppins") + ass_escape(line)))
    ev.append(_ev(end_a, end_b, "Disc", "AI-ASSISTED"))
    cues.append((end_a + 0.45, end_b, line))
    path.write_text(_header(RW, RH, styles) + "\n".join(ev) + "\n", encoding="utf-8")
    return cues


async def reel(kit: dict, brief: dict, photo: Path, base: Path, vo_lengths: list[float], vo_paths: list[Path | None]) -> dict:
    cols = [rgb(c) for c in kit["brand"]["colors"]]
    P, D, L = cols
    beats = [dict(b) for b in kit["reel"]]
    cycle = [D, P, L, D, P]
    frames = []
    k = 0
    for i, b in enumerate(beats):
        fpath = base / f"beat{i + 1:02d}.jpg"
        show = b.get("show", "type")
        role = b.get("role", "")
        # Real visual scene: photo, product, video or hero beats carry photographic imagery
        if show in ("photo", "video", "product") or role in ("twist_hero", "tagline", "hook"):
            _photo_bg(photo, fpath, D, i)
            b["_bg"] = D
            b["show"] = "photo"
        else:
            b["_bg"] = cycle[k % len(cycle)]
            _type_bg(b["_bg"], fpath, i)
            k += 1
        frames.append(fpath)
    end = base / "endcard.jpg"
    _type_bg(P, end, 2)
    frames.append(end)
    durations = [max(1.4, (vo_lengths[i] if i < len(vo_lengths) else 0) + 0.35) for i in range(len(beats))]
    durations.append(max(2.6, (vo_lengths[-1] if len(vo_lengths) > len(beats) else 0) + 0.8))
    ass = base / "reel.ass"
    cues = reel_ass(ass, beats, durations, kit, brief, cols)
    render.write_srt(base / "reel.srt", cues)
    out = base / "reel.mp4"
    await render.animatic(base, frames, vo_paths, durations, ass, out)
    poster = base / "reel_poster.jpg"
    await render.poster(base, out, poster, sum(durations[:2]) + 0.4)
    return {"path": out, "poster": poster, "duration": round(sum(durations), 1)}
