"""Translate art direction into bounded, editable post compositions."""
import hashlib
import re

PROMPT = """Plan each post as a separate piece of art, not a replacement headline on the same design.
Let the buyer, the product's physical properties and this headline determine a specific moment or visual metaphor.
Honor the client's requested medium, subject, camera, palette, placement and exclusions over category conventions.
If they want a scene, keep its surroundings. Never default to a glossy 3D object. If they ask for type only, use type.
For each post type provide a board with these keys:
- scene: a concrete image-generation prompt for this post only. Describe subject, setting, action, materials,
  framing, light and medium. No copy, labels, watermarks or invented product features. Keep the focal point
  away from the headline. Use different viewpoints, details and situations across the campaign.
- mode: bleed (art to every edge, headline over negative space), inset (framed art), split (edge-to-edge
  art beside a field of type), or type (no art).
- copy: top, bottom, left or right. share: fraction of canvas reserved for copy, 0.32 to 0.62.
- align: left, center or right. scale: headline size as fraction of width, 0.07 to 0.24.
- inset: outer image margin as fraction of width, 0.02 to 0.14. ground: paper/main/ink/second/accent.
- Optional frame: [x,y,width,height] as fractions of the canvas for an asymmetric inset illustration.
  Keep it completely outside the copy region. Use it to break symmetry and vary artwork proportions.
Make compositions genuinely distinct unless the client explicitly wants uniformity. Vary crop, visual weight,
reading order and negative space. Never invent a discount, feature or testimonial."""
COLORS = {
    "white": "#FFFFFF", "black": "#090909", "cream": "#FFF5DE", "ivory": "#FFFFF0",
    "navy": "#102340", "blue": "#2854BF", "sky blue": "#9ACAE7", "cobalt": "#1645B8",
    "red": "#C72232", "maroon": "#691E30", "burgundy": "#651B33", "terracotta": "#AD5440",
    "green": "#246340", "forest green": "#153D30", "sage": "#A7B69D", "sage green": "#A7B69D",
    "olive": "#707345", "mint": "#ADE1CE", "pink": "#E99DB6", "blush": "#EAC1BC",
    "lavender": "#C4B6E8", "purple": "#7645A2", "orange": "#DC6426", "yellow": "#F3D44A",
    "gold": "#BF9D56", "brown": "#5B3929", "beige": "#DCCDB6", "teal": "#146B70",
    "charcoal": "#262728", "silver": "#BEC3CA", "grey": "#94969B", "gray": "#94969B",
}
COLOR = re.compile(r"#[0-9a-f]{6}\b|\b(?:" + "|".join(sorted(COLORS, key=len, reverse=True)) + r")\b")


def _number(value, default, low, high):
    try:
        return max(low, min(high, float(value)))
    except (ValueError, TypeError, OverflowError):
        return default


def _choice(value, choices, default):
    return value if value in choices else default


def _frame(value, side, fraction):
    if not isinstance(value, list) or len(value) != 4:
        return None
    x, y, w, h = [_number(n, -1, 0, 1) for n in value]
    if min(x,y) < 0 or min(w,h) < .22 or x+w > 1 or y+h > 1:
        return None
    clear = {"top": y, "bottom": 1-y-h, "left": x, "right": 1-x-w}
    return [x, y, w, h] if clear[side] >= fraction - .001 else None


