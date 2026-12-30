"""The writers' room: the words people actually see (tagline, headlines, posts, reel) are written many times and judged.

One call that writes a whole campaign gives plain first drafts. Here several writers each take a few creative moves and
write options for every slot, code throws out the broken and generic ones, two different models judge the rest without
knowing who wrote what, and only then is the rest of each post written around the winning headline. Runner-up headlines
stay on the post, so the client can swap them in the Edit Room - and their choice teaches the next campaign."""
import asyncio
import json
import random
import re

from ..lang import language
from . import llm, swipe

WRITER = """You are a copywriter whose headlines get screenshotted. You think before you write: what really happens in this buyer's day, what is
quietly ridiculous about it, and what changes when they own this product. You throw away your first twenty ideas because everyone has
those. What you keep is specific, true, makes complete sense to a stranger in one read, and makes the product wanted. Natural spoken
English (or the LANGUAGE given), not choppy; vary the rhythm - some lines are one flowing sentence, some are two. You never write a line
whose halves don't logically connect, and you never explain the joke."""

JUDGE = """You are the executive creative director picking lines for a real campaign. You don't know who wrote these.
For plain HEADLINES and FRIEND'S MESSAGES: the line under them says what the product is, so these catch the buyer in something so true
about their life with this problem that they smile and send it to a friend - a line that only states the benefit, price or speed fails there.
PRODUCT LINES are different: they must say clearly what the product does for the buyer, so anyone gets it in one read. TIPS must be useful.
Kill a line when: a stranger wouldn't understand it in one read; its halves don't connect; it is abstract (dignity, freedom, calm, fog);
it scolds, mocks or accuses the buyer against HOW TO TREAT THE BUYER; nobody would say it out loud; it has nothing to do with the problem this product solves; it doesn't fit how the product is
really used; the grammar is off; it claims something FACTS doesn't support.
Pick what is concrete: people, places, times, things they really do and say."""

# each writer starts from a different place, with different mechanisms to study
PENS = [
    ("the exact moment, a minute before they need this product, told so precisely the buyer feels caught", ("caught", "polite truth")),
    ("what people say out loud about this problem (an excuse, a promise, a text, what a relative or colleague says) against what really happens",
     ("famous last words", "we admit it")),
    ("the old way of doing it, and the small indignities everyone quietly puts up with", ("polite truth", "wrong suspect")),
    ("what is quietly different now that they own it (someone notices, a habit is gone), or teasing the buyer kindly, like a friend who knows "
     "them too well", ("already solved", "go on", "survivor")),
]

# what plain models write when they stop thinking: thrown out before a judge sees them
STALE = re.compile(
    r"^(when .+ meets |how to |introducing|meet |discover|experience|enjoy |get |say |ready to|tired of|looking for|why wait|no more |who needs|unlock|finally[, ]|"
    r"(pro |quick |life )?(tip|hack|cheat code|shortcut)\b)"
    r"|\b(unleash\w*|elevate\w*|revolution\w*|game.?changer|next level|say goodbye|look no further|indulge|embark|like never before|vibes|slay|bestie|"
    r"hassle.?free|seamless\w*|effortless\w*|instantly|one (tap|swipe|sip|click) away|just a \w+ away|made (easy|simple)|magic|rescue|perfect (companion|partner)|"
    r"at your fingertips|said no one ever|plot twist|main character|adulting|living its best|judging (you|your)|personality test|not okay|trust the process|"
    r"sanity|emergency button|feel human|like a human|bliss|brand:)\b", re.I)
LIMP = re.compile(r"[;—–]|\b(thanks to|innocent|culprit|slump|dignity|freedom|relief|soul|calm|peace|stars?|rated|rating|reviews?|minus|zero|plain and simple|"
                  r"the only .+ you|fix(es|ed)? (it|this|that))\b|\.\.\.", re.I)


def _text(x) -> str:
    x = re.sub(r"\s+", " ", str(x or "")).strip().replace("*", "")
    if len(x) > 2 and x[0] in "\"“" and x[-1] in "\"”" and not re.search("[\"“”]", x[1:-1]):
        x = x[1:-1]  # the model quoted the whole line
    return x


VIBE = {  # what each vibe the client picks means for the words
    "absurd": "funny and playful - a real joke is welcome, but the joke is about the situation, never an insult to the buyer",
    "relatable": "relatable and friendly - everyday moments told kindly, the buyer smiles at themselves",
    "nostalgic": "nostalgic and fond - small memories, warm, never sad",
    "roast": "cheeky - light teasing like a close friend is allowed",
    "dramatic": "dramatic and cinematic - everyday things told like big moments",
    "wholesome": "warm, kind and encouraging - the buyer is never mocked, scolded, accused or called out",
}


