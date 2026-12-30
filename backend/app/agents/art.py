"""The art director. Every campaign gets a visual world invented for its idea - surface, colours, lettering, drawn objects,
photo treatment, movement - and every post takes the form of a real thing from that world (a price board, a rejection
letter, an old ticket...). frontend/js/worlds.js draws it; nothing here is a layout.

  direct()  three directions for the idea, each checked by code (readable colours, real objects, different from each other and
            from recent campaigns). The same brand keeps its colours and lettering, so it stays recognisable.
  props()   the small words that make a format feel real (the rows on the board, the options on the question paper),
            written for the approved headlines and held to the same facts rule as everything else."""
import colorsys
import json
from copy import deepcopy
import random
import re

from .. import config, store
from ..lang import language
from . import composition, llm

MOTIFS = json.loads((config.ROOT / "backend" / "assets" / "motifs.json").read_text(encoding="utf-8"))

TYPE = {  # lettering -> what it feels like
    "poster": "tall bold poster", "signpaint": "curvy Indian sign-painter script", "slab": "heavy slab, print shop", "typewriter": "typewriter, office, letters",
    "news": "fat newspaper headline", "deco": "art-deco cinema", "mono": "coder, tech, terminal", "thermal": "shop bill printer", "rounded": "soft, friendly, kids, app",
    "bungee": "street signage, chunky", "block": "loud block caps-and-lower", "wide": "wide modern tech", "tall": "condensed sport", "soft": "warm soft serif, food, home",
    "didone": "elegant serif, beauty", "rozha": "high-contrast Indian display", "marker": "marker pen, protest, diy", "stencil": "stencil, cargo, military surplus",
    "geo": "retro 70s geometric", "pixel": "8-bit game", "luxe": "thin luxury serif", "gloss": "glossy magazine serif", "chunky": "bubbly cartoon", "western": "old circus / carnival poster",
    "swiss": "Swiss grotesk, confident", "quirk": "quirky art-school", "bebas": "clean tall caps, fitness", "plex": "engineering mono", "yeseva": "romantic, weddings, sweets", "staat": "sport poster"}
SURFACE = {"paper": "plain uncoated paper", "riso": "grainy two-colour risograph print", "kraft": "brown kraft packaging", "enamel": "glossy painted metal sign", "news": "newsprint",
           "lined": "school notebook", "grid": "graph paper", "fabric": "woven cloth", "tile": "ceramic tiles, kitchen, clinic, bathroom", "concrete": "concrete, street", "chalk": "blackboard",
           "cork": "pinboard", "clean": "flat and clean, screens"}
PATTERN = ("scatter", "grid", "stripe", "check", "sun", "dots", "wave", "jali", "none")
TREAT = ("duotone", "halftone", "warm", "full")
MASK = ("arch", "circle", "torn", "stamp", "soft", "blob", "rect")
MOTION = {"paper": ["tear", "page"], "print": ["stamp", "shift"], "shop": ["blinds", "iris"], "screen": ["shift", "blinds"], "bold": ["iris", "stamp"], "soft": ["page", "iris"]}
FORMS = {  # format -> when it is right; the ones marked * need short rows of copy
    "poster": "one huge drawn object + one line", "photo": "the campaign photo leads", "packshot": "the product as hero on a set", "board": "*price board / menu board with rows",
    "ticket": "*boarding pass, train or cinema ticket with fields", "receipt": "*shop bill whose TOTAL is the headline", "news": "newspaper front page", "note": "page torn from a notebook, handwritten",
    "matchbox": "vintage Indian matchbox / product label", "stamp": "postage stamp", "letter": "formal typed letter with a rubber stamp", "exam": "*exam question with 4 options, the last is the right one",
    "phone": "*phone lock screen, notifications piling up", "window": "computer dialog box", "calendar": "tear-off calendar page (best when there is a real number, time or day)", "tag": "price / swing tag",
    "magazine": "magazine cover with the photo", "blueprint": "*technical drawing with 4 callouts", "route": "*road with numbered steps", "card": "*recipe / instruction card with steps",
    "stickies": "*wall of sticky notes", "collage": "cut-paper collage with the photo", "sign": "painted shop sign under an awning", "chalk": "*blackboard",
    "cricket": "*cricket ground scoreboard", "truck": "painted back of an Indian truck", "cassette": "audio cassette with a handwritten label", "film": "hand-painted cinema poster", "led": "bus with an LED destination board",
    "report": "*school report card with remarks", "invite": "wedding-style invitation card", "chat": "*chat thread, the headline is the reply that lands", "comic": "*3-panel comic", "ballot": "*ballot paper, the last option gets the stamp",
    "search": "*search bar with the buyer's honest searches", "tv": "old television, breaking news", "forecast": "*weather forecast of the buyer's day"}
HOUSE = {"hero": "the product big on the brand colour, headline above", "split": "photo on one side, the message on the other, in the brand's grid",
         "statement": "just the words, set big in the brand's typeface", "frame": "the photo framed in the brand colour, headline on a bar", "bold": "the brand colour as a block, one huge word"}
HOUSE_FOR = {"product": ["hero", "frame", "split"], "meme": ["statement", "bold", "split"], "tips": ["split", "statement", "frame"], "story": ["frame", "split", "statement"],
             "offer": ["bold", "hero", "statement"], "bts": ["frame", "split", "hero"], "festive": ["bold", "frame", "statement"]}
NEEDS = {k for k, v in FORMS.items() if v.startswith("*")}
FITS = {"product": ["packshot", "matchbox", "truck", "tag", "board", "film", "magazine", "poster", "stamp", "sign", "led", "cricket", "blueprint", "news"], "meme": ["phone", "letter", "window", "receipt", "exam", "chat", "search", "report", "ballot", "cricket", "comic", "forecast", "tv", "cassette", "led", "note", "stickies", "calendar", "poster", "news"],
        "tips": ["card", "route", "chalk", "exam", "search", "report", "blueprint", "stickies", "comic", "cassette", "note"], "story": ["letter", "film", "stamp", "collage", "cassette", "photo", "magazine", "chat", "ticket", "note"],
        "offer": ["tag", "invite", "ticket", "truck", "receipt", "board", "led", "sign", "calendar"], "bts": ["collage", "photo", "tv", "blueprint", "cassette", "card", "stamp"], "festive": ["invite", "truck", "matchbox", "film", "stamp", "sign", "poster", "calendar", "collage"]}
PLAIN_FORMS = ["film", "tv", "cassette", "led", "truck", "note", "window", "sign", "news", "invite", "tag", "stamp", "matchbox", "poster"]  # these only need the post's own words
PHOTO_FORMS = {"photo", "packshot", "magazine", "collage"}
SETS = {"cover": ["poster", "film", "truck", "photo", "magazine", "sign", "news", "matchbox"], "point": ["note", "tv", "poster", "window", "led", "sign", "cassette", "stamp", "tag"], "stat": ["calendar", "tag", "stamp"], "quote": ["letter", "note", "chalk"],
        "product": ["packshot", "stamp", "matchbox", "tag"], "cta": ["sign", "poster", "matchbox", "tag"]}


# ------------------------------------------------------------------ colour and objects
def _rgb(h: str) -> tuple:
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


def _lum(h: str) -> float:
    f = lambda v: v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
    r, g, b = (f(v / 255) for v in _rgb(h))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def _con(a: str, b: str) -> float:
    x, y = _lum(a), _lum(b)
    return (max(x, y) + 0.05) / (min(x, y) + 0.05)


def _mix(a: str, b: str, t: float) -> str:
    return "#{:02X}{:02X}{:02X}".format(*(round(x + (y - x) * t) for x, y in zip(_rgb(a), _rgb(b))))


def _dist(a: str, b: str) -> float:
    return sum((x - y) ** 2 for x, y in zip(_rgb(a), _rgb(b))) ** 0.5


def _hex(v, default: str) -> str:
    v = str(v or "").strip()
    return v.upper() if re.fullmatch(r"#[0-9a-fA-F]{6}", v) else default


def _ink_like(h: str, floor: float = 0.0, top: float = 0.76) -> str:
    """Screen colours brought to what ink and paint look like: no pure red, no traffic-light green; greys get a little life."""
    r, g, b = (v / 255 for v in _rgb(h))
    hue, l, sat = colorsys.rgb_to_hls(r, g, b)
    if l > 0.96 or l < 0.06:
        return h
    sat = max(min(sat, top if not 0.1 < hue < 0.17 else 0.9), floor)  # yellows can stay bright
    if 0.22 < hue < 0.5:
        sat, l = min(sat, 0.6), min(l, 0.42)  # greens go bottle, not neon
    if hue > 0.72 and hue < 0.9:
        sat = min(sat, 0.5)  # no neon violet
    if sat > 0.6 and 0.45 < l < 0.6 and not 0.05 < hue < 0.17:
        l = 0.46
    return "#{:02X}{:02X}{:02X}".format(*(round(v * 255) for v in colorsys.hls_to_rgb(hue, l, sat)))


