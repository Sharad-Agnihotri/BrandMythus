"""The creative director: one AI call that turns a brief into a campaign kit.

  insight -> one big idea + tagline -> a 15s kinetic reel script -> 4 post creatives + captions
Small free models write far better with a tight framework and worked examples, so both are here."""
import json
import re

from . import llm

SYSTEM = """You are the creative director of the world's best brand-content agency, working for Indian brands.
Your work is simple, sharp and specific. You never write generic ad-speak ("revolutionary", "game-changer",
"elevate", "unleash", "experience the magic"). Every line sounds like something a real person would say or
screenshot and send to a friend.

HOW YOU THINK
1. Insight: a specific, slightly uncomfortable truth about the audience's life that this product fixes.
2. Big idea: one simple thought that dramatises the product's benefit through that insight.
3. Line: the tagline - short (2-6 words), memorable, in the brief's language, ideally with a twist.
4. Every asset (reel, posts, captions) expresses the SAME idea in different ways. Consistency is what makes it a campaign.

EXAMPLES OF THE STANDARD
Brief: instant noodles, ready in 2 minutes, for hostel students.
- insight: "Hostel hunger always hits right after the mess closes."
- big idea: "The 2-minute rescue" - noodles as the hero of every late-night hostel emergency.
- line: "Mess band. Maggi on." (wordplay, Hinglish, instantly gets it)
- reel (spoken + on screen): "11:47 PM." / "Mess: band." / "Canteen: band." / "Pet: fully open." / "Two minutes later..." / "Mess band. Maggi on."
  (good: copy that tells a story. bad: "Student looks hungry", "Phone buzzes" - those are scene descriptions)
Brief: a budgeting app that rounds up spends, for first-jobbers.
- insight: "Salary comes on the 1st. By the 20th it's a rumour."
- big idea: "Save without noticing" - the app quietly saves the change you'd never miss.
- line: "Chhutta jodo. Chill karo."
- post headline: "Your salary called. It wants to stay longer."

THE BAR (famous Indian lines - study why they work, never copy them): "Kuch meetha ho jaaye" (an everyday
moment owned), "Thanda matlab..." (a word redefined), "Utterly Butterly Delicious" (rhythm), "Mazboot jod" (a
product truth turned into a joke). Great lines are short, rhythmic, conversational, and true to the product.

LANGUAGE - this decides whether the work feels real or cheap.
"Hinglish" means how urban Indians actually talk and text, written in Roman letters (never Devanagari). It is NOT English
with Hindi words swapped in, and NOT a word-by-word translation.
- Every line is a complete, natural sentence a real person would say out loud. Keep the verbs. No telegram fragments
  ("Hot water. 30 sec. Sip."), no slogan-speak, no dropped words.
- Use Hindi where a native speaker naturally would - reactions, feelings, everyday phrases (yaar, bas, ekdum, scene,
  ho gaya, chal, matlab, arre, pakka) - and English for the rest. Product words stay English.
- Read every line aloud as a 24-year-old in Delhi or Mumbai texting a friend. If it sounds translated, broken, or like a
  slogan generator, rewrite it - or write that line in simple, natural English. Natural English beats bad Hinglish.
BAD (never write like this)          ->  GOOD
"Phone pe, leak bhago"               ->  "Files tumhare phone mein rehti hain. Leak ka scene hi khatam."
"Boss bhi chai, 30 sec"              ->  "Boss ne chai maangi. Tumne 30 second mein bana di."
"Tapri chai, 30 sec mein"            ->  "Tapri wala swaad, bina office se nikle."
"Sahi data, koi galti nahi"          ->  "Watch jo dikhaye, wahi sach hai. Bas."
"Har record, asli proof"             ->  "Personal best maara? Ab proof bhi hai."

MEANING - every line must say something true and specific about THIS product's benefit or the audience's real moment.
Swap test: if the line still works with a competitor's name in it, it is generic - rewrite it. No filler lines.

RULES: specific to THIS product and audience; no religion, caste, bodies, skin colour, regions, politics, real
celebrities; no "No.1"/"best" claims; paid posts start with #ad. Output strict JSON only, no commentary."""


# what each content type means, so the writer makes the post the client actually asked for
CONTENT_TYPES = {
    "product": ("Product showcase", "the product is the hero: what it is, the one benefit that matters, shown clearly", "product"),
    "meme": ("Meme / relatable", "a relatable everyday situation the audience laughs at and sends to a friend, the product is the punchline", "chat"),
    "tips": ("Tips & how-to", "one genuinely useful tip or mini how-to from the brand's world, the product fits naturally", "point"),
    "story": ("Customer story", "a short story or quote of how someone uses it - ONLY a real review if one is given, otherwise a clearly typical moment, never a fake named customer", "quote"),
    "offer": ("Offer / launch", "the real current offer or launch news, stated plainly with a clear action - only if an offer is given", "cta"),
    "bts": ("Behind the scenes", "how it is made, the team, or the care behind it - only facts the brand gave", "point"),
    "festive": ("Festive / moment", "ties the product to an upcoming festival or cultural moment without forcing it", "cover"),
}
DEFAULT_TYPES = ["product", "meme", "tips", "story"]