def vibe(brief: dict) -> str:
    """How to treat the buyer. Only a cheeky vibe may tease; nobody may insult."""
    picked = [VIBE[t] for t in (brief.get("tone") or []) if t in VIBE] or [VIBE["relatable"]]
    rule = "; ".join(picked)
    if "roast" not in (brief.get("tone") or []):
        rule += ". Never accuse the buyer of lying, faking, being lazy or failing (no 'you faked it', 'stop lying', 'gaslighting', 'be honest')"
    return rule


def _facts(brief: dict) -> list:
    u = brief.get("understood") or {}
    return u.get("facts") or [x for x in (brief.get("truth"), brief.get("proof"), brief.get("price"), brief.get("offer")) if x]


def context(brief: dict, facts: bool = True) -> str:
    """Short on purpose: long briefs make writers list features."""
    from .kit import identity
    u = brief.get("understood") or {}
    rows = [("WHAT IT IS", u.get("product") or brief.get("product")), ("WHY PEOPLE BUY IT", u.get("why_buy") or brief.get("truth")),
            ("BUYER", u.get("buyer") or brief.get("audience")), ("TONE", u.get("tone") or ", ".join(brief.get("tone") or [])),
            ("HOW TO TREAT THE BUYER (a rule)", vibe(brief)),
            ("NEVER SAY OR SHOW", "; ".join(filter(None, [brief.get("never"), "; ".join(u.get("avoid") or [])]))),
            ("ALWAYS", brief.get("always")), ("TREND TO RIDE (the client picked it)", (brief.get("trend") or {}).get("term") and f"{brief['trend']['term']} - what it is: {brief['trend'].get('what_it_is') or 'see the name'}; angle: {brief['trend'].get('angle', '')}"),
            ("FACTS (the only claims and numbers you may use)", facts and "; ".join(_facts(brief))), ("LANGUAGE", language(brief))]
    return identity(brief) + "\n" + "\n".join(f"{k}: {v}" for k, v in rows if v)


CLAIM = re.compile(r"\b(health(y|ier|iest)?|fuller|full (for )?longer|keeps? you full|less sugar|sugar[- ]?(free|high|crash)|guilt[- ]?free|"
                   r"focus(ed)?|energ(y|ise|ize|ising|izing)|boost\w*|immun\w*|weight|slim\w*|fat[- ]?(free|burn\w*)|cure\w*|heal\w*|"
                   r"protect\w*|guard\w*|prevent\w*|clinical\w*|dermatolog\w*|doctor\w*|proven|guarantee\w*|no\.? ?1|number one|"
                   r"fastest|cheapest|strongest|lasts? all day|24 ?h(ou)?rs?|hydrat\w*|repair\w*|anti[- ]?ag\w*|detox\w*|organic|"
                   r"vegan|non[- ]?toxic|chemical[- ]?free|safe(st|r)?|nutritio\w*|protein|vitamin\w*|calorie\w*|low[- ]?cal\w*)\b", re.I)


def unclaimed(line: str, brief: dict) -> str:
    """The first benefit or health claim in a line that the client never made ('' when every claim is theirs)."""
    u = brief.get("understood") or {}
    said = " ".join(str(x) for x in (brief.get("product"), brief.get("truth"), brief.get("proof"), brief.get("offer"), brief.get("always"),
                                       u.get("product"), u.get("why_buy"), " ".join(u.get("facts") or [])) if x).lower()
    for m in CLAIM.finditer(line):
        stem = m.group(0).lower()[:5]
        if stem not in said:
            return m.group(0)
    return ""


def good(line: str, slot: str, brief: dict) -> bool:
    """Code's share of the judging: length, worn-out phrases, checklists, made-up numbers, lines copied from the examples."""
    from .kit import invented_numbers
    n = len(line.split())
    lo, hi = (2, 6) if slot == "tagline" else (3, 16)
    if not lo <= n <= hi or STALE.search(line) or invented_numbers(line, brief) or swipe.lifted(line) or unclaimed(line, brief):
        return False
    if slot == "headline" and (LIMP.search(line) or brief["brand"].lower() in line.lower()):  # the line under it does the selling
        return False
    if re.search(r"\b(fak(e|ed|ing) it|stop lying|gaslight\w*|be honest|you liar|lazy)\b", line, re.I) and "roast" not in (brief.get("tone") or []):
        return False
    if slot == "tagline" and re.search(r"\b(zero|minus|redefined|peace|calm|soul|no \w+\. )", line, re.I):
        return False
    if "!" in line or "#" in line or re.search(r"[:;]$|\.\.\.$", line) or line.count('"') % 2:
        return False
    if language(brief) == "English" and re.search(r"[^\x00-\u024f\u2010-\u2027\u20b9]", line):
        return False
    bits = [x for x in re.split(r"[.!?]\s*", line) if x.strip()]
    if len(bits) >= 3 and all(len(x.split()) <= 3 for x in bits):  # "Tear. Pour. Sip."
        return False
    # a line that only repeats the brief's own words is a spec sheet
    own, said = set(swipe.words(line)) - swipe.STOP, set(swipe.words(f"{brief.get('product', '')} {brief.get('truth', '')} {brief['brand']}"))
    return slot in ("offer", "tagline", "product", "tips", "trend") or len(own) < 2 or len(own - said) / len(own) >= 0.4