def colours(p: dict, client: str = "") -> dict:
    """A palette that always reads: light paper, dark ink, three colours that can be told apart."""
    p = p if isinstance(p, dict) else {}
    paper, ink = _hex(p.get("paper"), "#F4EBDC"), _hex(p.get("ink"), "#1C1714")
    main, acc, sec = _hex(client or p.get("main"), "#B3261E"), _hex(p.get("accent"), "#F2B632"), _hex(p.get("second"), "#1E6B5C")
    if _lum(paper) < _lum(ink):
        paper, ink = ink, paper
    if not client:
        main = _ink_like(main, 0.3 if _lum(main) > 0.05 else 0)
    acc, sec = _ink_like(acc, 0.25), _ink_like(sec, 0.14)
    if _lum(acc) < 0.02 or _lum(acc) > 0.93:  # black or white is not an accent
        acc = "#F2B632" if _dist("#F2B632", main) > 130 else "#E4572E" if _dist("#E4572E", main) > 130 else "#1E6B5C"
    if min(_rgb(paper)) > 247:
        paper = _mix(paper, main, 0.05)
    if max(_rgb(ink)) < 40:
        ink = _mix(ink, main, 0.1)
    while _lum(paper) < 0.72:
        paper = _mix(paper, "#FFFDF8", 0.35)
    while _con(paper, ink) < 9:
        ink = _mix(ink, "#0E0B09", 0.4)
    for _ in range(8):  # the main colour must show on paper
        if _con(main, paper) >= 2.2:
            break
        main = main if client and _con(main, paper) >= 1.6 else _mix(main, ink, 0.18)
    if _dist(acc, main) < 110:
        acc = next((c for c in (sec, "#F2B632", "#1E6B5C", "#E4572E", "#2F5D8C", "#F7F3EA") if _dist(c, main) >= 130 and _con(c, main) > 1.6), "#F2B632")
    if _dist(sec, main) < 80 or _dist(sec, acc) < 80 or _dist(sec, paper) < 50:
        sec = next((c for c in (_mix(main, paper, 0.55), _mix(acc, paper, 0.5), _mix(main, ink, 0.45), "#CFE0D5", "#E8D5B5") if min(_dist(c, main), _dist(c, acc), _dist(c, paper)) >= 60), _mix(main, ink, 0.5))
    return {"paper": paper, "ink": ink, "main": main, "accent": acc, "second": sec}


# what things are called here, when the brief uses another word
ALIAS = {"chai": ["coffee", "tea-bag"], "tea": ["tea-bag", "coffee"], "kettle": ["coffee", "cooking-pot"], "cup": ["coffee"], "mug": ["coffee"], "masala": ["pepper", "leaf"], "spice": ["pepper"], "pickle": ["jar", "pepper"], "achaar": ["jar", "pepper"],
         "heritage": ["castle-turret", "compass"], "fort": ["castle-turret"], "monument": ["castle-turret"], "palace": ["castle-turret", "crown"], "tourist": ["map-trifold", "camera", "compass"], "guide": ["compass", "signpost"], "travel": ["suitcase-rolling", "map-trifold"],
         "job": ["briefcase", "handshake"], "jobs": ["briefcase", "handshake"], "resume": ["clipboard", "identification-badge"], "office": ["office-chair", "briefcase"], "boss": ["briefcase"], "interview": ["handshake", "identification-badge"], "swipe": ["hand-pointing", "device-mobile"],
         "dentist": ["tooth"], "dental": ["tooth"], "teeth": ["tooth"], "clinic": ["tooth", "stethoscope"], "doctor": ["stethoscope"], "hospital": ["hospital"], "medicine": ["pill"], "mattress": ["bed", "moon-stars"], "sleep": ["bed", "moon-stars"], "pillow": ["bed"],
         "shirt": ["t-shirt", "coat-hanger"], "cloth": ["t-shirt", "needle"], "clothes": ["t-shirt", "coat-hanger"], "cotton": ["yarn", "t-shirt"], "shoes": ["sneaker"], "watch": ["watch"], "fitness": ["barbell", "person-simple-run"], "gym": ["barbell"], "money": ["coins", "piggy-bank"],
         "saving": ["piggy-bank", "coins"], "bank": ["bank", "coins"], "upi": ["device-mobile", "coins"], "salary": ["wallet", "coins"], "grocery": ["basket", "shopping-bag"], "delivery": ["moped", "package"], "noodles": ["bowl-steam"], "food": ["fork-knife", "bowl-food"],
         "app": ["device-mobile"], "phone": ["device-mobile"], "ai": ["robot", "sparkle"], "floor": ["ruler", "house-line", "blueprint"], "house": ["house-line"], "design": ["ruler", "pencil"], "cafe": ["coffee", "storefront"], "soap": ["hand-soap", "drop"], "water": ["drop", "waves"],
         "elder": ["hand-heart", "armchair"], "companion": ["chat-circle-dots", "hand-heart"], "pen": ["pen-nib"], "scooter": ["moped"], "electric": ["lightning", "plug"], "earbuds": ["headphones"], "music": ["music-notes", "headphones"], "sweets": ["cookie", "cake"], "school": ["graduation-cap", "backpack"],
         "sachet": ["tea-bag", "package"], "plan": ["blueprint", "ruler"], "queue": ["person-simple-run", "hourglass"], "time": ["clock", "hourglass"], "waiting": ["hourglass", "clock"], "street": ["storefront", "signpost"], "stall": ["storefront"], "shop": ["storefront"]}


def objects(asked: list, backup: str, n: int = 5) -> list[dict]:
    """Drawn objects for the world: what the art director picked from the list, then what the brief is about."""
    out: list[str] = []

    def add(name):
        if name in MOTIFS and name not in out:
            out.append(name)
    for w in asked:
        w = str(w).lower().strip().replace(" ", "-")
        if w in MOTIFS:
            add(w)
        else:
            for t in re.findall(r"[a-z]+", w):
                for x in ([t] if t in MOTIFS else ALIAS.get(t) or ALIAS.get(t.rstrip("s")) or [])[:1]:
                    add(x)
    for t in re.findall(r"[a-z]{2,}", backup.lower()):
        for x in [t, t.rstrip("s")] + ALIAS.get(t, []):
            add(x)
    for x in ("star", "sparkle", "lightning", "smiley", "heart"):
        if len(out) < n:
            add(x)
    return [{"n": x, "f": MOTIFS[x]["f"], "b": MOTIFS[x]["b"]} for x in out[:n]]


# ------------------------------------------------------------------ direction
SYSTEM = """You are the art director at India's best creative agency. You never decorate: you find the world the idea lives in and make everything from
it, the way a great campaign looks like it could only belong to that brand. You think in real things: what would this message be written ON
in the buyer's life? A chai brand: an enamel price board, a matchbox label. A job app: a rejection letter, an offer ticket. A dentist: an
appointment card, a tiled wall. You choose concrete, specific, surprising but obvious-in-hindsight things, and avoid the category's clichés.
Strict JSON only."""


def _recent(brand: str) -> tuple[list[dict], dict | None]:
    """The main direction of the last campaigns for other brands (to stay away from) and this brand's own (to stay recognisable)."""
    others, own = [], None
    for r in store.list_runs(30):
        run = store.get_run(r["id"]) or {}
        w = ((run.get("kit") or {}).get("worlds") or [None])[0]
        if not w:
            continue
        if str((run.get("brief") or {}).get("brand", "")).strip().lower() == brand.strip().lower():
            own = own or w
        elif len(others) < 8:
            others.append(w)
    return others, own


def _like(a: dict, b: dict) -> float:
    fa, fb = set((a.get("forms") or {}).values()), set((b.get("forms") or {}).values())
    return 2.0 * (a["type"] == b["type"]) + 1.5 * (a["surface"] == b["surface"]) + 1.2 * (_dist(a["pal"]["main"], b["pal"]["main"]) < 70) + 0.8 * (a["pattern"] == b["pattern"]) + 2.5 * len(fa & fb) / max(1, len(fa | fb))


def _one(v) -> str:
    """Models sometimes answer with a list or an object where one word was asked for."""
    while isinstance(v, (list, dict)) and v:
        v = v[0] if isinstance(v, list) else next(iter(v.values()))
    return v if isinstance(v, str) else ""


def _lead(asked, brief: dict) -> list:
    """The thing people link to this product comes first, whatever world it stands in."""
    words = " ".join(reversed(re.findall(r"[a-z]+", brief.get("product", "").lower())))  # "masala chai sachets": the thing comes last
    own = [m["n"] for m in objects([], words, 6) if m["n"] not in ("star", "sparkle", "lightning", "smiley", "heart")]
    asked = [_one(x) for x in asked] if isinstance(asked, list) else []
    first = ([x for x in own if x in asked] + [x for x in own[:2] if x != "package"])[:1]
    return first + [x for x in asked if x not in first]