def _level(v, low: str, high: str) -> str:
    try:
        v = int(v)
    except (TypeError, ValueError):
        return ""
    return f"very {low}" if v < 25 else low if v < 45 else "balanced" if v <= 55 else high if v <= 75 else f"very {high}"


def profile(brief: dict) -> str:
    """The client's own words about their brand: the only source of facts the writers may use."""
    rows = [
        ("Price", brief.get("price")), ("Real proof (reviews, numbers, awards)", brief.get("proof")),
        ("Current offer", brief.get("offer")), ("Humour", _level(brief.get("humour"), "serious", "funny")),
        ("Positioning", _level(brief.get("premium"), "mass-market", "premium")),
        ("Words/ideas they always use", brief.get("always")), ("Never say or show", brief.get("never")),
        ("Brands/accounts they admire", brief.get("inspiration")),
    ]
    lines = [f"{k}: {v}" for k, v in rows if v]
    out = ("CLIENT PROFILE (their own words)\n" + "\n".join(lines)) if lines else ""
    return (confirmed(brief) + "\n" + out).strip()


FACTS_RULE = """FACTS RULE (strict): every claim, number, price, offer, award, review or result must come from the BRIEF,
CLIENT PROFILE, website or BRAND FACTS. If it is not there, do not say it - no invented percentages, "No.1", "clinically
proven", fake customers, fake reviews or fake prices. Make lines vivid with real situations instead of made-up stats."""


UNDERSTAND = """You are the account planner at a creative agency. A client just filled in a brief. Before anyone writes a word,
you read it carefully and write back what you understood, so the client can confirm or correct it.
- Read exactly what they wrote. Do not upgrade, generalise or guess: if they wrote "masala chai premix sachets", it is
  premix sachets, not "a tea brand" or "a cafe".
- "facts" lists ONLY claims the client actually stated (or the website states), close to their words: prices, ratings,
  numbers, features, results. NOT the brand name, product name, audience or tone - those have their own fields.
- If something important is unclear or contradictory, ask about it in "unclear" (max 2 short questions). Otherwise [].
- "hooks": from the TRENDS list, keep only items that genuinely relate to this product and audience. Usually none fit -
  return [] then. Never keep news, celebrities, sports scores, weather or loans unless the product is about that.
Strict JSON only."""


async def understand(brief: dict, site: dict | None = None, trends: list[str] | None = None) -> dict:
    """Groq reads the whole brief once; every later step works from this reading (after the client confirms it)."""
    web = f"WEBSITE: {site.get('title')} - {site.get('description')}\n{site.get('text', '')[:3000]}" if site and site.get("ok") else ""
    types = content_types(brief)
    fields = {k: brief.get(k) for k in ("brand", "product", "truth", "audience", "price", "proof", "offer", "tone", "language", "humour",
                                         "premium", "always", "never", "inspiration", "photo_mode") if brief.get(k) not in (None, "", [])}
    data, _ = await llm.complete_json(UNDERSTAND, f"""THE CLIENT'S BRIEF (their exact words): {json.dumps(fields, ensure_ascii=False)}
POSTS THEY WANT: {json.dumps([CONTENT_TYPES[t][0] for t in types])}
{web}
TRENDS (most are unrelated): {json.dumps((trends or [])[:12], ensure_ascii=False)}
Return {{"product": "exactly what they sell, one plain sentence",
"buyer": "who buys it and the real moment they need it, one sentence",
"why_buy": "the main reason people choose it, in plain words",
"facts": ["one claim per item - a price, rating, number, feature or result the client stated"],
"offer": "the current offer in their words, or empty",
"tone": "how the brand should sound, from their vibe, sliders and language, one line",
"avoid": ["things they said never to say or show, plus category cliches to skip"],
"post_plan": [{{"type": "one of {json.dumps(types)}", "angle": "what this post will say, one line, using only their facts"}}],
"hooks": [], "unclear": []}}""", tier="creative")
    if not isinstance(data, dict):
        return {}
    plan = [x for x in (data.get("post_plan") or []) if isinstance(x, dict) and x.get("angle")]
    return {"product": str(data.get("product") or brief.get("product", "")), "buyer": str(data.get("buyer") or ""),
            "why_buy": str(data.get("why_buy") or brief.get("truth", "")),
            "facts": [str(f) for f in (data.get("facts") or []) if str(f).strip()][:10], "offer": str(data.get("offer") or ""),
            "tone": str(data.get("tone") or ""), "avoid": [str(a) for a in (data.get("avoid") or [])][:8],
            "post_plan": [{"type": x.get("type") if x.get("type") in CONTENT_TYPES else types[i % len(types)], "angle": str(x["angle"])}
                          for i, x in enumerate(plan[:4])],
            "hooks": [str(h) for h in (data.get("hooks") or []) if str(h) in (trends or [])][:3],
            "unclear": [str(q) for q in (data.get("unclear") or [])][:2]}