def apply(world, brief, posts, raw, variant=0):
    """Keep the AI's geometry where supplied. Explicit instructions override inferred brand defaults."""
    look = str(brief.get("look") or "").strip()
    text = look.lower()
    raw = raw if isinstance(raw, dict) else {}
    dl = world["dl"]
    pal = world["pal"]
    words = re.sub(r"\b(?:no|avoid|without|not)\s+(?:bright\s+)?(?:neon|orange|blue|red|green|pink|yellow|purple|black|white)\b", "", text)
    colors = [COLORS.get(c, c.upper()) for c in COLOR.findall(words)]
    mono = re.search(r"\b(monochrome|gr[ae]yscale|black (?:and|&) white|b&w)\b", words)
    if re.search(r"\b(no|without|avoid) (neon|vibrant|bright)\b", text):
        dl.update(bg="flat", em="color")
    if mono:
        pal.update(paper="#F6F6F6", ink="#101010", main="#333333", accent="#999999", second="#DADADA")
        dl["treat"] = "mono"
    elif colors:
        pal["main"] = colors[0]
        pal["accent"] = colors[-1]
        if len(colors) > 2:
            pal["second"] = colors[1]
    background = re.search(r"([a-z]+(?: [a-z]+)?|#[0-9a-f]{6}) (?:background|backdrop|ground)\b", words)
    bg = None
    if background:
        names = COLOR.findall(background[1])
        if names:
            pal["second"] = COLORS.get(names[-1], names[-1].upper())
            bg = "second"
    if not bg and re.search(r"\b(dark|night|low.key)\b", words):
        bg = "ink"
    if not bg and re.search(r"\b(light background|white space|whitespace|high.key)\b", words):
        bg = "paper"
    if re.search(r"\b(minimal\w*|clean|no (?:graphics|decoration))\b", text):
        dl.update(graphic="none", bg="flat", corners=False)
    if "no gradient" in text or background:
        dl["bg"] = "flat"
    if re.search(r"\b(?:no|without) (?:a )?(?:logo|branding|brand name)\b", text):
        dl["hideLogo"] = True
    if re.search(r"\b(no|without) (?:a )?(?:cta|call to action|button)\b", text):
        dl["hideAction"] = True
    if re.search(r"\b(?:headline|title)[ -]only\b", text):
        dl.update(hideAction=True, headlineOnly=True)
    if "no texture" in text:
        dl["texture"] = "none"
    type_only = brief.get("photo_mode") == "type" or re.search(
        r"\b(?:text|type|typography)[ -]only\b|\b(?:no|without) (?:any )?(?:images?|photos?|pictures?|imagery)\b", text)
    if re.search(r"illustration|watercolou?r|sketch|painting|line art|collage", text) and brief.get("photo_mode") != "type":
        type_only = False
    image_only = not type_only and re.search(r"\b(?:image|photo|artwork)[ -]only\b|\b(?:no|without) (?:any )?(?:text|words|lettering|typography)\b", text)
    placement = re.search(r"(?:text|copy|headline|title|words?|type)\s+(?:on |at |to )?(?:the )?(top|bottom|left|right)\b", text)
    alignment = re.search(r"\b(left|right|cent(?:er|re))[ -]aligned\b", text)
    seed = hashlib.sha256(f"{brief['brand']}|{brief.get('product')}|{look}".encode()).digest()
    if re.search(r"\b(bold|oversized|giant|huge)\b", words):
        dl["scale"] = "huge"
    elif re.search(r"\b(minimal|delicate|refined)\b", words):
        dl["scale"] = "refined"
    if re.search(r"\b(?:no|without) (?:any )?(?:shapes|graphics|patterns|decoration)\b", words):
        dl["graphic"] = "none"
    boards = {}
    for i, post in enumerate(posts):
        kind = post.get("type") or "product"
        spec = raw.get(kind)
        spec = spec if isinstance(spec, dict) else {}
        j = (i + variant) % 4
        mode = _choice(spec.get("mode"), ("bleed", "inset", "split", "type"),
                       ("bleed", "inset", "split", "bleed")[(seed[0] + j) % 4])
        side = _choice(spec.get("copy"), ("top", "bottom", "left", "right"),
                       ("bottom", "left", "top", "right")[(seed[1] + j) % 4])
        if variant:
            if mode != "type":
                mode = ("split", "inset", "bleed")[(i + variant) % 3]
            side = ("left", "top", "right", "bottom")[(i + variant) % 4]
        if re.search(r"full[ -](bleed|frame|screen)|edge.to.edge", text):
            mode = "bleed"
        elif "split" in text:
            mode = "split"
        elif "framed" in text:
            mode = "inset"
        if type_only:
            mode = "type"
        elif image_only:
            mode = "bleed"
        if placement:
            side = placement[1]
        align = _choice(spec.get("align"), ("left", "center", "right"), dl["align"])
        if re.search(r"\bcent(?:er|re)(?:d)?\b", text):
            align = "center"
        if alignment:
            align = "center" if alignment[1].startswith("cent") else alignment[1]
        scene = spec.get("scene")
        if not isinstance(scene, str) or not scene.strip():
            scene = f"{brief.get('product', '')}. {post.get('headline', '')}. " + (
                "A close detail of the material", "A candid moment in use",
                "Overhead view in context", "A wide environmental portrait")[i % 4]
        scale = _number(spec.get("scale"), {"huge": .21, "refined": .095}.get(dl["scale"], .14), .07, .24)
        share = _number(spec.get("share"), .37 + seed[2+j] % 18 / 100, .42 if side in ("left", "right") else .35, .62)
        frame = _frame(spec.get("frame"), side, share) if mode == "inset" and not variant else None
        if variant:
            scale = max(.07, min(.24, scale * (1.3 if variant == 1 else .78)))
            share = .51 if variant == 1 else .42
        boards[kind] = dict(mode=mode, copy=side, align=align, scene=scene.strip()[:340],
                            share=share, frame=frame, imageOnly=bool(image_only),
                            inset=_number(spec.get("inset"), .04 + seed[6+j] % 7 / 100, .02, .14),
                            scale=scale, ground=bg or _choice(spec.get("ground"), tuple(pal), dl["grounds"][i % len(dl["grounds"])]))
    world["boards"] = boards
    world["art_note"] = look
    world["subject"] = str(brief.get("product", ""))[:140]
    world["exclude"] = str(brief.get("never", ""))[:140]
    return world


def scene_prompt(world, board):
    side = board["copy"]
    space = f"Keep the {side} {round(board['share'] * 100)}% uncluttered for later typesetting." if board["mode"] == "bleed" and not board.get("imageOnly") else ""
    exclusion = f"Avoid {world['exclude']}." if world.get("exclude") else ""
    return (f"Art direction: {world['art_note']}. {space} No lettering, logos or watermark. "
            f"{exclusion} Product: {world.get('subject', '')}. "
            f"Scene: {board['scene']}. {world.get('photo_style', '')}")[:1100]