def _world(d: dict, brief: dict, types: list[str], i: int, taken: set, client: str, house: dict | None) -> dict:
    d = {k: (v if k in ("objects", "also", "colours", "forms") else _one(v)) for k, v in d.items()}
    pick = lambda v, ok, default: v if v in ok else default
    ty = pick(d.get("lettering"), TYPE, random.choice(["swiss", "soft", "rozha", "poster", "gloss", "slab"]))
    if ty in taken:
        ty = next(t for t in random.sample(list(TYPE), len(TYPE)) if t not in taken)
    pal = colours(d.get("colours"), client)
    if house:  # a brand's campaigns stay recognisable
        pal, ty = house["pal"], house["type"]
    forms, used = {}, set()
    d["objects"] = _lead(d.get("objects"), brief)
    raw = {k: _one(v) for k, v in d["forms"].items()} if isinstance(d.get("forms"), dict) else {}
    for t in types:
        opts = [raw.get(t)] + FITS.get(t, [])
        f = next((x for x in opts if x in FORMS and x not in used and (x in FITS.get(t, FORMS) or x == raw.get(t))), None) or next(x for x in FITS.get(t, list(FORMS)) if x not in used)
        forms[t] = f
        used.add(f)
    also = [x for x in map(_one, d.get("also") if isinstance(d.get("also"), list) else []) if x in FORMS]
    liked = also + list(forms.values())
    sets = {k: ([x for x in liked if x in v] + [x for x in v if x not in liked])[:3] for k, v in SETS.items()}
    mot = d.get("movement") if d.get("movement") in MOTION else "bold"
    surface = pick(d.get("surface"), SURFACE, "paper")
    return {"name": str(d.get("name") or brief["brand"])[:40], "why": str(d.get("why") or "")[:160], "type": ty, "surface": surface, "pal": pal,
            "motifs": objects([_one(x) for x in (d.get("objects") if isinstance(d.get("objects"), list) else [])][:8], f"{brief.get('product', '')} {brief.get('truth', '')}"), "pattern": pick(d.get("pattern"), PATTERN, "none"),
            "treat": pick(d.get("photo"), TREAT, "duotone"), "mask": pick(d.get("photo_shape"), MASK, "rect"), "shape": {"round": "round", "square": "square", "torn": "torn"}.get(d.get("buttons"), "soft"),
            "em": pick(d.get("emphasis"), ("color", "marker", "italic"), "color"), "ring": surface in ("paper", "lined", "kraft") and i == 0, "forms": forms, "sets": sets, "motion": MOTION[mot],
            "object": "board" if surface in ("enamel", "chalk", "tile") else "sheet", "seed": random.randrange(9999), "photo_style": str(d.get("photo_direction") or "")[:220]}


# ---------------------------------------------------------------------------------------------------------------- THE DESIGNER
# Every campaign is designed from the client's own words about the look: a design language per direction (typefaces, colours,
# ground, graphic system, photo treatment, details) and a layout per post, drawn by the dz_ compositions in worlds.js.
FACES = {  # face -> (weight, italic?, caps?, what it feels like)
    "Instrument Serif": (400, True, False, "editorial, fashion, calm confidence, modern luxury"),
    "Playfair Display": (700, True, False, "classic luxury, high-contrast serif, hospitality"),
    "Bodoni Moda": (700, True, False, "couture, perfume, jewellery, magazine cover"),
    "Libre Caslon Display": (400, False, False, "literary, heritage, quiet refinement"),
    "Young Serif": (400, False, False, "warm crafted serif, food, cafe, handmade"),
    "Fraunces": (800, False, False, "soft quirky serif, organic, friendly-premium"),
    "DM Serif Display": (400, False, False, "confident editorial serif"),
    "Gloock": (400, False, False, "bold editorial serif with bite"),
    "Italiana": (400, False, True, "thin elegant caps, beauty, wellness, spa"),
    "Cormorant Garamond": (600, False, False, "old-world luxury"),
    "Inter Tight": (800, False, False, "modern tech product, precise, clean"),
    "Space Grotesk": (700, False, False, "startup tech with character, developer tools"),
    "Sora": (800, False, False, "futuristic, fintech, AI"),
    "Manrope": (800, False, False, "friendly modern app, approachable"),
    "Bricolage Grotesque": (800, False, False, "characterful modern, creative, playful but premium"),
    "Archivo": (900, False, False, "strong, sport, performance"),
    "Darker Grotesque": (900, False, False, "streetwear, fashion, condensed attitude"),
    "Syne": (800, False, False, "art, culture, avant-garde"),
    "Unbounded": (800, False, False, "wide and loud, youth, gaming, music"),
    "Anton": (400, False, True, "loud condensed poster caps"),
    "Bebas Neue": (400, False, True, "sport, energy, condensed caps"),
    "Archivo Black": (400, False, False, "heavy Swiss, no-nonsense"),
    "JetBrains Mono": (700, False, False, "code, developers, terminal"),
    "Tenor Sans": (400, False, True, "calm minimal caps, wellness, skincare"),
    "Shrikhand": (400, False, False, "retro fun, desserts, bold joy"),
    "Fredoka": (700, False, False, "cute, rounded, kids, pets"),
}
BODIES = {"Inter Tight": "neutral modern", "Manrope": "friendly modern", "DM Sans": "clean neutral", "Space Grotesk": "techy",
          "Work Sans": "plain", "Newsreader": "bookish serif", "JetBrains Mono": "code", "Josefin Sans": "elegant geometric", "Outfit": "round geometric"}
LAYOUTS = {
    "dz_poster": "a big statement set beautifully, the words carry it",
    "dz_swiss": "Swiss grid: hairlines, a big index number, headline top, a text column",
    "dz_giant": "one giant word fills the page, the headline small under it",
    "dz_editorial": "a magazine page: the brand as masthead, photo and column (or a centred headline with a drop cap)",
    "dz_card": "a floating card on a rich ground (glass on dark grounds)",
    "dz_product": "the product (or the brand mark) big on a shape, headline above",
    "dz_photo": "full-bleed photo with the headline over it",
    "dz_chat": "a chat: the friend's message and the brand's reply as bubbles",
    "dz_quote": "a huge quote mark, the headline set as a quote",
    "dz_tip": "a big numeral, the tip as the headline",
    "dz_stack": "the key word repeated as an outline pattern, the headline on a colour band",
    "dz_split": "an angled colour split: picture or brand mark on one side, words on the other",
    "dz_bento": "a bento grid of rounded tiles: headline tile, product tile, a graphic tile and the selling line",
    "dz_type": "pure typography: the headline set huge as the picture, framed by rules and small print",
}
ACCENTS = ("Instrument Serif", "Playfair Display", "Bodoni Moda", "Fraunces", "DM Serif Display", "Young Serif", "JetBrains Mono", "Shrikhand")
MARKS = ("color", "italic", "marker", "underline", "circle", "outline", "swash")
LAYOUT_FOR = {"product": ["dz_product", "dz_bento", "dz_split", "dz_editorial", "dz_card", "dz_photo"], "meme": ["dz_chat", "dz_type", "dz_quote", "dz_stack", "dz_giant", "dz_poster"],
              "tips": ["dz_tip", "dz_swiss", "dz_bento", "dz_card", "dz_editorial"], "story": ["dz_quote", "dz_editorial", "dz_type", "dz_card", "dz_split"],
              "offer": ["dz_giant", "dz_poster", "dz_bento", "dz_stack", "dz_card"], "bts": ["dz_editorial", "dz_split", "dz_photo", "dz_quote"],
              "festive": ["dz_poster", "dz_card", "dz_stack", "dz_giant", "dz_type"], "trend": ["dz_chat", "dz_giant", "dz_type", "dz_poster", "dz_stack"]}
GRAPHICS = ("none", "rules", "grid", "circle", "arcs", "blob", "stripes", "sparkle", "frame", "orbit", "numeral", "sticker", "wave", "checker", "dots", "bars")
DESIGNER = """You are one of the best graphic designers alive - a Pentagram-level partner who has built campaign systems for Apple, Aesop,
Nike, Spotify and the best young brands. You never use templates: every brand gets a visual language that could only be theirs,
and the client's own description of how their posts should look is your brief - you follow it exactly and make it brilliant.
You think in systems: typefaces, a colour story, a ground, one graphic device, a photo treatment, details.
Your principles: one focal point per post and a clear hierarchy (headline, then the selling line, then the brand); a colour story
of about 60% ground, 30% support, 10% accent; strong contrast for every word; a type pairing with tension (a sans with a serif accent,
or one family in two weights); one signature move repeated across the campaign so it is recognisable in a feed; restraint for calm
and premium briefs, energy and collision for loud ones; and the brand's category in the colours (coffee is not navy, skincare is
not neon, a bank is not candy pink) unless the client asks otherwise. Strict JSON only."""


def _face(name, fallback: str) -> str:
    n = _one(name)
    return next((f for f in FACES if f.lower() == str(n).lower()), fallback)