def understand_from_answers(brief: dict) -> dict:
    """No AI planner available: play back exactly what the client typed, so they can check it and carry on."""
    import re
    facts = [x.strip() for x in re.split(r"[\n;·•|]+|,\s(?=\d)", " ; ".join(filter(None, [brief.get("truth"), brief.get("proof"), brief.get("price")]))) if x.strip()]
    tone = ", ".join(brief.get("tone") or []) or "relatable"
    return {"product": brief.get("product", ""), "buyer": brief.get("audience", ""), "why_buy": brief.get("truth", ""),
            "facts": facts[:10], "offer": brief.get("offer", ""), "tone": f"{tone}, in {brief.get('language', 'Hinglish')}",
            "avoid": [x.strip() for x in str(brief.get("never") or "").split(",") if x.strip()],
            "post_plan": [{"type": t, "angle": f"{CONTENT_TYPES[t][0]} about {brief.get('product', 'the product')}"} for t in content_types(brief)],
            "hooks": [], "unclear": [], "fallback": True}


def confirmed(brief: dict) -> str:
    """The reading the client confirmed: the single source of truth for every writer."""
    u = brief.get("understood") or {}
    if not u:
        return ""
    rows = [("What they sell", u.get("product")), ("Who buys it", u.get("buyer")), ("Why they buy", u.get("why_buy")),
            ("Facts you may use (and ONLY these)", "; ".join(u.get("facts") or []) or "none given - use no numbers or claims"),
            ("Current offer", u.get("offer") or "none - do not mention offers"), ("Tone", u.get("tone")),
            ("Avoid", "; ".join(u.get("avoid") or [])),
            ("Post plan (follow it, in this order)", " | ".join(f"{x['type']}: {x['angle']}" for x in u.get("post_plan") or [])),
            ("Client's answers", brief.get("clarify"))]
    return "CONFIRMED BY THE CLIENT - this is what the brief means. Follow it exactly.\n" + "\n".join(f"{k}: {v}" for k, v in rows if v)


def content_types(brief: dict) -> list[str]:
    plan = [x.get("type") for x in ((brief.get("understood") or {}).get("post_plan") or []) if x.get("type") in CONTENT_TYPES]
    if plan:
        return plan[:4]
    picked = [t for t in (brief.get("content_types") or []) if t in CONTENT_TYPES]
    if not brief.get("offer"):
        picked = [t for t in picked if t != "offer"] or picked
    return (picked or DEFAULT_TYPES)[:4] if len(picked) >= 1 else DEFAULT_TYPES