async def _quiet(kind: str, data: dict) -> None:
    pass


def _key(line: str) -> str:
    return " ".join(swipe.words(line))


def _tidy(xs: list) -> list[str]:
    """Lines as written: without numbering, bullets or a chatty first line."""
    out = []
    for x in xs:
        x = _text(re.sub(r"^\s*(\d{1,2}[.):]|[-•–])\s+", "", x))
        if x and not x.endswith(":"):
            out.append(x)
    return out


async def _pen(ctx: str, brief: dict, start: str, mechs: tuple, tier: str = "pen") -> list[str]:
    return _tidy(await llm.complete_lines(WRITER, f"""{ctx}

How great headlines for other products work (study the logic; don't copy the words or the rhythm):
{swipe.pick(brief, mechs)}
{swipe.taste(brief['brand'])}

START FROM: {start}.
Work out privately how exactly this product is used, what the buyer did before, what they miss and who teases them. Then write candidates
privately and test each: does it make sense? does the product really fix what the line complains about? could a rival say it? is it true
and fun? Keep the 12 that pass.
The line under the headline will name the product and sell it, so the headline must NOT: no product name, no speed, price, rating or taste
claims, no "minus the...", no checklists, no moods (peace, calm, freedom). It only catches the buyer, about this problem and no other.
Output only those 12 headlines (4-14 words each), one per line, best first, no numbering.""", tier=tier))


async def _special(ctx: str, brief: dict, kind: str) -> list[str]:
    return _tidy(await llm.complete_lines(WRITER, f"""{ctx}

Write {SPECIAL[kind]}.
Think privately about this buyer's real day first, write many, keep the 12 best.
Output only those 12, one per line, best first, no numbering.""", tier="pen"))


def _ids(rows: list[str], n: int) -> list[int]:
    out = []
    for x in re.findall(r"\d{1,3}", " ".join(rows)):
        if int(x) < n and int(x) not in out:
            out.append(int(x))
    return out


async def _vote(ctx: str, brief: dict, xs: list[str], what: str, keep: int) -> list[int]:
    rows = await llm.complete_lines(JUDGE, f"""EARLIER MEETINGS, other products - learn the taste
{swipe.TAGLINES if what.startswith("TAG") else swipe.meeting(brief)}

TODAY
{ctx}

{what}
{chr(10).join(f"{i}. {x}" for i, x in enumerate(xs))}

Which {keep} would you present, best first? Output only their numbers, separated by commas.""", tier="vote")
    return _ids(rows, len(xs))[:keep]


WHAT = {
    "headline": "HEADLINES",
    "tagline": "TAGLINES - the brand's lasting line: natural, true of this product only, worth repeating. No joke needed",
    "meme": "FRIEND'S MESSAGES - a real person would send it as it is, everyone relates, and this product is the obvious answer. Drama and begging fail",
    "product": "PRODUCT LINES - say clearly what this product does for the buyer; a stranger must know what is sold. The clearest, most wanted wins",
    "tips": "TIPS - genuinely useful today, concrete, in plain words",
    "trend": "TREND LINES - someone who follows the TREND TO RIDE gets it in a second, it sounds like how people are posting about it now, and it lands on this product. A line that ignores the trend fails",
}