def _dl_world(d: dict, brief: dict, types: list[str], i: int, client: str, sysm: dict | None, ident: dict) -> dict:
    pick = lambda v, ok, default: _one(v) if _one(v) in ok else default
    head = _face(d.get("headline_font"), ["Inter Tight", "Instrument Serif", "Bricolage Grotesque"][i])
    hw, has_i, caps, _ = FACES[head]
    body = next((b for b in BODIES if b.lower() == str(_one(d.get("body_font"))).lower()), "Inter Tight" if not has_i else "DM Sans")
    pal = colours(d.get("colours") if isinstance(d.get("colours"), dict) else None, client)
    if sysm and i == 0:  # the first direction keeps the brand's own colours
        pal = {**pal, "main": sysm["pal"]["main"], "accent": sysm["pal"]["accent"]}
    if sysm and ident.get("type") and ident.get("website_read") and i == 0:  # and its own typeface, when we read one from their site
        f = sysm["fonts"]
        fonts = {"head": f["head"], "hw": f.get("hw", 700), "body": f.get("body", body), "caps": bool(f.get("caps"))}
    else:
        serif = has_i or head in ("Libre Caslon Display", "Young Serif", "Fraunces", "DM Serif Display", "Gloock", "Cormorant Garamond")
        fonts = {"head": head, "hw": hw, "body": body, "caps": caps, "lh": 0.96 if caps else 1.02 if serif else 1.0,
                 "track": 0.06 if head in ("Italiana", "Tenor Sans") else 0.0 if caps else -0.012 if serif else -0.03}
    acc = next((a for a in ACCENTS if a.lower() == str(_one(d.get("accent_font"))).lower() and a != head), None)
    accent = {"family": acc, "weight": FACES[acc][0], "italic": FACES[acc][1]} if acc else None
    em = pick(d.get("emphasis"), MARKS, "italic" if has_i else "color")
    if em == "italic" and not (has_i or (accent and accent["italic"])):
        em = "color"
    grounds = [g for g in (d.get("grounds") if isinstance(d.get("grounds"), list) else []) if g in ("paper", "main", "ink", "second", "accent")][:3] or ["paper", "main"]
    raw = {k: _one(v) for k, v in d["layouts"].items()} if isinstance(d.get("layouts"), dict) else {}
    forms, used = {}, set()
    for t in types:
        ok = LAYOUT_FOR.get(t, list(LAYOUTS))
        f = next((x for x in [raw.get(t)] + ok if x in ok and x not in used), None) or next((x for x in ok if x not in used), ok[0])
        forms[t] = f
        used.add(f)
    try:
        radius = max(0, min(60, int(float(_one(d.get("corner_radius")) or 0))))
    except (TypeError, ValueError):
        radius = 24
    dl = {"grounds": grounds, "bg": pick(d.get("ground"), ("flat", "gradient", "glow", "mesh"), "flat"),
          "texture": pick(d.get("texture"), ("none", "grain", "paper", "halftone"), "none"), "graphic": pick(d.get("graphic"), GRAPHICS, "none"),
          "photo": pick(d.get("photo_shape"), ("rect", "rounded", "arch", "circle"), "rounded"), "treat": pick(d.get("photo_treatment"), ("natural", "mono", "duotone", "warm"), "natural"),
          "scale": pick(d.get("type_scale"), ("huge", "big", "refined"), "big"), "align": pick(d.get("align"), ("left", "center"), "left"),
          "radius": radius, "corners": bool(d.get("small_print", True)), "em": em, "line": "", "accent": accent,
          "signature": str(_one(d.get("signature")) or "")[:80]}
    return {"name": str(_one(d.get("name")) or brief["brand"])[:40], "why": str(_one(d.get("why")) or "")[:180], "house": False, "dl": dl,
            "type": "swiss", "fonts": fonts, "surface": "clean", "pal": pal, "motifs": objects([], brief.get("product", ""), 3), "pattern": "none",
            "treat": "full", "mask": "rect", "shape": "square" if radius < 4 else "round" if radius >= 30 else "soft", "em": em, "ring": False,
            "forms": forms, "sets": {"cover": ["dz_poster", "dz_giant"], "point": ["dz_swiss", "dz_card", "dz_tip"], "stat": ["dz_giant"], "quote": ["dz_quote"],
                                     "chat": ["dz_chat"], "product": ["dz_product", "dz_split", "dz_bento"], "cta": ["dz_poster", "dz_stack", "dz_type"]},
            "motion": ["shift", "iris"] if dl["scale"] == "refined" else ["blinds", "shift"], "object": "sheet", "seed": random.randrange(9999),
            "photo_style": str(_one(d.get("photo_direction")) or "")[:220]}


# Without the AI: three design languages chosen from the client's words.
_DL_HAND = {
    "calm": [{"name": "Quiet Precision", "colours": {"paper": "#F5F5F7", "ink": "#111114", "main": "#2B59FF", "accent": "#7CE0C3", "second": "#E3E7EE"}, "why": "Clean type and air, the product does the talking.", "headline_font": "Inter Tight", "body_font": "Inter Tight", "accent_font": "Instrument Serif", "emphasis": "italic", "grounds": ["paper", "ink"], "ground": "flat", "graphic": "rules", "type_scale": "big", "align": "left", "corner_radius": 28, "photo_shape": "rounded", "layouts": {}},
             {"name": "Night Launch", "colours": {"paper": "#F2F1EE", "ink": "#0C0D12", "main": "#5B5BFF", "accent": "#B7A6FF", "second": "#1C1E2A"}, "why": "A dark stage and one glow of colour, like a product reveal.", "headline_font": "Sora", "body_font": "Manrope", "grounds": ["ink"], "ground": "glow", "graphic": "orbit", "type_scale": "big", "align": "center", "corner_radius": 40, "photo_shape": "rounded", "layouts": {}},
             {"name": "Editorial Calm", "colours": {"paper": "#F4F0E8", "ink": "#1B1A17", "main": "#2F4A3A", "accent": "#C8643B", "second": "#E6DDCC"}, "why": "Set like a good magazine page.", "headline_font": "Instrument Serif", "body_font": "DM Sans", "grounds": ["paper", "second"], "ground": "flat", "graphic": "frame", "type_scale": "big", "align": "left", "corner_radius": 0, "photo_shape": "arch", "emphasis": "italic", "layouts": {}}],
    "loud": [{"name": "Big Loud Type", "colours": {"paper": "#FFF4E0", "ink": "#151210", "main": "#FF4F1F", "accent": "#FFD23F", "second": "#1D3BFF"}, "why": "Words as big as the idea.", "headline_font": "Anton", "body_font": "Work Sans", "emphasis": "marker", "grounds": ["accent", "main"], "ground": "flat", "graphic": "sticker", "type_scale": "huge", "align": "left", "corner_radius": 0, "photo_shape": "rect", "texture": "grain", "layouts": {}},
             {"name": "Playground", "colours": {"paper": "#FFF8EC", "ink": "#1E1530", "main": "#7B5CFF", "accent": "#FFB13D", "second": "#FF7AB6"}, "why": "Shapes and colour with a grin.", "headline_font": "Bricolage Grotesque", "body_font": "Manrope", "emphasis": "underline", "grounds": ["main", "paper"], "ground": "flat", "graphic": "blob", "type_scale": "big", "align": "center", "corner_radius": 48, "photo_shape": "circle", "layouts": {}},
             {"name": "Print Shop", "colours": {"paper": "#F3EDE0", "ink": "#161616", "main": "#D7263D", "accent": "#1B998B", "second": "#F2D7B6"}, "why": "A two-colour print with grain and attitude.", "headline_font": "Archivo Black", "body_font": "Space Grotesk", "grounds": ["paper", "second"], "ground": "flat", "graphic": "checker", "type_scale": "huge", "align": "left", "corner_radius": 0, "photo_shape": "rect", "texture": "halftone", "photo_treatment": "duotone", "layouts": {}}],
}


THEMES = [  # the colours a category lives in, for when the AI can't answer and the client gave none
    (r"coffee|cafe|café|espresso|brew|roast|latte", {"paper": "#F3EADF", "ink": "#24170F", "main": "#6F4E37", "accent": "#D4A373", "second": "#2B1B12"}, "Young Serif", "wave"),
    (r"\btea\b|chai|matcha", {"paper": "#F6EEDC", "ink": "#221A12", "main": "#8C5A2B", "accent": "#C9A227", "second": "#3E5641"}, "Fraunces", "arcs"),
    (r"skin|beauty|spa|serum|cream|cosmetic|wellness", {"paper": "#F5EFE8", "ink": "#2A2420", "main": "#B08D74", "accent": "#E8D5C4", "second": "#7A8B7A"}, "Instrument Serif", "frame"),
    (r"jewel|luxury|gold|watch|perfume", {"paper": "#F6F1EA", "ink": "#1A1612", "main": "#8C6D3F", "accent": "#C9A46A", "second": "#2A2420"}, "Bodoni Moda", "frame"),
    (r"\bapp\b|software|saas|\bai\b|tech|platform|digital", {"paper": "#F5F5F7", "ink": "#111114", "main": "#2B59FF", "accent": "#7CE0C3", "second": "#E3E7EE"}, "Inter Tight", "orbit"),
    (r"snack|spicy|masala|food|chips|noodle|burger|pizza|sweet", {"paper": "#FFF4E0", "ink": "#1E1410", "main": "#E2572B", "accent": "#FFC93C", "second": "#2F7D4F"}, "Bricolage Grotesque", "blob"),
    (r"fashion|cloth|wear|apparel|shoe|sneaker|denim", {"paper": "#F2F0EB", "ink": "#111111", "main": "#1A1A1A", "accent": "#E4572E", "second": "#D9D4CC"}, "Darker Grotesque", "rules"),
    (r"gym|fitness|sport|protein|run", {"paper": "#F0F0F0", "ink": "#0D0D0D", "main": "#00A84F", "accent": "#FF3D00", "second": "#1C1C1C"}, "Archivo", "stripes"),
    (r"bank|money|financ|pay|loan|invest|insur", {"paper": "#F4F6F5", "ink": "#0F1A17", "main": "#0B6E4F", "accent": "#F2B632", "second": "#DDE7E2"}, "Sora", "bars"),
    (r"kid|toy|baby|school", {"paper": "#FFF8EC", "ink": "#2A1E3B", "main": "#FF7AB6", "accent": "#FFC93C", "second": "#6EC3F4"}, "Fredoka", "blob"),
    (r"plant|organic|eco|green|garden|farm", {"paper": "#F1EFE6", "ink": "#1F2A1F", "main": "#3F6B3F", "accent": "#C8A96A", "second": "#DCE3D3"}, "Fraunces", "blob"),
    (r"pet|dog|cat", {"paper": "#FFF6EA", "ink": "#2B1E16", "main": "#E07A3F", "accent": "#4BA3C3", "second": "#F2D7B6"}, "Bricolage Grotesque", "circle"),
]