def prompt(brief: dict, trends: list[str]) -> str:
    lang = brief["language"]
    post_spec = "\n".join(f"   - {t}: {CONTENT_TYPES[t][0]} - {CONTENT_TYPES[t][1]}" for t in content_types(brief))
    return f"""BRIEF
Brand: {brief['brand']}
Product: {brief['product']}
Best thing about it: {brief['truth']}
Audience: {brief['audience']}
Tone: {', '.join(brief.get('tone') or ['funny'])}
{profile(brief)}
{FACTS_RULE}
Language for every on-screen line, voiceover, headline and caption: {lang}{" (Roman letters only, no Devanagari)" if lang.lower() == "hinglish" else ""}
Optional topical hooks (use only if one fits naturally): {json.dumps(trends[:6], ensure_ascii=False)}
{f"The client picked this direction - build the whole kit on it: {brief['direction']}" if brief.get('direction') else ""}

Write the campaign kit. Keep it tight - short lines, no padding. Return JSON exactly like this:
{{
 "brand": {{"one_liner": "what the brand is, in one plain sentence",
            "insight": "the audience insight, one sentence",
            "colors": ["#hex primary (bold, fits the category)", "#hex dark", "#hex light"],
            "voice": "three words for the brand's voice"}},
 "idea": {{"name": "campaign name, 2-4 words", "line": "tagline, 2-6 words, in {lang}",
           "summary": "the big idea in one plain sentence",
           "why": "why this will work for the brand, one sentence"}},
 "alternatives": [{{"name": "...", "line": "...", "summary": "..."}}, {{"name": "...", "line": "...", "summary": "..."}}],
 "reel": [ {{"vo": "the spoken line: ONE complete, natural sentence (5-12 words) in {lang}, like a friend telling the story. It is also shown on screen, so NEVER describe the scene", "show": "type" or "photo"}} ]
         (6-7 beats that read as ONE little story a friend tells: beats 1-2 a specific, relatable moment from the buyer's day;
          3-4 it gets worse or funnier (a twist, a real joke); 5 the product fixes it, naming its real benefit; the last beat
          lands the tagline. Every beat is a full sentence that makes sense on its own and moves the story forward.
          Mark "photo" only on the 1-2 beats where the product appears; all others are "type"),
 "photo": "an English prompt for ONE premium photo used across the campaign: a candid moment from the idea with the product clearly visible and in use (not a posed portrait), the specific setting, the light, the mood. No text, no labels, no logos.",
 "posts": [ one post per content type below, in this order:
{post_spec}
   each post: {{"type": "the content type key", "kicker": "2-4 word small line on top (a real detail, never a label like 'Hook')",
               "headline": "the big text: a complete thought, 4-11 words, in {lang}, about this product's real benefit; wrap the 1-2 key words in *asterisks*",
               "sub": "one natural supporting sentence, max 18 words, with a real fact if there is one (for a meme: the punchline / brand reply)",
               "cta": "2-3 words or empty", "caption": "#ad ... 1-3 short lines in {lang}", "photo": "product" or "scene" or "none"}}
 ],
 "hashtags": ["3-5 relevant tags without spaces"]
}}"""


def _screen(b: dict) -> str:
    vo = str(b.get("vo") or "").strip()
    if vo and len(vo.split()) <= 13:
        return vo
    return str(b.get("text") or vo)


def _hex(c: str, default: str) -> str:
    c = str(c or "").strip()
    return c if re.fullmatch(r"#[0-9a-fA-F]{6}", c) else default


def _mix(c: str, target: tuple, t: float) -> str:
    r, g, b = (int(c[i:i + 2], 16) for i in (1, 3, 5))
    return "#{:02X}{:02X}{:02X}".format(*(round(v + (tv - v) * t) for v, tv in zip((r, g, b), target)))


def _lum(c: str) -> float:
    r, g, b = (int(c[i:i + 2], 16) / 255 for i in (1, 3, 5))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def palette(cols: list) -> list[str]:
    """Models often return three similar colours; force a usable primary / near-black / near-white set."""
    p = _hex(cols[0] if cols else "", "#D0643A")
    d = _hex(cols[1] if len(cols) > 1 else "", "#14110E")
    l = _hex(cols[2] if len(cols) > 2 else "", "#F3EBDD")
    while _lum(d) > 0.12:
        d = _mix(d, (12, 10, 9), 0.35)
    while _lum(l) < 0.85:
        l = _mix(l, (250, 246, 238), 0.35)
    return [p, d, l]