async def _final(ctx: str, brief: dict, pool: dict) -> dict:
    """The last round: the strongest model must say what each line means before it may score it, so nonsense can't pass as wit."""
    flat = [(k, x) for k, xs in pool.items() for x in xs]
    shown, last = [], None
    for i, (k, x) in enumerate(flat):
        if k != last:
            shown.append("\n" + WHAT.get(k, f"{k.upper()} HEADLINES"))
            last = k
        shown.append(f"{i}. {x}")
    rows = await llm.complete_lines(JUDGE, f"""EARLIER MEETINGS, other products - learn the taste
{swipe.meeting(brief)}
{swipe.TAGLINES if "tagline" in pool else ""}

TODAY
{ctx}
{chr(10).join(shown)}

The final. One row per line, nothing else:
number | what it means to an ordinary reader, max 8 words | FAIL or a score 1-10
FAIL if you can't say what it means, if nobody speaks like that, if the grammar is wrong, if it doesn't fit how the product is really used, if
it makes the product or the buyer look bad, if it breaks HOW TO TREAT THE BUYER, or if it promises a result FACTS doesn't promise (a reply, a
job, a cure). For plain HEADLINES a line that only shows the buyer's own habit or problem is fine, and is usually the best. PRODUCT LINES fail
if a stranger couldn't tell what is being sold. 9-10: you would put your name on it.""", tier="judge")
    out, failed = {k: [] for k in pool}, set()
    for r in rows:
        bits = [x.strip() for x in r.strip("| ").split("|")]
        m = re.match(r"\D{0,3}(\d{1,3})", bits[0])
        if not m or len(bits) < 3 or int(m[1]) >= len(flat):
            continue
        k, x = flat[int(m[1])]
        n = re.search(r"\d+(\.\d)?", bits[-1])
        if n and "fail" not in bits[-1].lower():
            out[k].append((float(n[0]), x))
        else:
            failed.add(x)
    # no answer for a slot: the voters' order stands, without the lines that failed
    return {k: [x for _, x in sorted(v, key=lambda t: -t[0])] or [x for x in pool[k] if x not in failed] for k, v in out.items()}