def theme_of(brief: dict):
    text = f"{brief.get('look', '')} {brief.get('product', '')} {brief.get('brand', '')}".lower()
    return next(((c, f, g) for rx, c, f, g in THEMES if re.search(rx, text)), None)


async def design(kit: dict, brief: dict, types: list[str]) -> list[dict]:
    """Three design languages for this brand, built from how the client said the posts should look. Always answers."""
    look = (brief.get("look") or "").strip()
    others, _ = _recent(brief["brand"])
    avoid = "; ".join(f'{w.get("fonts", {}).get("head", w.get("type"))} + {w.get("dl", {}).get("graphic", w.get("surface"))} on {w.get("dl", {}).get("bg", "")}' for w in others[:6]) or "none"
    ident = brief.get("identity") or {}
    from ..brands import identity as brand_identity
    real = ident.get("colors_real", not any("chosen to fit" in str(f) for f in ident.get("found") or []))
    sysm = brand_identity.system(ident) if ident.get("colors") and real else None  # colours we filled in ourselves are not the brand's
    client = brief.get("color") or (sysm["pal"]["main"] if sysm else "")
    posts = "\n".join(f'- {p.get("type")}: "{str(p.get("headline", "")).replace("*", "")}"' for p in kit["posts"])
    has_photo = bool(brief.get("product_ids") or brief.get("product_id"))
    data, _ = await llm.complete_json(DESIGNER, f"""BRAND: {brief['brand']} - {brief.get('product', '')}. Why people buy: {brief.get('truth', '')}. Buyer: {brief.get('audience', '')}.
HOW THE CLIENT WANTS THEIR POSTS TO LOOK (their words - this is the brief; follow it literally across every post):
"{look or 'not given - read the brand and choose what suits it'}"
VIBE THEY PICKED: {', '.join(brief.get('tone') or []) or 'not given'}
{f'BRAND COLOUR (must be "main"): {client}.' if client else 'No brand colour given: build the palette from the look and the product.'}
{'They gave product photos.' if has_photo else 'No uploaded photos. You can generate a distinct scene for each post.'}
{'It is an app or software: screenshots show on a device.' if screen_of(brief.get('product', '')) else ''}
THE IDEA: {kit['idea'].get('name', '')} - "{kit['idea'].get('line', '')}"
CLIENT REFERENCES: {brief.get("inspiration", "")}. EXCLUDE: {brief.get("never", "")}.
PHOTO MODE: {brief.get("photo_mode", "product")}. Only use type if explicitly requested or intentional.
THE POSTS
{posts}
OTHER BRANDS' RECENT CAMPAIGNS (yours must look nothing like these): {avoid}

Design 1 direction: the complete visual language a world-class studio would present for this brand, built on the client's words:
- name: 2-4 words; why: one sentence linking it to the client's words
- headline_font: one of {"; ".join(f"{k} = {v[3]}" for k, v in FACES.items())}
- body_font: one of {"; ".join(f"{k} = {v}" for k, v in BODIES.items())}
- colours: {{"paper": hex, "ink": hex, "main": hex, "accent": hex, "second": hex}} - a considered colour story (paper and ink may be dark or light)
- grounds: 1-3 of "paper", "main", "ink", "second", "accent" - the backgrounds the posts use, in order
- ground: "flat" | "gradient" | "glow" | "mesh"; texture: "none" | "grain" | "paper" | "halftone"
- graphic: the one graphic device of the system: {", ".join(GRAPHICS)}
- photo_shape: "rect" | "rounded" | "arch" | "circle"; photo_treatment: "natural" | "mono" | "duotone" | "warm"
- type_scale: "huge" | "big" | "refined"; align: "left" | "center"; corner_radius: 0-60
- accent_font: the face for the headline's key words, for type tension, one of {", ".join(ACCENTS)} or "none" (e.g. a grotesque headline with an Instrument Serif italic key word)
- emphasis: how the key words are marked: "color" | "italic" | "marker" (highlighter box) | "underline" (hand-drawn) | "circle" (hand-drawn loop) | "outline" | "swash" (brush stroke behind)
- signature: the one repeated detail that makes this campaign recognisable, a short phrase
- small_print: true/false (tiny labels in the corners, like a designed page)
- photo_direction: single sentence directing the actual medium and lighting, including non-photographic styles.
{composition.PROMPT}
Return {{"directions": [{{...design keys..., "boards": {{{", ".join(f'"{t}": {{...board keys...}}' for t in dict.fromkeys(types))}}}}}]}}. Compact JSON only.""", tier="art")
    def ok(got):
        if isinstance(got, dict):
            got = got.get("directions", [got])
        if not isinstance(got, list):
            return []
        return [d for d in got if isinstance(d, dict) and (isinstance(d.get("boards"), dict) or d.get("headline_font"))]

    raw = ok(data)[:1]
    if not raw:  # a cut-off answer: ask again, short
        more, _ = await llm.complete_json(DESIGNER, f"""Same brief as before - client's words on the look: "{look or 'not given'}". Brand: {brief['brand']} - {brief.get('product', '')}.
Already chosen (make yours different): {json.dumps([{k: d.get(k) for k in ("headline_font", "graphic", "colours")} for d in raw])}
Give 1 direction with the same keys as before: name, why, headline_font (one of {", ".join(FACES)}), body_font (one of {", ".join(BODIES)}),
colours {{paper, ink, main, accent, second}}, grounds, ground, texture, graphic ({", ".join(GRAPHICS)}), photo_shape, photo_treatment, type_scale, align,
corner_radius, emphasis, small_print. Include boards keyed by {", ".join(types)}. {composition.PROMPT}
Return {{"directions": [...]}}. Very compact JSON.""", tier="art")
        raw += ok(more)[:1]
    hand, th = _DL_HAND["loud" if LOUD.search(look) else "calm"], theme_of(brief)
    if not raw and re.search(r"editorial|serif|luxur|elegan|vintage|heritage", look, re.I):
        hand = [hand[2]]
    elif not raw and re.search(r"dark|night|playful|round", look, re.I):
        hand = [hand[1]]
    d = raw[0] if raw else dict(hand[0])
    if not raw and th:
        d.update(colours=dict(th[0]), headline_font=d["headline_font"] if look else th[1],
                 graphic=th[2], grounds=["paper", "main"])
    # Website fonts and colors are defaults. Explicit art direction wins.
    base = _dl_world(d, brief, types, 0, client, sysm if not look else None, ident)
    if re.search(r"\b(?:sans[ -]serif|sans)\b", look, re.I):
        base["fonts"].update(head="Inter Tight", hw=800, caps=False)
    elif re.search(r"\bserif\b", look, re.I) and not raw:
        base["fonts"].update(head="DM Serif Display", hw=400, caps=False)
    for face in sorted(FACES, key=len, reverse=True):
        if re.search(r"\b" + re.escape(face) + r"\b", look, re.I):
            base["fonts"].update(head=face, hw=FACES[face][0], caps=FACES[face][2])
            if not raw:
                base["dl"]["accent"] = None
            break
    base["dl"]["line"] = str(kit["idea"].get("line", ""))[:40]
    base["screen"] = screen_of(brief.get("product", ""))
    out = []
    for i in range(3):
        w = composition.apply(deepcopy(base), brief, kit["posts"], d.get("boards"), i)
        if i:
            w["name"] = ["", "Alternate crop", "Alternate rhythm"][i]
            w["why"] = "Same art direction, with a different balance of image and type."
        out.append(w)
    return out