def clean(data: dict, brief: dict) -> dict | None:
    """Validate and normalise whatever the model returned; None if it is unusable."""
    if not isinstance(data, dict):
        return None
    idea = data.get("idea") if isinstance(data.get("idea"), dict) else {}
    reel = [b for b in (data.get("reel") or []) if isinstance(b, dict) and (b.get("text") or b.get("vo"))]
    posts = [p for p in (data.get("posts") or []) if isinstance(p, dict) and p.get("headline")]
    if not idea.get("line") or len(reel) < 3 or len(posts) < 2:
        return None
    brand = data.get("brand") if isinstance(data.get("brand"), dict) else {}
    cols = brand.get("colors") if isinstance(brand.get("colors"), list) else []
    layouts = ["poster", "bold", "chat", "story"]
    types = content_types(brief)
    legacy = {"product": "bold", "meme": "chat", "offer": "poster", "story": "story"}
    for i, p in enumerate(posts[:4]):
        t = p.get("type") if p.get("type") in CONTENT_TYPES else types[i % len(types)]
        p["type"] = t
        p["kind"] = CONTENT_TYPES[t][2]
        p["kicker"] = str(p.get("kicker") or "")[:40]
        p["photo"] = p.get("photo") if p.get("photo") in ("product", "scene", "none") else ("product" if t == "product" else "scene")
        p["layout"] = p.get("layout") if p.get("layout") in layouts else legacy.get(t, layouts[i])
        p["caption"] = str(p.get("caption") or "")
        if p["caption"] and not p["caption"].lstrip().lower().startswith("#ad"):
            p["caption"] = "#ad " + p["caption"]
    # a good reel is mostly bold type; the photo lands at most twice (mid-story and at the payoff)
    reel = reel[:8]
    line = str(idea.get("line") or "").strip()
    if line and (str(reel[-1].get("vo") or reel[-1].get("text") or "").strip().rstrip(".!").lower() != line.rstrip(".!").lower()):
        reel.append({"vo": line, "text": line, "show": "type"})  # the story always ends on the campaign line
    photo_idx = [i for i, b in enumerate(reel) if b.get("show") == "photo"]
    keep = {photo_idx[-1]} if photo_idx else {len(reel) - 1}
    mids = [i for i in photo_idx if 0 < i < len(reel) - 2]
    if mids:
        keep.add(mids[0])
    for i, b in enumerate(reel):
        b["show"] = "photo" if i in keep else "type"
    return {
        "brand": {"one_liner": str(brand.get("one_liner", "")), "insight": str(brand.get("insight", "")),
                  "voice": ", ".join(map(str, brand["voice"])) if isinstance(brand.get("voice"), list) else str(brand.get("voice", "")),
                  "colors": palette([brief["color"]] + cols[1:] if brief.get("color") else cols)},
        "idea": {"name": str(idea.get("name") or brief["brand"]), "line": str(idea["line"]), "summary": str(idea.get("summary", "")),
                 "why": str(idea.get("why", ""))},
        "alternatives": [a for a in (data.get("alternatives") or []) if isinstance(a, dict) and a.get("name")][:2],
        # on-screen words = spoken words (Reels-style synced captions); fall back to "text" only if there is no voice line
        "reel": [{"text": _screen(b), "vo": str(b.get("vo") or b.get("text") or ""), "show": b["show"]} for b in reel],
        "photo": str(data.get("photo") or f"premium lifestyle photo of {brief['product']} in use"),
        "posts": posts[:4],
        "hashtags": [("#" + str(h).lstrip("#")).replace(" ", "") for h in (data.get("hashtags") or [])][:5],
    }


def fallback(brief: dict) -> dict:
    """No AI available: a clean, honest kit built from the brief itself."""
    b, t, a = brief["brand"], brief["truth"], brief["audience"]
    line = f"{b}. {t[0].upper() + t[1:]}."
    return {
        "brand": {"one_liner": f"{b} - {brief['product']} for {a}.", "insight": f"{a[0].upper() + a[1:]} don't have time to waste.",
                  "voice": "simple, warm, confident", "colors": ["#D0643A", "#14110E", "#F3EBDD"]},
        "idea": {"name": "The obvious choice", "line": f"Simply {b}.", "summary": f"Show how {b} {t}.", "why": "It puts the product's best benefit first."},
        "alternatives": [],
        "reel": [{"text": "Every day.", "vo": "Every day.", "show": "type"}, {"text": "Same problem.", "vo": "Same problem.", "show": "type"},
                 {"text": f"Meet {b}.", "vo": f"Meet {b}.", "show": "photo"}, {"text": " ".join(t.split()[:6]), "vo": f"It {t}.", "show": "type"},
                 {"text": f"Simply {b}.", "vo": f"Simply {b}.", "show": "photo"}],
        "photo": f"premium product photo of {brief['product']} in a real, warm setting, natural light",
        "posts": [{"layout": "poster", "headline": f"Simply {b}.", "sub": line, "cta": "Try it", "caption": f"#ad {line}"},
                  {"layout": "bold", "headline": t, "sub": f"Made for {a}.", "cta": "Shop now", "caption": f"#ad {line}"},
                  {"layout": "chat", "headline": "Is there an easier way?", "sub": f"Yes. {b}.", "cta": "", "caption": f"#ad {line}"},
                  {"layout": "story", "headline": f"Meet {b}.", "sub": t, "cta": "Swipe up", "caption": f"#ad {line}"}],
        "hashtags": ["#" + re.sub(r"\W+", "", b)],
    }


EDITOR = """You are the copy chief of the best agency in India, and a native Hinglish speaker. A creative director wrote this
campaign kit. Check EVERY line (tagline, each reel beat, each post headline, sub and caption) against three tests:
1. NATURAL: would a 24-year-old in Delhi or Mumbai actually say or text this? Complete grammar, verbs kept, Hindi only
   where a native speaker would use it, never word-by-word translation, never a telegram fragment. If unsure, use natural English.
2. MEANING: does it say something true and specific about THIS product's benefit or the buyer's real moment? Swap test:
   if it still works for a competitor, it fails.
3. IDEA: does it express the campaign's one big idea, with some wit or warmth - not a product spec sheet? At least two
   lines across the kit must carry a genuine joke or twist a reader would screenshot.
Rewrite every line that fails any test. Keep lines that pass. Never add a number, price, rating, award or claim that is not
in the BRIEF - remove any that are. The tagline stays 2-6 words but must be a natural phrase people would repeat.
Keep the same JSON keys and structure, the same number of reel beats and posts, and each post's "type", "kind" and "photo".
Return ONLY the improved JSON."""