async def _judge(ctx: str, brief: dict, pool: dict) -> dict:
    """Best lines per slot, best first: two blind votes over small shuffled batches, then one careful final."""
    short = {}
    for k, xs in pool.items():
        keep = 14 if k == "headline" else 6
        if len(xs) > keep:
            votes = {}
            for _ in range(2):
                xs = random.sample(xs, len(xs))
                size = -(-len(xs) // -(-len(xs) // 22))
                for i in range(0, len(xs), size):
                    batch = xs[i:i + size]
                    for pos, n in enumerate(await _vote(ctx, brief, batch, WHAT.get(k, f"{k.upper()} HEADLINES"), 6)):
                        votes[batch[n]] = votes.get(batch[n], 0) + 6 - pos
            xs = sorted(votes, key=lambda x: -votes[x])[:keep] or xs[:keep]
        short[k] = xs
    return await _final(ctx, brief, short)


SPECIAL = {
    "tagline": "the campaign line: 2-6 words, said under every post and at the end of the reel. A natural spoken phrase people would repeat, "
               "that says what this product does for them with a small twist. The level: \"Kitchen's closed. We're not.\" (late-night noodles) / "
               "\"Keep the change. Literally.\" (a saving app) / \"We finish things.\" (repairs) / \"Come as you slept.\" (wrinkle-free shirts). "
               "No brand name, no numbers, not two abstract words side by side",
    "meme": "one WhatsApp message a friend, colleague, parent or flatmate would really send about the problem, 4-14 words. Understated and "
            "casual, the way people actually text - the comedy is in how normal it is. No drama, no begging, no 'I'm dying', no exaggeration. "
            "It never names the product or a brand, and the product must be the obvious answer to it. The level: \"call me before 7, I'm on 3%\" "
            "(power bank) / \"what are you doing Saturday? nothing heavy I promise\" (packers and movers) / \"can you send 500, salary is "
            "processing\" (budget app) / \"did I lock the door? you were the last one who saw me\" (smart lock)",
    "product": "the headline of the PRODUCT post: says, in fresh plain words, what this product does for the buyer - the one benefit that "
               "matters, concrete enough that a stranger knows what is being sold. 3-10 words, calm and confident like a premium brand. "
               "The level: \"Bank statements you can actually read.\" (finance app) / \"Sunscreen that doesn't leave you white.\" / "
               "\"Your whole week of meals, planned in one place.\" (meal app). Only benefits from FACTS and WHAT IT IS, no numbers that "
               "aren't in FACTS, no jokes at the buyer. When FACTS are thin, say what the product IS and what it DOES (made how, "
               "tastes how, used when) - never promise a result: nothing about health, focus, energy, skin results, weight or 'better'",
    "tips": "one genuinely useful tip a buyer can use today, from this product's world, 5-14 words, as a plain instruction that helps even "
            "without buying (the product may be the easiest way to do it). Concrete, not a slogan, and no health or result claims "
            "about the product that FACTS doesn't make",
    "trend": "the headline of the TREND post: rides the TREND TO RIDE the way people are posting about it right now - use its name, its "
             "catchphrase or its format, so anyone who follows it recognises it in a second (the line must contain the trend's name or its "
             "main word) - and turn it to this product's real benefit. "
             "4-14 words, witty, never forced. Never claim the brand is linked to the trend's people, teams or companies, and nothing "
             "insensitive if the trend is about a tragedy",
    "offer": "the real current offer from FACTS, stated plainly with one dry twist, 4-13 words",
    "bts": "one small true detail of how it is made or who makes it, only from FACTS, 4-13 words",
    "festive": "the product inside one real moment of the season or festival, 4-13 words",
}


def trend_words(brief: dict) -> list[str]:
    """The words of the picked trend's name that show a line is about it."""
    term = str((brief.get("trend") or {}).get("term") or "").lower()
    return [w for w in re.findall(r"[a-z]{4,}", term) if w not in {"with", "from", "that", "this", "news", "live", "today", "trend", "trending", "what", "when", "will"}]


async def lines(brief: dict, ctx: str, types: list[str], emit=_quiet) -> dict:
    """{slot: best lines, best first} for "tagline", "headline" and each special post type."""
    kinds = ["tagline"] + [t for t in dict.fromkeys(types) if t in SPECIAL]

    bare = context(brief, facts=False)

    async def pens():  # one at a time: this model has 8K tokens a minute
        return [await _pen(bare, brief, *p) for p in PENS], {k: await _special(ctx, brief, k) for k in kinds}
    (drafts, special), deep = await asyncio.gather(pens(), _pen(bare, brief, "whatever is truest and funniest", tuple(swipe.MECHS)[:4], "thinker"))
    drafts.append(deep)
    pool, seen = {}, set()
    for k, xs in [("headline", sum(drafts, [])), *special.items()]:
        for x in xs:
            if x and _key(x) not in seen and good(x, k, brief):
                seen.add(_key(x))
                pool.setdefault(k, []).append(x)
    tw = trend_words(brief)
    if tw and pool.get("trend"):  # a trend line that never names the trend isn't riding it
        pool["trend"] = [x for x in pool["trend"] if any(w in re.sub(r"\W", "", x.lower()) for w in tw)] or pool["trend"]
    if len(pool.get("headline", [])) < 6:  # an apology or a refusal, not a page of headlines
        return {}
    await emit("writers", {"step": "judge", "n": sum(len(v) for v in pool.values())})
    return await _judge(ctx, brief, pool)


async def about(brief: dict, direction: str) -> list[str]:
    """Fresh lines on one subject (a carousel the client asked for), filtered and judged like the rest."""
    bare = context(brief, facts=False) + f"\nWRITE ABOUT: {direction}"
    drafts = await asyncio.gather(*(_pen(bare, brief, f"{direction} - {p[0]}", p[1]) for p in (PENS[0], PENS[1], PENS[3])))
    pool = list({_key(x): x for d in drafts for x in d if good(x, "headline", brief)}.values())
    if not pool:
        return []
    return (await _judge(bare, brief, {"headline": pool})).get("headline") or []


async def best_of(brief: dict, options: list[str], what: str) -> int:
    """Which of a few rewrites to hand back."""
    if len(options) < 2:
        return 0
    ids = await _vote(context(brief), brief, options, what, 1)
    return ids[0] if ids else 0


async def posts(brief: dict, ctx: str, kit: dict, spare: list[str]) -> dict:
    """Everything around the winning headlines. The headline catches, the sub sells plainly, the caption uses a leftover good line."""
    from .kit import CONTENT_TYPES
    shown = "\n".join(f'post{i} ({CONTENT_TYPES[p["type"]][0]}): "{p["headline"]}"' for i, p in enumerate(kit["posts"]))
    data, _ = await llm.complete_json(WRITER, f"""{ctx}
CAMPAIGN LINE: {kit['idea']['line']}

The headlines below are approved - don't change them. Write the rest of each post so it works WITH its headline:
- sub: the line under it, 6-16 words. No joke. Like a good shop sign: says plainly what {brief['brand']} is and what it does about the trouble
  in the headline, with one fact. Use each fact in one post only.
  On a tips post the sub is one genuinely useful tip about the trouble in the headline, using the product.
  On a meme the headline is a friend's chat message and the sub is {brief['brand']} texting back: one short, warm, human reply that makes the
  product the answer (no facts list, no sales talk).
  On the trend post the sub links the trend to {brief['brand']} in one plain line, so a reader who missed the trend still gets the product.
- kicker: what is being sold, 2-4 plain words (like "Neighbourhood dental clinic"). Vary it a little between posts.
- cta: 2-3 plain words, or "" on a meme.
- Follow HOW TO TREAT THE BUYER in every line.
- caption: starts with "#ad ". One good line (use or adapt a LEFTOVER LINE that suits this post; never repeat the headline), then one short
  line that makes people tag or reply, the way a friend would ("Send this to the one who...", "Who else does this?"). No hype, no emojis,
  no facts or prices.
- mark: the one to three most important words of the headline, copied exactly from it.
LEFTOVER LINES: {json.dumps(spare, ensure_ascii=False)}
HEADLINES
{shown}
Return JSON {{"post0": {{"sub": "", "kicker": "", "cta": "", "caption": "", "mark": ""}}, ...}} for every post""", tier="writer")
    return data if isinstance(data, dict) else {}


REEL_DIRECTOR = """You are an award-winning short-film & commercial director crafting a cohesive, cinematic 20-second Instagram Reel.
Think of it as ONE continuous visual story about one real person — NOT a list of headlines, NOT random disconnected scenes, NOT loud ad copy.

Strict Direction Rules:
1. Narrative Unity: Follow ONE protagonist in ONE continuous situation from opening shot to ending resolution. Every beat logically continues the previous shot.
2. Expressive, Human Voiceover ('vo'): Write natural, emotionally felt spoken narration (5-10 words per beat in the brief's language) with real human cadence — contractions, natural pauses ('...' or '—') where a thought turns. Never robotic ad slogans.
3. Exact Dialogue-Caption Sync ('highlight'): Give 1-2 words copied verbatim from 'vo' to emphasize subtly in the subtitle. Never invent a separate unrelated on-screen headline.
4. Filmable Continuous Visuals ('broll' & 'action'): Describe real-world moving shots (human behavior, lighting, motion) that visually match the narration AND stay within the same story world.
5. Emotional Arc ('emotion'): Tag each scene's vocal feeling ('curious' | 'tense' | 'hopeful' | 'relieved' | 'warm') so voice pacing and music energy evolve naturally.

Story Arc (5 cohesive scenes):
1. 'hook' (0-3s): Relatable, intimate opening moment that sparks quiet curiosity ('curious').
2. 'conflict': The friction deepens organically in the same scene/journey ('tense').
3. 'twist_hero': The turning point where the brand/product naturally enters ('hopeful').
4. 'payoff': Emotional relief and tactile experience of using the product smoothly ('relieved').
5. 'tagline': Calm, memorable emotional resolution landing the brand tagline ('warm').

Return JSON:
{
  "storyline": "One clear sentence describing the continuous short-film story arc",
  "scenes": [
    {
      "role": "hook" | "conflict" | "twist_hero" | "payoff" | "tagline",
      "emotion": "curious" | "tense" | "hopeful" | "relieved" | "warm",
      "vo": "Expressive, conversational spoken line (5-10 words, matches visual action, human rhythm)",
      "highlight": "1-2 key words copied exactly from vo to emphasize",
      "action": "Continuous live-action shot in English describing lighting, subject motion, and camera framing",
      "broll": "2 concrete English words for real stock footage of this exact moment (e.g. 'tired commuter', 'person cycling', 'morning coffee', 'mechanic garage', 'happy rider')",
      "camera": "close_up" | "wide" | "pov" | "macro",
      "show": "video" | "product"
    }
  ]
}
"""


def _sync_caption(vo: str, highlight: str = "") -> str:
    """Keep on-screen subtitle identical to spoken narration (preserving exact word sync) with 1-2 key words marked."""
    clean = re.sub(r"\s+", " ", (vo or "").replace("*", "")).strip()
    if not clean:
        return ""
    if highlight:
        marked = _mark(clean, highlight)
        if marked != clean:
            return marked
    words = clean.split()
    if len(words) >= 2:
        last = words[-1]
        punct = last[-1] if last[-1] in ".?!," else ""
        core = last[:-1] if punct else last
        if core:
            return " ".join(words[:-1] + [f"*{core}*{punct}"])
    return clean


async def reels(brief: dict, ctx: str, kit: dict, best: list[str]) -> dict:
    """Directs a cohesive 5-scene short-film Reel with natural calm narration, visual continuity, and exact subtitle sync."""
    line = kit["idea"]["line"]
    user_prompt = f"""{ctx}

CAMPAIGN IDEA: {kit['idea']['name']} - {kit['idea'].get('summary', '')}
BRAND TAGLINE: {line}

Direct a coherent 5-scene short film Reel (~20 seconds).
Keep one protagonist and one continuous story from hook to resolution — NO random jumping scenarios and NO separate headline text. Return JSON."""

    try:
        data, _ = await llm.complete_json(REEL_DIRECTOR, user_prompt, tier="creative")
        if isinstance(data, dict) and isinstance(data.get("scenes"), list) and len(data["scenes"]) >= 4:
            roles = ["hook", "conflict", "twist_hero", "payoff", "tagline"]
            emo_for = {"hook": "curious", "conflict": "tense", "twist_hero": "hopeful", "payoff": "relieved", "tagline": "warm"}
            scenes = []
            for i, s in enumerate(data["scenes"][:6]):
                r = str(s.get("role") or roles[min(i, len(roles) - 1)]).strip().lower()
                emo = str(s.get("emotion") or emo_for.get(r, "warm")).strip().lower()
                sh = str(s.get("show") or "").strip().lower()
                if sh not in ("video", "photo", "product"):
                    sh = "product" if r == "twist_hero" else "video"
                vo_line = re.sub(r"\s+", " ", str(s.get("vo") or s.get("text") or "").replace("*", "")).strip()
                if not vo_line:
                    continue
                cap_line = _sync_caption(vo_line, str(s.get("highlight") or ""))
                scenes.append({
                    "role": r,
                    "emotion": emo,
                    "vo": vo_line,
                    "text": cap_line,
                    "action": str(s.get("action") or f"Cinematic {r} shot for {brief['product']}"),
                    "broll": str(s.get("broll") or brief.get("product") or ""),
                    "camera": str(s.get("camera") or ("wide" if i in (0, 3) else "close_up")),
                    "show": sh
                })
            # Ensure final scene resolves cleanly with the brand tagline
            if len(scenes) >= 3:
                scenes[-1]["role"] = "tagline"
                scenes[-1]["emotion"] = "warm"
                scenes[-1]["vo"] = line
                scenes[-1]["text"] = _sync_caption(line)
                scenes[-1]["show"] = "video" if scenes[-1].get("broll") else "product"
                return {"storyline": str(data.get("storyline") or f"A quiet story showing how {brief['brand']} transforms everyday routine."), "scenes": scenes}
    except Exception as e:
        print("reels_generation_err", e)

    # Cohesive fallback short-film storyboard if LLM offline
    prod = (brief.get("product") or "").strip()
    fallback_scenes = [
        {"role": "hook", "emotion": "curious", "vo": f"Every morning starts before the city even wakes up...", "text": _sync_caption(f"Every morning starts before the city even wakes up...", "even wakes up"), "action": f"Quiet morning light as a person prepares to start their day with {prod or brief['brand']}", "broll": prod, "camera": "wide", "show": "video"},
        {"role": "conflict", "emotion": "tense", "vo": f"Most options look fine—until real life puts them to the test.", "text": _sync_caption("Most options look fine—until real life puts them to the test.", "real life"), "action": f"Close candid moment testing everyday {prod or 'gear'} in natural daylight", "broll": prod, "camera": "close_up", "show": "video"},
        {"role": "twist_hero", "emotion": "hopeful", "vo": f"Until you try {brief['brand']} once, and feel the shift.", "text": _sync_caption(f"Until you try {brief['brand']} once, and feel the shift.", brief["brand"]), "action": f"Warm natural focus on {prod or brief['brand']} in use, steady and grounded", "broll": prod, "camera": "macro", "show": "product"},
        {"role": "payoff", "emotion": "relieved", "vo": "No noise, no second-guessing—just smooth, quiet confidence.", "text": _sync_caption("No noise, no second-guessing—just smooth, quiet confidence.", "smooth, quiet"), "action": f"Smooth everyday motion and quiet relief using {prod or brief['brand']}", "broll": prod, "camera": "wide", "show": "video"},
        {"role": "tagline", "emotion": "warm", "vo": line, "text": _sync_caption(line), "action": f"Calm closing hero focus on {prod or brief['brand']}", "broll": prod, "camera": "close_up", "show": "product"}
    ]
    return {"storyline": f"How {brief['brand']} brings quiet confidence to an ordinary day.", "scenes": fallback_scenes}


def _mark(head: str, words: str) -> str:
    words = str(words or "").strip().strip("*.").strip()
    if words and len(words.split()) <= 4 and len(words.split()) < len(head.split()):
        m = re.search(rf"(?<!\w){re.escape(words)}(?!\w)", head)
        if m:
            return head[:m.start()] + f"*{m[0]}*" + head[m.end():]
    return head


async def write(kit: dict, brief: dict, emit=_quiet) -> tuple[dict, int]:
    """Rewrites the kit's words in the room. Returns (kit, how many good lines there were to choose from); 0 means the room got no answer."""
    from .kit import _screen, invented_numbers
    ctx = context(brief)
    await emit("writers", {"step": "write"})
    best = await lines(brief, ctx, [p["type"] for p in kit["posts"]], emit)
    if not best.get("headline"):
        return kit, 0
    if best.get("tagline"):
        kit["idea"]["line"] = best["tagline"][0]
        kit["idea"]["options"] = best["tagline"][1:4]
    heads = list(best["headline"])
    for p in kit["posts"]:
        own = best.get(p["type"]) or []
        opts = own[:4] if own else [heads.pop(0)] + heads[2:5] if heads else []
        if own:
            best[p["type"]] = own[1:]
        if opts:
            p["headline"], p["options"] = opts[0], opts[1:4]
    kit["lines"] = best["headline"][:12]
    kit["limited"] = llm.dry()
    await emit("writers", {"step": "finish"})
    spare = [x for x in best["headline"] if x not in {p["headline"] for p in kit["posts"]}]
    parts, script = await asyncio.gather(posts(brief, ctx, kit, spare), reels(brief, ctx, kit, best["headline"][:9]))
    for i, p in enumerate(kit["posts"]):
        x = parts.get(f"post{i}") if isinstance(parts.get(f"post{i}"), dict) else {}
        for f in ("sub", "kicker", "cta", "caption"):
            if f in x and (f == "cta" or str(x[f]).strip()):
                v = _text(x[f])
                if f == "sub":  # "Brand texting back: '...'" is a stage direction, not the reply
                    v = re.sub(rf"^\s*{re.escape(brief['brand'])}\s*(texting back|texts back|replies|replying|says)?\s*:\s*", "", v, flags=re.I).strip(" '\"‘’“”")
                if not (invented_numbers(v, brief) or STALE.search(v) or unclaimed(v, brief)):
                    p[f] = v[:40] if f == "kicker" else v
        p["headline"] = _mark(p["headline"], x.get("mark"))
        if p.get("type") == "trend" and (brief.get("trend") or {}).get("term"):
            term = str(brief["trend"]["term"]).strip("# ")
            if language(brief) == "English" and re.search(r"[^\x00-\u024f\u2010-\u2027]", term):
                term = "Trending now"  # a trend named in another script: the headline carries it, the tag stays readable
            p["trend"] = term[:32]  # shown on the design, so people see which trend it rides
        if p["caption"] and not p["caption"].lower().startswith("#ad"):
            p["caption"] = "#ad " + p["caption"]
    line = kit["idea"]["line"]
    if script and isinstance(script, dict) and script.get("scenes"):
        scenes = script["scenes"]
        if script.get("storyline"):
            kit["storyline"] = script["storyline"]
        if scenes:
            scenes[-1]["text"] = _mark(line, line)
            scenes[-1]["vo"] = line
            scenes[-1]["role"] = "tagline"
            scenes[-1]["show"] = "product"
        kit["reel"] = scenes
    elif script and isinstance(script, list) and script:
        if isinstance(script[0], dict):
            kit["reel"] = script
        else:
            n = len(script)
            roles = ["hook", "conflict", "escalation", "twist_hero", "payoff", "tagline"]
            kit["reel"] = [{
                "role": roles[min(i, len(roles) - 1)],
                "vo": x,
                "text": _screen({"vo": x, "text": x}),
                "action": f"Cinematic scene for {brief['product']}",
                "broll": brief.get("product") or "",
                "camera": "close_up",
                "show": "product" if i in (1, n - 2) else "video" if i == 0 else "photo"
            } for i, x in enumerate(script)]
    elif kit.get("reel"):
        kit["reel"][-1].update(vo=line, text=line)
    return kit, sum(len(v) for v in best.values())


async def finish(kit: dict, brief: dict) -> tuple[dict, int]:
    """The last check on the lines around the headlines: only wrong facts, false claims, wrong language and broken grammar are touched."""
    from .kit import _lines, _screen, check_lines
    ls = {k: v.replace("*", "") for k, v in _lines(kit).items() if v and k != "tagline"}
    fixes = await check_lines(ls, brief, f"{kit['idea']['name']} - {kit['idea'].get('summary', '')}", only=("facts", "true", "language", "grammar", "natural"))
    heads = await check_lines({k: v for k, v in ls.items() if k.endswith(".headline")}, brief, kit["idea"]["name"], only=("facts", "true"))
    fixes = {**{k: v for k, v in fixes.items() if not k.endswith(".headline")}, **heads}
    for k, v in ls.items():  # a claim the check missed: the code still catches the plain ones
        if k not in fixes and unclaimed(v, brief):
            alt = [x for x in (kit["posts"][int(k[4:].split(".")[0])].get("options") or []) if not unclaimed(x, brief)] if k.startswith("post") and k.endswith(".headline") else []
            if alt:
                fixes[k] = alt[0].replace("*", "")
    for lid, new in fixes.items():
        if lid.startswith("reel"):
            b = kit["reel"][int(lid[4:])]
            b["vo"], b["text"] = new, _screen({"vo": new, "text": new})
        else:
            i, f = lid[4:].split(".")
            kit["posts"][int(i)][f] = "#ad " + new if f == "caption" and not new.lower().startswith("#ad") else new
    return kit, len(fixes)