async def direct(kit: dict, brief: dict) -> list[dict]:
    """Three visual worlds for this idea, the best one first. Always answers: without the AI, the worlds come from the brief."""
    types = [p.get("type") or "product" for p in kit["posts"]]
    if not brief.get("themed"):  # designed from the client's own words about the look; the object worlds only when asked for
        return await design(kit, brief, types)
    others, own = _recent(brief["brand"])
    posts ="\n".join(f'- {p.get("type")}: "{str(p.get("headline", "")).replace("*", "")}"' for p in kit["posts"])
    avoid = "; ".join(f'{w["name"]}: {w["type"]} lettering on {w["surface"]}, formats {", ".join((w.get("forms") or {}).values())}' for w in others[:5]) or "none"
    client = brief.get("color") or ""
    spec = "\n".join(f"   {t}: one of {', '.join(FITS.get(t, list(FORMS)))}" for t in dict.fromkeys(types))
    data, _ = await llm.complete_json(SYSTEM, f"""BRAND: {brief['brand']} - {brief['product']}. Why people buy: {brief['truth']}. Buyer: {brief.get('audience', '')}.
HOW PREMIUM (0 everyday - 100 premium): {brief.get('premium', 50)}. HOW FUNNY: {brief.get('humour', 50)}. {f'BRAND COLOUR (must be "main"): {client}.' if client else ''}
{f'HOW THE CLIENT WANTS THE POSTS TO LOOK (their own words; the first world must follow this closely, the others may interpret it): {brief["look"]}' if brief.get("look") else ''}
THE IDEA: {kit['idea']['name']} - "{kit['idea']['line']}" - {kit['idea'].get('summary', '')}
INSIGHT: {kit['brand'].get('insight', '')}
CLIENT REFERENCES: {brief.get("inspiration", "")}. EXCLUDE: {brief.get("never", "")}.
PHOTO MODE: {brief.get("photo_mode", "product")}. Only use type if explicitly requested or intentional.
THE POSTS
{posts}
RECENT CAMPAIGNS FOR OTHER BRANDS (yours must look nothing like these): {avoid}

Invent 3 directions that are truly different worlds from each other. For each:
- name: 2-4 words; why: one sentence, why this world belongs to this idea
- lettering: one of {"; ".join(f"{a} = {b}" for a, b in TYPE.items())}
- surface: one of {"; ".join(f"{a} = {b}" for a, b in SURFACE.items())}
- colours: {{"paper": light hex, "ink": near-black hex, "main": hex, "accent": hex that pops on main, "second": another background hex}} - taken from real things in that world
- objects: 5 things to draw, EXACT names from this list, the one people will link to this product FIRST, then things from this world:
  {" ".join(sorted(MOTIFS))}
- pattern: {PATTERN}; photo: {TREAT}; photo_shape: {MASK}; buttons: "round"|"square"|"torn"|"soft"; emphasis: "color"|"marker"|"italic"; movement: {list(MOTION)}
- forms: what each post IS, different for each post and right for its words:
{spec}
  ({'; '.join(f'{k} = {v.lstrip("*")}' for k, v in FORMS.items())})
- also: 3 more formats from that list that suit this world
- photo_direction: how the campaign photo should be shot in this world (place, light, props, colours), one sentence, no text in the picture
Return {{"directions": [{{...}}, {{...}}, {{...}}]}}, strongest first. Compact JSON, no extra words.""", tier="art")
    if isinstance(data, list):  # the answer without its wrapper
        data = {"directions": data}
    raw = [d for d in ((data or {}).get("directions") or []) if isinstance(d, dict) and d.get("name") and d.get("lettering") and isinstance(d.get("colours"), dict) and len(d.get("objects") or []) >= 2][:3]
    while len(raw) < 3:
        raw.append(_plain(brief, types, len(raw)))
    taken: set = set()
    out = []
    for i, d in enumerate(raw):
        w = _world(d, brief, types, i, taken, client, own if i == 0 and own else None)
        taken.add(w["type"])
        out.append(w)
    for i, w in enumerate(out[1:], 1):  # the three must differ in what they're printed on and what they are
        if w["surface"] in {x["surface"] for x in out[:i]}:
            w["surface"] = next(s for s in random.sample(list(SURFACE), len(SURFACE)) if s not in {x["surface"] for x in out})
        before = {f for x in out[:i] for f in x["forms"].values()}
        for t in list(w["forms"]):
            if w["forms"][t] in before:
                w["forms"][t] = next((f for f in FITS.get(t, list(FORMS)) if f not in before and f not in w["forms"].values()), w["forms"][t])
    if not own and others:  # lead with the one least like recent work
        out.sort(key=lambda w: max(_like(w, o) for o in others) > 4.2)
    ident = brief.get("identity") or {}
    from ..brands import identity as brand_identity
    if ident.get("colors"):  # every direction lives inside the brand: its colours, its typeface, its corners
        sysm = brand_identity.system(ident)
        out = [_house(brief, types, sysm, ident)] + [_on_brand(w, sysm) for w in out[:2]]
    if calm(brief.get("look") or ""):  # the client asked for clean / minimal / premium: no themed objects, only the brand's own grid
        sysm = brand_identity.system(ident if ident.get("colors") else {"colors": [c.upper() for c in kit["brand"].get("colors", [])]})
        out = quiet(brief, types, sysm, ident)
    screen = screen_of(brief.get("product", ""))
    for w in out:
        w["screen"] = screen  # an app or software is shown on its screen when screenshots are given
    return out


CALM = re.compile(r"\b(minimal\w*|clean|simple|simplistic|sleek|modern|tech\w*|premium|luxur\w*|elegant|professional|corporate|apple|subtle|"
                  r"quiet|calm|sophisticated|white ?space|neat|classy|refined|understated|editorial)\b", re.I)
LOUD = re.compile(r"\b(playful|fun|funny|quirky|loud|retro|vintage|meme\w*|crazy|cartoon\w*|wacky|kitsch\w*|desi|chaotic|maximal\w*|doodle\w*)\b", re.I)


def calm(look: str) -> bool:
    return bool(CALM.search(look)) and not LOUD.search(look)


def look_type(look: str) -> dict:
    """A typeface for the look in the client's words: refined serif for luxury, clean grotesque for tech and minimal."""
    if re.search(r"\b(luxur\w*|elegant|classy|refined|sophisticated|editorial)\b", look, re.I):
        return {"head": "DM Serif Display", "hw": 400, "body": "DM Sans", "caps": False}
    return {"head": "DM Sans", "hw": 700, "body": "DM Sans", "caps": False}


def screen_of(product: str) -> str:
    """What a digital product is seen on: a phone for apps, a laptop for software and sites. Physical products: nothing."""
    if re.search(r"\b(app|apps|mobile|android|ios|iphone)\b", product, re.I):
        return "phone"
    if re.search(r"\b(software|saas|platform|website|web ?app|dashboard|plugin|extension|crm|erp|ai agent|tool for)\b", product, re.I):
        return "laptop"
    return ""


def quiet(brief: dict, types: list[str], sysm: dict, ident: dict) -> list[dict]:
    """Three clean directions inside the brand's own grid: the house look, the same on light paper with more air, and a dark one."""
    base = _house(brief, types, sysm, ident)
    if not (ident.get("type") and ident.get("website_read")):  # no typeface read from their site: one that fits the look they described
        base["fonts"] = look_type(brief.get("look") or "")
    p = sysm["pal"]
    orders = [["hero", "split", "statement", "frame", "bold"], ["statement", "frame", "hero", "split", "bold"], ["split", "statement", "bold", "hero", "frame"]]
    out = []
    for i, (name, why) in enumerate([(base["name"], base["why"]),
                                     ("Clean and light", "Lots of white space, your colour used only where it matters."),
                                     ("Dark and focused", "Your brand on a dark ground, calm and sharp like a product launch.")]):
        w = json.loads(json.dumps(base))
        w["name"], w["why"], w["seed"] = name, why, i + 1
        forms, used = {}, set()
        for t in types:
            f = next((x for x in orders[i] if x not in used and (x != "frame" or brief.get("product_ids"))), "statement")
            forms[t] = f
            used.add(f)
        w["forms"] = forms
        if i == 1:
            w["layout"] = "airy"
            w["pal"] = {**p, "paper": "#FFFFFF", "main": _mix(p["paper"], "#FFFFFF", 0.5) if _lum(p["main"]) < 0.5 else p["main"], "second": _mix(p["main"], "#FFFFFF", 0.9)}
            w["pal"]["main"] = "#F5F5F7" if _lum(p["main"]) < 0.5 else p["main"]
        if i == 2:
            dark = p["ink"] if _lum(p["ink"]) < 0.12 else "#0B0B0C"
            w["pal"] = {**p, "paper": _mix(dark, "#FFFFFF", 0.06), "main": dark, "ink": "#F5F5F7", "second": _mix(dark, "#FFFFFF", 0.14),
                        "accent": p["accent"] if _con(p["accent"], dark) > 3 else _mix(p["main"], "#FFFFFF", 0.45)}
        out.append(w)
    return out


def _on_brand(w: dict, sysm: dict) -> dict:
    """A campaign direction kept on brand: the brand's colours and type, the direction's own objects, surface and formats."""
    p = sysm["pal"]
    w["pal"] = {**w["pal"], "main": p["main"], "accent": p["accent"], "ink": p["ink"], "paper": _mix(p["paper"], w["pal"]["paper"], 0.35)}
    w["pal"]["second"] = w["pal"]["second"] if _dist(w["pal"]["second"], p["main"]) > 70 else p["second"]
    w["fonts"], w["radius"] = sysm["fonts"], sysm["radius"]
    return w


def _house(brief: dict, types: list[str], sysm: dict, ident: dict) -> dict:
    """The brand's own look, as its in-house designer would set it: nothing borrowed, nothing themed."""
    forms, used = {}, set()
    for t in types:
        f = next((x for x in HOUSE_FOR.get(t, list(HOUSE)) if x not in used), "statement")
        forms[t] = f
        used.add(f)
    airy, r = sysm["layout"] == "airy", sysm["radius"]
    return {"name": f"{brief['brand']}'s own look", "why": "Your colours, your typeface and your logo, set the way your own designer would.", "house": True,
            "type": "swiss", "fonts": sysm["fonts"], "radius": r, "surface": "clean", "pal": sysm["pal"], "motifs": objects([], brief.get("product", ""), 3),
            "pattern": "none", "treat": "full", "mask": "circle" if r >= 999 else "rect", "shape": "round" if r >= 20 else "square" if r < 4 else "soft", "em": "color",
            "ring": False, "forms": forms, "sets": {"cover": ["hero", "bold"], "point": ["statement", "split"], "stat": ["bold"], "quote": ["statement"], "product": ["hero", "frame"], "cta": ["bold", "hero"]},
            "motion": ["shift", "iris"] if airy else ["stamp", "blinds"], "object": "sheet", "seed": 1, "layout": sysm["layout"], "device": "logo",
            "photo_style": ident.get("photo") or ""}