async def polish(draft: dict, brief: dict) -> dict | None:
    user = f"BRIEF: {json.dumps(brief, ensure_ascii=False)}\n\nDRAFT KIT:\n{json.dumps(draft, ensure_ascii=False)}"
    data, _ = await llm.complete_json(EDITOR, user, providers=llm.available())
    if not data:
        return None
    merged = {**draft, **{k: v for k, v in data.items() if v}}
    merged["brand"] = {**draft["brand"], **(data.get("brand") if isinstance(data.get("brand"), dict) else {})}
    merged["brand"]["colors"] = draft["brand"]["colors"]  # the editor never touches the palette
    merged["photo"] = draft["photo"]
    if isinstance(merged.get("posts"), list):  # the copy chief rewrites words, never the post plan
        for new, old in zip(merged["posts"], draft["posts"]):
            if isinstance(new, dict):
                new.update({k: old[k] for k in ("type", "kind", "photo") if k in old})
    return clean(merged, brief)


async def create(brief: dict, trends: list[str], on_draft=None) -> tuple[dict, bool]:
    """Creative director drafts, copy chief edits. Returns (kit, used_ai).
    on_draft(kit) is awaited between the two passes (production starts the photo shoot there)."""
    if llm.available():
        data, _ = await llm.complete_json(SYSTEM, prompt(brief, trends), providers=llm.available())
        draft = clean(data, brief) if data else None
        if draft:
            if on_draft:
                await on_draft(draft)
            edited = await polish(draft, brief)
            kit, _ = await review(edited or draft, brief)
            return kit, True
    kit = fallback(brief)
    if on_draft:
        await on_draft(kit)
    return kit, False


# ====================================================================== the full agency process (fast AI)
RESEARCH = """You are the strategy lead of a top Indian brand agency. From the brief and (if given) the brand's own website
text, write a short, factual brand read. Only state what the website/brief supports or what is common knowledge about
the category. Output strict JSON only."""

ROUTES = """You are the executive creative director of the world's best Indian ad agency. Write three genuinely different
creative routes for this brand - different insights, different tones, different executions - not three versions of one
thought. Each must be specific to this product; if a route could run for any brand in the category, kill it.
Use the language rules: Hinglish in Roman letters, common words only. Output strict JSON only."""

JUDGE = """You are the executive creative director deciding which route the agency presents to the client. Judge like
an award jury and a CMO at once: is it surprising, true to the product, simple enough to get in 2 seconds, shareable,
and safe for the brand? Pick one. Be decisive. Output strict JSON only."""


async def research(brief: dict, site: dict) -> dict:
    web = f"WEBSITE ({site.get('url')}):\nTitle: {site.get('title')}\nDescription: {site.get('description')}\n{site.get('text', '')[:5000]}" \
        if site.get("ok") else "No website given."
    data, _ = await llm.complete_json(RESEARCH, f"""BRIEF: {json.dumps({k: brief.get(k) for k in ('brand', 'product', 'truth', 'audience')}, ensure_ascii=False)}
{profile(brief)}
{web}
Return {{"what_they_sell": "one sentence", "products": ["up to 4 specific products or offers"], "proof": ["facts, numbers, claims from the site"],
"tone_today": "how the brand currently talks, 6 words", "audience": "who really buys this and their daily reality, one sentence",
"competitors": ["2-3 real competitor brands in India"], "category_cliches": ["what every brand in this category says - to avoid"],
"opportunity": "the gap this brand can own, one sentence"}}""", providers=llm.keyed(), tier="analysis")
    return data if isinstance(data, dict) else {}


async def routes(brief: dict, facts: dict, trends: list[str]) -> list[dict]:
    data, _ = await llm.complete_json(SYSTEM + "\n\n" + ROUTES, f"""BRIEF: {json.dumps({k: brief.get(k) for k in ('brand', 'product', 'truth', 'audience', 'tone', 'language')}, ensure_ascii=False)}
{profile(brief)}
{FACTS_RULE}
BRAND READ: {json.dumps(facts, ensure_ascii=False)}
TRENDING (optional fuel): {json.dumps(trends[:6], ensure_ascii=False)}
Return {{"routes": [{{"name": "2-4 words", "insight": "the human truth, one sentence", "idea": "the idea in one sentence",
"line": "tagline 2-6 words in {brief['language']}", "example": "one example ad moment that brings it to life, one sentence",
"tone": "3 words"}}] (exactly 3)}}""", providers=llm.keyed())
    rs = data.get("routes") if isinstance(data, dict) else None
    return [r for r in (rs or []) if isinstance(r, dict) and r.get("name") and r.get("line")][:3]


async def choose(brief: dict, facts: dict, rs: list[dict]) -> dict:
    data, _ = await llm.complete_json(JUDGE, f"""BRIEF: {json.dumps({k: brief.get(k) for k in ('brand', 'product', 'truth', 'audience')}, ensure_ascii=False)}
{confirmed(brief)}
Pick the route that best fits what the client confirmed - not just the cleverest one.
BRAND READ: {json.dumps(facts, ensure_ascii=False)}
ROUTES: {json.dumps(rs, ensure_ascii=False)}
Return {{"pick": <0-{len(rs) - 1}>, "why": "two plain sentences a client would understand", "make_it_better": "one specific note for the writers"}}""",
                                      providers=llm.keyed(), tier="analysis")
    if not isinstance(data, dict):
        return {"pick": 0, "why": "", "make_it_better": ""}
    try:
        data["pick"] = max(0, min(len(rs) - 1, int(data.get("pick", 0))))
    except (TypeError, ValueError):
        data["pick"] = 0
    return data


async def create_pro(brief: dict, trends: list[str], site: dict, emit, on_draft=None) -> tuple[dict, bool]:
    """research -> 3 routes -> ECD picks -> full kit on the chosen route -> copy chief polish."""
    facts = await research(brief, site)
    await emit("research", {"facts": facts, "site": bool(site.get("ok"))})
    rs = await routes(brief, facts, trends)
    if not rs:
        return await create(brief, trends, on_draft)
    await emit("routes", {"routes": rs})
    verdict = await choose(brief, facts, rs)
    chosen = rs[verdict["pick"]]
    await emit("chosen", {"index": verdict["pick"], "route": chosen, "why": verdict.get("why", "")})
    direction = (f"{chosen['name']} - insight: {chosen.get('insight', '')} - idea: {chosen.get('idea', '')} - line: {chosen['line']}"
                 f" - example: {chosen.get('example', '')}. Director's note: {verdict.get('make_it_better', '')}")
    facts_txt = json.dumps({k: facts.get(k) for k in ("what_they_sell", "products", "proof", "audience", "category_cliches", "opportunity")}, ensure_ascii=False)
    b2 = {**brief, "direction": direction}
    data, _ = await llm.complete_json(SYSTEM, prompt(b2, trends) + f"\n\nBRAND FACTS (use them, avoid the cliches): {facts_txt}", providers=llm.keyed())
    draft = clean(data, brief) if data else None
    if not draft:
        return await create(brief, trends, on_draft)
    draft["idea"]["why"] = verdict.get("why") or draft["idea"].get("why", "")
    draft["alternatives"] = [{"name": r["name"], "line": r["line"], "summary": r.get("idea", "")} for i, r in enumerate(rs) if i != verdict["pick"]]
    if on_draft:
        await on_draft(draft)
    edited = await polish(draft, brief)
    kit = edited or draft
    kit, fixed = await review(kit, brief)
    await emit("reviewed", {"fixed": len(fixed)})
    kit["research"] = facts
    kit["alternatives"] = draft["alternatives"]
    kit["idea"]["why"] = draft["idea"]["why"]
    return kit, True


# ====================================================================== line-by-line review
REVIEW = """You are a native Hinglish-speaking copy editor and fact checker at India's best agency. You get every line of a
campaign, one per id. Judge EACH line on its own:
- GRAMMAR: a complete, correct sentence in natural Hinglish or English. Broken grammar, missing verbs, word salad or
  telegram fragments ("Canteen? Bhaag. Time nahi.") fail.
- NATURAL: a 24-year-old in Delhi or Mumbai would really say or text it. Word-by-word translation fails. Forced Hindi fails.
- MEANING: it says something specific and true about THIS product or the buyer's moment, and fits the campaign idea.
- FACTS: no number, price, rating, percentage, award, feature, review or named person that is not in FACTS ALLOWED.
  Invented testimonials fail - any quote credited to a customer, "users say", "freelancers kehte hain", "Mohan says" -
  unless that exact review is in FACTS ALLOWED. Invented features or capabilities fail.
- FRESH: if several lines lean on the same phrase (e.g. "30 sec" in every line), keep it in the best one or two and
  rewrite the others to say something new.
For every line that fails, write a fix that keeps the line's job and length budget and passes all four tests.
If a line passes, set "fix" to "". Strict JSON only."""