# Without the AI, the worlds come from here: three for each kind of brand, made by hand.
# (name, why, lettering, surface, "paper ink main accent second", objects, pattern, photo, shape, buttons, emphasis, movement, forms in order of fit)
_H = {
    "tea coffee chai drink juice beverage cafe": [
        ("The Corner Board", "Every good corner stall has a painted board and an opinion", "signpaint", "enamel", "F6E9CF 231510 B3261E F2B632 1E6B5C", "coffee storefront flame clock leaf", "check", "halftone", "arch", "soft", "color", "shop", "board sign matchbox phone chalk stamp"),
        ("3 PM Receipt", "What the afternoon slump really costs", "thermal", "paper", "FBF6EA 1B1917 E4572E 17A398 F3D9B1", "coffee clock cookie receipt bell", "dots", "duotone", "torn", "torn", "marker", "paper", "receipt note calendar stickies card letter"),
        ("Platform No. 9", "The best cup of the trip is always on the platform", "rozha", "kraft", "F3E3C3 2B1B12 2E6F73 D9822B E8C77B", "train coffee suitcase-rolling clock ticket", "stripe", "duotone", "stamp", "round", "italic", "print", "ticket stamp poster route news tag")],
    "food snack pickle achaar noodle kitchen restaurant spice sweet masala bakery grocery": [
        ("Nani's Shelf", "Jars, labels and handwriting", "yeseva", "kraft", "F8EBD3 2A1A12 A63D2F F0B429 5E7D3A", "jar pepper carrot chef-hat heart", "jali", "warm", "circle", "round", "italic", "paper", "matchbox card tag note stamp chalk"),
        ("Canteen Menu", "The board everyone reads before ordering", "bungee", "tile", "FBF3E0 1D1B18 1F7A5C FF7A30 F4D35E", "fork-knife bowl-steam chef-hat flame tray", "grid", "full", "soft", "soft", "color", "bold", "board receipt phone sign exam sticky stickies"),
        ("Front Page Food", "Dinner is always news at home", "news", "news", "F3EEE2 191714 C1272D 2F5D8C E6D5B8", "bowl-food newspaper bread egg pepper", "none", "halftone", "rect", "square", "italic", "print", "news letter poster calendar magazine note")],
    "job career hire resume work office business b2b software saas ai agent automation productivity tool": [
        ("Out of Office", "The paperwork of office life, finally honest", "typewriter", "paper", "EFEDE6 14213D 2F5D8C E63946 C9D6DF", "briefcase paperclip envelope office-chair clock", "dots", "duotone", "rect", "square", "marker", "paper", "letter window exam note stickies calendar"),
        ("Error 404: Weekend", "Work happens on screens, so does the joke", "mono", "clean", "F2F4F1 101418 4B6BFB FFB400 BFE3C0", "laptop robot lightning usb monitor", "dots", "duotone", "soft", "soft", "color", "screen", "window phone poster blueprint tag card"),
        ("Platform 9 to 5", "Careers are journeys with delayed trains", "bungee", "concrete", "F0EBE0 16181D 1E8A6A FFC43D D94F30", "train signpost suitcase-rolling ticket compass", "stripe", "halftone", "arch", "round", "color", "shop", "ticket route sign poster board stamp")],
    "travel tourist tour heritage guide hotel trip holiday monument museum culture": [
        ("The Old Ticket", "Every monument begins at a ticket window", "rozha", "kraft", "F3E3C3 2B1B12 C4532D 2E7D7A E8B04B", "castle-turret compass ticket map-trifold sun-horizon", "jali", "duotone", "arch", "round", "italic", "print", "ticket stamp poster letter note news"),
        ("Field Notes", "What you'd scribble if you had listened", "marker", "lined", "FBF8EF 23201C 2D6A4F E76F51 F4E1B8", "map-trifold compass camera footprints pencil", "none", "warm", "torn", "torn", "marker", "paper", "note route collage card stickies phone"),
        ("Matinee of Kings", "History deserves a poster", "western", "riso", "F7EBD0 241A14 7A2E3A E0A526 2F6F73", "crown castle-turret flag megaphone-simple star", "sun", "halftone", "circle", "soft", "color", "bold", "matchbox sign magazine poster exam calendar")],
    "dentist dental clinic doctor health medicine wellness hospital skin care salon beauty soap spa": [
        ("Clean Tiles", "Calm, bright and on time", "rounded", "tile", "F4F8F5 15303A 2A9D8F FF8A5B BFE3E0", "tooth calendar clock smiley drop", "grid", "full", "circle", "round", "color", "soft", "calendar card phone tag sign poster"),
        ("Appointment Card", "The card you've been hiding in a drawer", "soft", "grid", "FBF6EF 2A2230 5B5F97 F2A65A E8DCCB", "calendar clock hand-heart note-pencil heart", "none", "warm", "soft", "soft", "italic", "paper", "note letter exam stickies calendar card"),
        ("Glossy Issue", "As considered as a good magazine", "gloss", "clean", "F7F1EC 1E1A1C 8C4A5B D9A441 DCE3D5", "sparkle flower-lotus drop leaf sun", "none", "full", "arch", "square", "italic", "screen", "magazine poster tag photo window stamp")],
    "shirt cloth clothing fashion wear cotton shoes jewellery style saree denim bag": [
        ("Swing Tag", "Everything true is on the label", "didone", "fabric", "F6EFE6 211A18 31485C D98E4A E5D6C3", "coat-hanger t-shirt needle scissors tag", "none", "full", "rect", "square", "italic", "soft", "tag magazine poster letter stamp card"),
        ("Tailor's Bill", "Measured, pinned and stitched", "slab", "kraft", "F3E6CF 241B16 7B2D26 2F6F73 E1B15A", "scissors needle ruler yarn t-shirt", "check", "halftone", "stamp", "torn", "marker", "print", "receipt matchbox note blueprint ticket calendar"),
        ("Cover Star", "Ordinary days, shot like covers", "swiss", "clean", "F4F2EC 141414 D7352F F6C445 BFD0DE", "sunglasses sneaker star camera lightning", "stripe", "duotone", "arch", "square", "color", "bold", "poster magazine sign phone collage news")],
    "money upi bank finance saving budget insurance loan invest payment wallet": [
        ("The Piggy Ledger", "Small change, kept like treasure", "soft", "lined", "FBF7EC 1F2A24 2F7D5B F2A541 F0DFC0", "piggy-bank coins wallet notebook key", "dots", "warm", "circle", "round", "marker", "paper", "note receipt calendar card stickies letter"),
        ("Lottery Window", "Luck, replaced by something better", "western", "riso", "F8ECCF 22180F C23B22 1F7A8C F2C14E", "ticket coin star crown treasure-chest", "sun", "halftone", "circle", "soft", "color", "print", "ticket matchbox tag sign poster exam"),
        ("Quiet Machine", "Money that behaves itself", "wide", "clean", "F1F3F4 10151C 3A4FD8 00B894 D9DEEF", "vault chart-line-up device-mobile lock coin", "grid", "duotone", "soft", "round", "color", "screen", "window phone blueprint poster board route")],
    "mattress bed sleep home house furniture decor floor interior electric kettle appliance light": [
        ("Do Not Disturb", "The room after a long day", "chunky", "fabric", "F5EDE3 1D2238 3B4A8C F4B860 D9C9E8", "bed moon-stars lamp clock door-open", "wave", "duotone", "soft", "round", "color", "soft", "tag phone calendar sign stickies poster"),
        ("House Plans", "Drawn properly before it's built", "plex", "blueprint", "F1EEE6 14202B 23618C F2B134 CFE0E8", "house-line ruler blueprint key lamp", "grid", "duotone", "rect", "square", "marker", "screen", "blueprint card letter route window note"),
        ("Corner Shop Classic", "The label your parents trusted", "deco", "enamel", "F8EFD9 1F1813 1E6B5C E0A526 B8452E", "lightning lamp house-line star flame", "sun", "halftone", "arch", "soft", "color", "shop", "matchbox sign board stamp magazine receipt")],
    "": [
        ("Straight Talk", "One big thing, said plainly", "poster", "riso", "F7F1E3 1D2B1F 2F6B4F F4A259 E7D3B1", "star lightning smiley heart megaphone-simple", "sun", "halftone", "circle", "soft", "color", "bold", "poster sign phone matchbox calendar note"),
        ("Pinned Up", "The wall where real life gets planned", "quirk", "paper", "FBF3EA 2A1A2E 7A3E6B F2C14E CFE3DD", "push-pin note-pencil heart clock smiley", "dots", "warm", "torn", "torn", "marker", "paper", "stickies collage note card letter receipt"),
        ("Neighbourhood Press", "Local news about small victories", "gloss", "news", "F1F0EA 191919 E4572E 17A398 FFC914", "newspaper megaphone-simple star house-line flag", "none", "halftone", "rect", "square", "italic", "print", "news stamp tag magazine ticket exam")]}


def _plain(brief: dict, types: list[str], i: int) -> dict:
    text = set(re.findall(r"[a-z]+", f"{brief.get('product', '')} {brief.get('truth', '')}".lower()))
    text |= {t.rstrip("s") for t in text}
    rows = max(_H.items(), key=lambda kv: len(text & set(kv[0].split())))[1] if any(text & set(k.split()) for k in _H if k) else _H[""]
    off = sum(map(ord, brief["brand"])) % 3  # two brands of one kind don't start from the same world
    n, why, ty, sf, cols, obj, pat, ph, mk, bt, emph, mv, forms = rows[(i + off) % 3]
    order, got = [f for f in forms.split() if f in FORMS], {}
    for t in types:
        got[t] = next((f for f in _seeded(order, brief["brand"], i) if f not in got.values() and f in FITS.get(t, order)), None) or next((f for f in FITS.get(t, list(FORMS)) if f not in got.values()), "poster")
    return {"name": n, "why": why, "lettering": ty, "surface": sf if sf in SURFACE else "grid", "colours": dict(zip(("paper", "ink", "main", "accent", "second"), ("#" + c for c in cols.split()))), "objects": obj.split(), "pattern": pat, "photo": ph,
            "photo_shape": mk, "buttons": bt, "emphasis": emph, "movement": mv, "forms": got, "also": order}


def _seeded(order: list, brand: str, i: int) -> list:
    """The world's own formats, opened up with the ones every world can carry, in an order that is this brand's own."""
    r = random.Random(f"{brand}{i}")
    more = r.sample(["chat", "search", "cricket", "ballot", "report", "comic", "forecast", "film", "tv", "cassette", "led", "truck", "invite"], 5)
    own = list(order)
    for k, f in enumerate(more[:3]):
        own.insert(1 + k * 2, f)
    return list(dict.fromkeys(own))


# ------------------------------------------------------------------ the words on the things
ROWS = {"board": "4 rows 'thing|short value' as on a shop's board (value: a word or two, or a real price/time from FACTS)", "ticket": "4 fields 'Label|value' (From, To, Seat, Platform, Class...)", "receipt": "4 bill lines of what it costs the buyer today, in small human things ('1 x long sigh'), no money amounts",
        "exam": "4 options, 2-6 words: three funny wrong ones people really do, the last is the right one (this product's way)", "phone": "4 notifications 'Who|message' from the buyer's life about this problem (boss, mom, friend, app)",
        "blueprint": "4 callouts of 1-3 words naming parts anyone can see or things FACTS says - never a feature FACTS does not name", "route": "4 steps, 2-6 words, real use of the product, the last one cheeky", "card": "4 steps, 3-9 words, real use of the product, one of them cheeky",
        "stickies": "4 sticky notes, 2-5 words, as people in the buyer's life would write them", "chalk": "3 rows 'thing|short value'", "window": "1 button label of 1-2 words, the funny way out", "letter": "1 rubber-stamp word (e.g. Approved, Regretted)", "calendar": "1 row 'Today|' plus a real time or number from FACTS if there is one",
        "magazine": "2 cover lines of 3-5 words", "cricket": "4 rows 'LABEL|score' (label 1-3 words, score 1-8 letters or a digit 0 or 1), the buyer's day as a match",
        "report": "4 rows 'Subject|teacher remark' (remark 1-4 words), the buyer's daily life as subjects", "chat": "3 messages 'Who|message' before the headline lands as the reply", "comic": "2 speech lines of 2-6 words that set up the headline",
        "ballot": "4 options of 1-4 words: three silly things people settle for, the last is this product", "search": "4 searches of 3-7 words the buyer would really type, lower case, the last one about this product", "forecast": "4 columns 'time of day|mood' (mood 1-2 words)"}


HEAVY = re.compile(r"breakdown|depress|anxiet|stress|suicid|panic|therap|lonel|\bdie|death|drunk|sexy|\bfat\b|salary|caste|religio|\bbest |\bno\.? ?1\b|guarantee|100%"
                   r"|linkedin|naukri|indeed\b|instagram|facebook|whatsapp|youtube|netflix|amazon|flipkart|swiggy|zomato|blinkit|zepto|google|paytm|phonepe|starbucks|nescafe|maggi|\btaj\b|\bipl\b|bcci", re.I)


def _unit(x: str, brief: dict) -> bool:
    """A number said with a word the client never put beside it: '20 minutes' when the facts say '20 sachets'."""
    u = brief.get("understood") or {}
    known = " ".join(str(v) for v in (brief.get("product"), brief.get("truth"), brief.get("proof"), brief.get("price"), brief.get("offer"), json.dumps(u.get("facts") or [], ensure_ascii=False)) if v).lower()
    x = re.sub(r"\b\d+\s*x\b|\b\d{1,2}(:\d{2})?\s*(am|pm)\b", " ", x.lower())
    return any(not re.search(rf"\b{re.escape(n)}\W+{w[:3]}", known) for n, w in re.findall(r"\b(\d[\d,.]*)\W+([a-z]{3,})", x))


async def props(kit: dict, brief: dict, worlds: list[dict]) -> list[dict]:
    """post -> {format: [rows]} for every format any direction uses. Invented numbers and slogans are thrown away."""
    from . import writer
    from .kit import invented_numbers
    need = {i: sorted({w["forms"].get(p.get("type")) for w in worlds if w["forms"].get(p.get("type")) in ROWS}) for i, p in enumerate(kit["posts"])}
    ask = "\n".join(f'post{i} - headline "{str(p["headline"]).replace("*", "")}" / {p.get("sub", "")}\n' + "\n".join(f"   {f}: {ROWS[f]}" for f in need[i]) for i, p in enumerate(kit["posts"]) if need[i])
    out: list[dict] = [{} for _ in kit["posts"]]
    if not ask:
        return out
    data, _ = await llm.complete_json(writer.WRITER + "\nStrict JSON only.", f"""{writer.context(brief)}
Each post below is drawn as a real object. Write the small words printed on it, so it looks like the real thing and is quietly funny because it is
true of this buyer. They support the headline, never repeat it, and never say more about the product than FACTS does. Short, concrete, lower
drama, correct grammar. How-to steps use only actions FACTS describes or things the reader does anyway. Nothing about illness, panic, sleep pills, dieting, money trouble or anyone's looks. No numbers unless they are in FACTS. No real people or other brands. Language: {language(brief)}.
{ask}
Return {{"post0": {{"<format>": ["row", ...]}}, ...}}""", tier="writer2")
    for i in range(len(out)):
        got = (data or {}).get(f"post{i}")
        for f, rows in (got.items() if isinstance(got, dict) else []):
            if f not in ROWS or not isinstance(rows, list):
                continue
            at = i if f in need[i] else next((j for j in need if f in need[j]), None)  # it sometimes numbers the posts from the first one asked about
            if at is None or f in out[at]:
                continue
            rows = [re.sub(r"^([^:|]{1,16}):\s+", r"\1|", str(x)) if f in ("chat", "phone", "report", "forecast", "cricket", "ticket") else str(x) for x in rows]
            if f in ("phone", "ticket", "chat", "forecast", "report", "cricket") and len(rows) >= 4 and not any("|" in x for x in rows) and (f in ("phone", "ticket") or len(rows) >= 6):
                rows = [f"{rows[j]}|{rows[j + 1]}" for j in range(0, len(rows) - 1, 2)]  # who and what came as separate rows
            ok = []
            for x in rows[:4]:
                x = re.sub(r"\s+", " ", str(x)).replace("*", "").strip(" .")
                if 1 <= len(x) <= 60 and not HEAVY.search(x) and not _unit(x, brief) and not invented_numbers(re.sub(r"\b\d+\s*x\b", "", x), brief) and not writer.STALE.search(x):
                    ok.append(x)
            if len(ok) >= (1 if f in ("window", "letter", "calendar", "magazine") else 2):
                out[at][f] = ok
    return out


async def dress(kit: dict, brief: dict, worlds: list[dict]) -> dict:
    """Puts the worlds and their props on the kit. A format whose words didn't come becomes one that doesn't need them."""
    try:
        got = await props(kit, brief, worlds)
    except Exception as e:
        print("props", type(e).__name__, e)
        got = [{} for _ in kit["posts"]]
    for p, g in zip(kit["posts"], got):
        p["props"] = g
        for w in worlds:
            t = p.get("type")
            f = w["forms"].get(t)
            if f in NEEDS and not g.get(f):
                seen = {x["forms"].get(t) for x in worlds if x is not w}
                liked = [x for v in w.get("sets", {}).values() for x in v]
                free = [x for x in FITS.get(t, []) + liked + PLAIN_FORMS if x not in NEEDS and x not in w["forms"].values() and x not in seen]
                w["forms"][t] = free[0] if free else "poster"
    kit["worlds"] = worlds
    pal = worlds[0]["pal"]
    kit["brand"]["colors"] = [pal["main"], pal["ink"], pal["paper"]]
    return kit