def _lines(kit: dict) -> dict:
    out = {"tagline": kit["idea"]["line"]}
    for i, b in enumerate(kit.get("reel", [])):
        out[f"reel{i}"] = b.get("vo") or b.get("text", "")
    for i, p in enumerate(kit.get("posts", [])):
        out[f"post{i}.headline"] = p.get("headline", "")
        if p.get("sub"):
            out[f"post{i}.sub"] = p["sub"]
        if p.get("caption"):
            out[f"post{i}.caption"] = p["caption"]
    return out


async def review(kit: dict, brief: dict) -> tuple[dict, list]:
    """Every line checked on its own for grammar, natural speech, brand meaning and invented facts; failures rewritten."""
    lines = _lines(kit)
    u = brief.get("understood") or {}
    allowed = u.get("facts") or [x for x in (brief.get("truth"), brief.get("proof"), brief.get("price"), brief.get("offer")) if x]
    data, _ = await llm.complete_json(REVIEW, f"""PRODUCT: {u.get('product') or brief.get('product')}
CAMPAIGN IDEA: {kit['idea']['name']} - {kit['idea'].get('summary', '')}
LANGUAGE: {brief.get('language', 'Hinglish')}
FACTS ALLOWED: {json.dumps(allowed, ensure_ascii=False)}
CURRENT OFFER: {u.get('offer') or brief.get('offer') or 'none'}
LINES: {json.dumps(lines, ensure_ascii=False)}
Return {{"lines": [{{"id": "...", "ok": true or false, "problem": "short reason or empty", "fix": "the rewritten line or empty"}}]}}""",
                                      tier="review")
    if not data:  # Groq's per-minute budget ran out after the writers: wait for it rather than skip the check
        import asyncio
        await asyncio.sleep(20)
        data, _ = await llm.complete_json(REVIEW, f"""PRODUCT: {u.get('product') or brief.get('product')}
LANGUAGE: {brief.get('language', 'Hinglish')}
FACTS ALLOWED: {json.dumps(allowed, ensure_ascii=False)}
LINES: {json.dumps(lines, ensure_ascii=False)}
Return {{"lines": [{{"id": "...", "ok": true or false, "problem": "short reason or empty", "fix": "the rewritten line or empty"}}]}}""",
                                          tier="review")
    fixes = [x for x in ((data or {}).get("lines") or []) if isinstance(x, dict) and x.get("id") in lines and not x.get("ok") and str(x.get("fix") or "").strip()]
    for f in fixes:
        lid, new = f["id"], str(f["fix"]).strip()
        if lid == "tagline":
            kit["idea"]["line"] = new
        elif lid.startswith("reel"):
            b = kit["reel"][int(lid[4:])]
            b["vo"] = new
            b["text"] = _screen({"vo": new, "text": new})
        else:
            i, field = lid[4:].split(".")
            kit["posts"][int(i)][field] = ("#ad " + new if field == "caption" and not new.lower().startswith("#ad") else new)
    return kit, [{"id": f["id"], "problem": f.get("problem", ""), "before": lines[f["id"]], "after": f["fix"]} for f in fixes]


# ====================================================================== revisions (chat with the creative director)
REVISE = """You are the creative director on this account. The client has feedback on the campaign. Make exactly the
change they ask for - no more, no less - while keeping the campaign one consistent idea and keeping every rule
(Hinglish in Roman letters, no cliches, #ad on captions, no religion/caste/body/region/politics jokes).
Return JSON: {"reply": "one or two warm, confident sentences to the client saying what you changed",
"kit": <the full updated kit, same structure and keys>}"""


async def revise(kit: dict, brief: dict, message: str) -> tuple[dict | None, str]:
    slim = {k: kit[k] for k in ("brand", "idea", "alternatives", "reel", "photo", "posts", "hashtags") if k in kit}
    data, _ = await llm.complete_json(REVISE, f"BRIEF: {json.dumps({k: brief.get(k) for k in ('brand', 'product', 'truth', 'audience', 'language')}, ensure_ascii=False)}\n{profile(brief)}\n{FACTS_RULE}\n"
                                      f"CURRENT KIT: {json.dumps(slim, ensure_ascii=False)}\n\nCLIENT FEEDBACK: {message}",
                                      providers=llm.available())
    if not isinstance(data, dict) or not isinstance(data.get("kit"), dict):
        return None, ""
    new = data["kit"]
    merged = {**slim, **{k: v for k, v in new.items() if v}}
    if isinstance(new.get("brand"), dict):
        merged["brand"] = {**slim["brand"], **new["brand"]}
    out = clean(merged, brief)
    if out:
        out["research"] = kit.get("research", {})
        if not out.get("alternatives"):
            out["alternatives"] = kit.get("alternatives", [])
    return out, str(data.get("reply") or "Done - here's the new version.")
