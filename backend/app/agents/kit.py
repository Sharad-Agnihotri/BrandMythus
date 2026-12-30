"""The creative director: one AI call that turns a brief into a campaign kit.

  insight -> one big idea + tagline -> a 15s kinetic reel script -> 4 post creatives + captions
Small free models write far better with a tight framework and worked examples, so both are here."""
import json
import re

from ..lang import language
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
- line: "Kitchen's closed. We're not." (a twist, instantly gets it)
- storyline: "A desperate midnight hunt for food through a pitch-black hostel corridor turns into an effortless 2-minute triumph."
- reel beats:
  1. role: "hook", vo: "11:47 PM. Every light in the hostel is off.", text: "*11:47 PM*. Silence.", action: "Student walking down dimly lit hostel corridor, rummaging through empty pantry", broll: "dark hallway night", camera: "pov", show: "video"
  2. role: "conflict", vo: "The mess is locked. The canteen is shut.", text: "Mess shut. *Canteen shut*.", action: "Padlock on hostel kitchen door, clock ticking", broll: "locked kitchen door", camera: "close_up", show: "photo"
  3. role: "escalation", vo: "Your stomach is making sounds that violate hostel rules.", text: "Stomach *screaming*.", action: "Despairing student staring blankly into an empty mini fridge", broll: "empty fridge night", camera: "pov", show: "photo"
  4. role: "twist_hero", vo: "Then you remember the secret drawer stash.", text: "The *secret stash*.", action: "Drawer pulls open revealing pack of instant noodles like hidden gold", broll: "drawer stash noodles", camera: "macro", show: "product"
  5. role: "payoff", vo: "Two minutes of boiling water later, you are eating like royalty.", text: "*Two minutes* later.", action: "Steaming hot noodles lifted with fork, steam rising in warm light", broll: "steaming hot noodles", camera: "close_up", show: "video"
  6. role: "tagline", vo: "Kitchen's closed. We're not.", text: "Kitchen's closed. *We're not*.", action: "Satisfied student smiling warmly with the steaming bowl and pack", broll: "eating happily smiling", camera: "medium", show: "product"
Brief: a budgeting app that rounds up spends, for first-jobbers.
- insight: "Salary comes on the 1st. By the 20th it's a rumour."
- big idea: "Save without noticing" - the app quietly saves the change you'd never miss.
- line: "Keep the change. Literally."
- post headline: "Your salary called. It wants to stay longer."

THE BAR (famous lines - study why they work, never copy them): "Have a break, have a KitKat" (an everyday moment
owned), "Utterly Butterly Delicious" (rhythm), "Think different" (two plain words, a whole attitude), "Your salary called"
(a feeling turned into a joke). Great lines are short, rhythmic, conversational, and true to the product.

LANGUAGE - this decides whether the work feels real or cheap.
Write in clear, natural, modern English - the way a sharp 25-year-old in Bengaluru or Mumbai actually talks and texts.
(If the brief asks for another language, write naturally in that language and its own script, by the same rules.)
- Every line is a complete, natural sentence a real person would say out loud. Keep the verbs. No telegram fragments
  ("Hot water. 30 sec. Sip."), no dropped words.
- No ad-speak. Never use: unleash, elevate, revolutionise, game-changer, next level, say goodbye to, introducing, look no
  further, experience the, indulge, embark, journey, vibes, slay, bestie, goals, "taste the difference", "like never before",
  pun on the brand name, or exclamation marks on every line. These are what make copy sound cringe.
- Plain beats clever. A specific everyday detail (the 4 PM slump, the group chat, the mess closing at 10) beats any adjective.
- Humour comes from an honest observation, not from slang. Dry, confident, a little self-aware.
- Every comparison must be literally true. Never say something costs less than a chai, a coffee or a samosa unless it does.
- Read every line aloud. If it sounds like a brochure, a LinkedIn post or a translated sentence, rewrite it.
BAD (never write like this)                     ->  GOOD
"Unleash the ultimate chai experience!"        ->  "Proper roadside chai. At your desk."
"Say goodbye to boring tea breaks!"            ->  "The 4 PM slump has met its match."
"Elevate your workout game to the next level"  ->  "Your personal best, with proof this time."
"Experience freshness like never before"       ->  "Still crunchy on day three. We checked."
"Vibes so good, you'll want more!"             ->  "One sachet. Thirty seconds. Back to the meeting."
"The guide that costs less than your chai" (for a Rs 299 app - false!)  ->  "A guide for Rs 299. No tip expected."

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
    "trend": ("Trend post", "rides the trend the client picked: anyone who follows it gets it in a second, and it lands on the product", "chat"),
}
DEFAULT_TYPES = ["product", "meme", "tips", "story"]


def _level(v, low: str, high: str) -> str:
    try:
        v = int(v)
    except (TypeError, ValueError):
        return ""
    return f"very {low}" if v < 25 else low if v < 45 else "balanced" if v <= 55 else high if v <= 75 else f"very {high}"


def identity(brief: dict) -> str:
    """Which company this is - so a brand called Mango or Swift never turns into the fruit or the car."""
    return (f"THE BRAND: \"{brief.get('brand', '')}\" is the company that sells {brief.get('product', '')}. It is NOT any other company, "
            "product, place, person or thing with the same or a similar name (a famous brand, a fruit, a car model, a celebrity, an "
            "everyday word). Never mix in facts, products or news about them. If unsure whether something is about this brand, leave it out.")


def profile(brief: dict) -> str:
    """The client's own words about their brand: the only source of facts the writers may use."""
    rows = [
        ("Price", brief.get("price")), ("Real proof (reviews, numbers, awards)", brief.get("proof")),
        ("Current offer", brief.get("offer")), ("Humour", _level(brief.get("humour"), "serious", "funny")),
        ("Positioning", _level(brief.get("premium"), "mass-market", "premium")),
        ("Words/ideas they always use", brief.get("always")), ("Never say or show", brief.get("never")),
        ("Brands/accounts they admire", brief.get("inspiration")),
        ("How they want the posts to look and feel (their words - follow it)", brief.get("look")),
    ]
    lines = [f"{k}: {v}" for k, v in rows if v]
    out = ("CLIENT PROFILE (their own words)\n" + "\n".join(lines)) if lines else ""
    t = brief.get("trend") or {}
    if t.get("term"):  # the client chose to ride a live trend
        out = (f"TREND TO RIDE (the client picked it): {t['term']} - {t.get('what_it_is', '')}. Suggested angle: {t.get('angle', '')}.\n"
               "Build the campaign idea around this trend naturally - quick and witty - but every line must still be about the "
               "product's real benefit. Never claim the brand is linked to the trend's people or companies.\n") + out
    text = (identity(brief) + "\n" + confirmed(brief) + "\n" + out).strip()
    lang = language(brief)
    # older briefs were confirmed in Hinglish: those words must not pull the writing back into it
    text = re.sub(r"\bhinglish\b", lang, text, flags=re.I)
    return text + (f"\nLANGUAGE: write every line in {lang}. Some older lines of this campaign (tagline, summary) may be in a "
                   f"Hindi-English mix - say the same thing naturally in {lang}; never copy them as they are.")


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


async def understand(brief: dict, site: dict | None = None, trends: list[str] | None = None, web_notes: str = "") -> dict:
    """Groq reads the whole brief once; every later step works from this reading (after the client confirms it)."""
    web = f"WEBSITE: {site.get('title')} - {site.get('description')}\n{site.get('text', '')[:3000]}" if site and site.get("ok") else ""
    types = content_types(brief)
    fields = {k: brief.get(k) for k in ("brand", "product", "truth", "audience", "price", "proof", "offer", "tone", "language", "humour",
                                         "premium", "always", "never", "inspiration", "look", "photo_mode") if brief.get(k) not in (None, "", [])}
    data, _ = await llm.complete_json(UNDERSTAND, f"""{identity(brief)}
THE CLIENT'S BRIEF (their exact words): {json.dumps(fields, ensure_ascii=False)}
POSTS THEY WANT: {json.dumps([CONTENT_TYPES[t][0] for t in types])}
{web}
{web_notes}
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
            "facts": facts[:10], "offer": brief.get("offer", ""), "tone": f"{tone}, in {language(brief)}",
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
        out = plan[:4]
    else:
        picked = [t for t in (brief.get("content_types") or []) if t in CONTENT_TYPES]
        if not brief.get("offer") and not brief.get("website"):  # with a website, the planner may find a live offer there
            picked = [t for t in picked if t != "offer"] or picked
        out = (picked or DEFAULT_TYPES)[:4] if len(picked) >= 1 else list(DEFAULT_TYPES)
    if (brief.get("trend") or {}).get("term"):  # the client said "use this": the post is made on that trend
        return ["trend"]
    return ["product"] if "product" in out else out[:1]  # one single post per campaign (with a 4-slide carousel and one reel): the product post when it's wanted


def prompt(brief: dict, trends: list[str]) -> str:
    from ..production.direction import instructions
    lang = language(brief)
    post_spec = "\n".join(f"   - {t}: {CONTENT_TYPES[t][0]} - {CONTENT_TYPES[t][1]}" for t in content_types(brief))
    return f"""BRIEF
{instructions(brief)}
Brand: {brief['brand']}
Product: {brief['product']}
Best thing about it: {brief['truth']}
Audience: {brief['audience']}
Tone: {', '.join(brief.get('tone') or ['funny'])}
{profile(brief)}
{FACTS_RULE}
Language for every on-screen line, voiceover, headline and caption: {lang}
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
 "storyline": "one sentence summarizing the comedic, dramatic or relatable story arc of the reel",
 "reel": [
   {{"role": "hook" or "conflict" or "escalation" or "twist_hero" or "payoff" or "tagline",
     "vo": "spoken voiceover: ONE complete, natural sentence (5-12 words) in {lang}, like a friend telling a real story",
     "text": "punchy on-screen caption (3-7 words in {lang}, wrap 1-2 punch words in *asterisks*)",
     "action": "cinematic description of the visual scene and actor/product action in English (never static graphics or slide descriptions)",
     "broll": "2-3 word English search query for real video or photo B-roll footage (concrete visible subject/action matching this product, never abstract words like 'lifestyle' or the brand name)",
     "camera": "close_up" or "macro" or "pov" or "wide" or "fast_cut",
     "show": "video" or "photo" or "product" or "type"}}
 ],
         (6-7 beats that read as ONE gripping video ad with a true storyline:
          beat 1 'hook': high-friction relatable opening moment that stops the scroll;
          beat 2 'conflict': the pain or struggle hits;
          beat 3 'escalation': it gets worse or funnier (a relatable twist or joke);
          beat 4 'twist_hero': the product arrives and transforms the situation;
          beat 5 'payoff': the tangible relief/satisfaction in action;
          beat 6 'tagline': lands the memorable brand line.
          Mark 'product' on the hero beats where the product is held up or in use, 'video' or 'photo' for real-world B-roll action beats, 'type' only for fast typography punch cuts),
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
    if not idea.get("line") or len(reel) < 3 or len(posts) < 1:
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
    # Agency reel: structured narrative story arc (Hook -> Conflict -> Escalation -> Twist/Hero -> Payoff -> Tagline)
    reel = reel[:8]
    line = str(idea.get("line") or "").strip()
    if line and (str(reel[-1].get("vo") or reel[-1].get("text") or "").strip().rstrip(".!").lower() != line.rstrip(".!").lower()):
        reel.append({"role": "tagline", "vo": line, "text": line, "action": f"Hero brand payoff shot of {brief['product']}", "broll": brief.get("product") or "", "camera": "close_up", "show": "product"})

    roles = ["hook", "conflict", "escalation", "twist_hero", "payoff", "tagline"]
    cleaned_reel = []
    for i, b in enumerate(reel):
        default_role = roles[min(i, len(roles) - 1)] if i < len(reel) - 1 else "tagline"
        r = str(b.get("role") or default_role).strip().lower()
        if r not in roles:
            r = default_role
        s = str(b.get("show") or "").strip().lower()
        if s not in ("video", "photo", "product", "type"):
            s = "product" if r in ("twist_hero", "tagline") else ("video" if i == 0 else "photo")
        emo_for = {"hook": "curious", "conflict": "tense", "escalation": "tense", "twist_hero": "hopeful", "payoff": "relieved", "tagline": "warm"}
        cleaned_reel.append({
            "role": r,
            "emotion": str(b.get("emotion") or emo_for.get(r, "warm")),
            "text": _screen(b),
            "vo": str(b.get("vo") or b.get("text") or ""),
            "action": str(b.get("action") or f"Cinematic {r} moment featuring {brief['product']}"),
            "broll": str(b.get("broll") or brief.get("product") or ""),
            "camera": str(b.get("camera") or ("macro" if s == "product" else "close_up")),
            "show": s
        })

    return {
        "brand": {"one_liner": str(brand.get("one_liner", "")), "insight": str(brand.get("insight", "")),
                  "voice": ", ".join(map(str, brand["voice"])) if isinstance(brand.get("voice"), list) else str(brand.get("voice", "")),
                  "colors": palette([brief["color"]] + cols[1:] if brief.get("color") else cols)},
        "idea": {"name": str(idea.get("name") or brief["brand"]), "line": str(idea["line"]), "summary": str(idea.get("summary", "")),
                 "why": str(idea.get("why", ""))},
        "alternatives": [a for a in (data.get("alternatives") or []) if isinstance(a, dict) and a.get("name")][:2],
        "storyline": str(data.get("storyline") or f"How {brief['brand']} transforms a relatable everyday struggle into an effortless win."),
        # on-screen words = spoken words (Reels-style synced captions); fall back to "text" only if there is no voice line
        "reel": cleaned_reel,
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
        "storyline": f"How {b} turns daily frustration into quiet confidence for {a}.",
        "reel": [
            {"role": "hook", "text": "Every morning starts before the city wakes.", "vo": "Every morning starts before the city wakes.", "action": f"Person waking up in warm soft light before using {brief['product']}", "broll": f"{brief['product']}", "camera": "wide", "show": "video"},
            {"role": "conflict", "text": "And you need something you can truly trust.", "vo": "And you need something you can truly trust.", "action": f"Thoughtful close look at everyday friction without {brief['product']}", "broll": f"{brief['product']}", "camera": "close_up", "show": "video"},
            {"role": "twist_hero", "text": f"That is why {b} was made differently.", "vo": f"That is why {b} was made differently.", "action": f"Clean natural focus on {brief['product']} in use", "broll": f"{brief['product']}", "camera": "macro", "show": "product"},
            {"role": "payoff", "text": f"Quiet quality you can feel, {t}.", "vo": f"Quiet quality you can feel, {t}.", "action": f"Relaxed satisfaction in warm golden light with {brief['product']}", "broll": f"{brief['product']}", "camera": "wide", "show": "video"},
            {"role": "tagline", "text": f"Simply {b}.", "vo": f"Simply {b}.", "action": f"Calm closing hero focus on {brief['product']}", "broll": f"{brief['product']}", "camera": "close_up", "show": "product"}
        ],
        "photo": f"premium product photo of {brief['product']} in a real, warm setting, natural light",
        "posts": [{"layout": "poster", "headline": f"Simply {b}.", "sub": line, "cta": "Try it", "caption": f"#ad {line}"},
                  {"layout": "bold", "headline": t, "sub": f"Made for {a}.", "cta": "Shop now", "caption": f"#ad {line}"},
                  {"layout": "chat", "headline": "Is there an easier way?", "sub": f"Yes. {b}.", "cta": "", "caption": f"#ad {line}"},
                  {"layout": "story", "headline": f"Meet {b}.", "sub": t, "cta": "Swipe up", "caption": f"#ad {line}"}],
        "hashtags": ["#" + re.sub(r"\W+", "", b)],
    }


EDITOR = """You are the copy chief of the best agency in India, with an ear for natural, modern English. A creative director wrote this
campaign kit. Check EVERY line (tagline, each reel beat, each post headline, sub and caption) against three tests:
1. NATURAL: would a sharp 25-year-old actually say or text this? Complete grammar, verbs kept, never a telegram fragment,
   never ad-speak (unleash, elevate, game-changer, next level, say goodbye to, like never before, vibes). Plain beats clever.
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
Use the language rules: natural, modern English (or the brief's language), common words, no ad-speak. Output strict JSON only."""

JUDGE = """You are the executive creative director deciding which route the agency presents to the client. Judge like
an award jury and a CMO at once: is it surprising, true to the product, simple enough to get in 2 seconds, shareable,
and safe for the brand? Pick one. Be decisive. Output strict JSON only."""


async def research(brief: dict, site: dict) -> dict:
    """What the brand sells, its proof, competitors, category cliches and the gap it can own (cached for an hour)."""
    from .. import store
    key = "research:" + "|".join(str(brief.get(k, "")).strip().lower() for k in ("brand", "product", "website", "truth"))
    if (hit := store.cache_get(key, 3600)) is not None:
        return hit
    out = await _research(brief, site)
    if out:
        store.cache_set(key, out)
    return out


async def _research(brief: dict, site: dict) -> dict:
    web = brief.get("_web_notes", "") + "\n" + f"WEBSITE ({site.get('url')}):\nTitle: {site.get('title')}\nDescription: {site.get('description')}\n{site.get('text', '')[:5000]}" \
        if site.get("ok") else "No website given."
    data, _ = await llm.complete_json(RESEARCH, f"""BRIEF: {json.dumps({k: brief.get(k) for k in ('brand', 'product', 'truth', 'audience')}, ensure_ascii=False)}
{profile(brief)}
{web}
ONLY list products, offers and proof that appear in the BRIEF or on the WEBSITE above. If there is no website, "products" and
"proof" come only from the brief - never invent product variants, flavours, features or numbers. Empty lists are fine.
Return {{"what_they_sell": "one sentence", "products": ["specific products or offers named in the brief or website, else empty"], "proof": ["facts, numbers, claims from the brief or site, else empty"],
"tone_today": "how the brand currently talks, 6 words", "audience": "who really buys this and their daily reality, one sentence",
"competitors": ["2-3 real competitor brands in India"], "category_cliches": ["what every brand in this category says - to avoid"],
"opportunity": "the gap this brand can own, one sentence"}}""", providers=llm.keyed(), tier="brief")
    return data if isinstance(data, dict) else {}


async def routes(brief: dict, facts: dict, trends: list[str]) -> list[dict]:
    data, _ = await llm.complete_json(SYSTEM + "\n\n" + ROUTES, f"""BRIEF: {json.dumps({k: brief.get(k) for k in ('brand', 'product', 'truth', 'audience', 'tone', 'language')}, ensure_ascii=False)}
{profile(brief)}
{FACTS_RULE}
BRAND READ: {json.dumps(facts, ensure_ascii=False)}
TRENDING (optional fuel): {json.dumps(trends[:6], ensure_ascii=False)}
Return {{"routes": [{{"name": "2-4 words", "insight": "the human truth, one sentence", "idea": "the idea in one sentence",
"line": "tagline 2-6 words in {language(brief)}", "example": "one example ad moment that brings it to life, one sentence",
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
                                      providers=llm.keyed(), tier="brief")
    if not isinstance(data, dict):
        return {"pick": 0, "why": "", "make_it_better": ""}
    try:
        data["pick"] = max(0, min(len(rs) - 1, int(data.get("pick", 0))))
    except (TypeError, ValueError):
        data["pick"] = 0
    return data


async def create_pro(brief: dict, trends: list[str], site: dict, emit, on_draft=None) -> tuple[dict, bool]:
    """research -> 3 routes -> ECD picks -> full kit on the chosen route -> the writers' room writes the words."""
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
    from . import writer
    kit, kept = await writer.write(draft, brief, emit)
    if kept:
        kit, fixed = await writer.finish(kit, brief)
        await emit("reviewed", {"fixed": fixed})
    else:  # the room got no answer (rate limits): the old single edit and check
        kit = await polish(draft, brief) or draft
        kit, fixed = await review(kit, brief)
        await emit("reviewed", {"fixed": len(fixed)})
    kit["research"] = facts
    kit["alternatives"] = draft["alternatives"]
    kit["idea"]["why"] = draft["idea"]["why"]
    return kit, True


# ====================================================================== line-by-line review
REVIEW = """You are a sharp English copy editor and fact checker at India's best agency. You get every line of a
campaign, one per id. Judge EACH line on its own:
- GRAMMAR: a complete, correct sentence in the campaign's language. Broken grammar, missing verbs, word salad or
  telegram fragments ("Canteen? Run. No time.") fail.
- NATURAL: a sharp 25-year-old would really say or text it. Cringe ad-speak fails (unleash, elevate, game-changer, next
  level, say goodbye to, like never before, vibes, slang used to sound young, puns on the brand name).
- MEANING: it says something specific and true about THIS product or the buyer's moment, and fits the campaign idea.
- FACTS: no number, price, rating, percentage, award, feature, review or named person that is not in FACTS ALLOWED.
  Invented testimonials fail - any quote credited to a customer, "users say", "freelancers kehte hain", "Mohan says" -
  unless that exact review is in FACTS ALLOWED. Invented features or capabilities fail.
- TRUE: no comparison or claim that is false or can't be backed by FACTS ALLOWED (e.g. "costs less than a chai" for a
  ₹299 product, "faster than anything", "everyone's switching"). Fix it with a true version.
- BENEFITS AND RESULTS count as claims: a line may only promise what FACTS ALLOWED or the PRODUCT says. Health, body,
  skin, mood, focus, energy, weight, safety or "better than" results that aren't there fail as "facts" ("healthier",
  "keeps you full", "boosts focus", "protects your skin", "guilt-free", "clinically", "No.1"). The fix describes what
  the product IS and DOES, or the buyer's moment, instead of a result.
- LANGUAGE: every line is in LANGUAGE. A line in another language (e.g. an old Hindi-English mixed tagline) fails -
  the fix says the same thing naturally in LANGUAGE.
- FRESH: if several lines lean on the same phrase (e.g. "30 sec" in every line), keep it in the best one or two and
  rewrite the others to say something new.
For every line that fails, write a fix that keeps the line's job, length budget, voice and wit - fix only what
fails, never make a line blander. A short punchy headline that reads as a natural phrase is fine.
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


def _numbers(text: str) -> set:
    return {n.replace(",", "") for n in re.findall(r"\d[\d,]*(?:\.\d+)?", text or "")}


def invented_numbers(text: str, brief: dict) -> set:
    """Numbers in a line that appear nowhere in what the client told us - a made-up price, rating or stat."""
    u = brief.get("understood") or {}
    known = " ".join(str(x) for x in (brief.get("truth"), brief.get("proof"), brief.get("price"), brief.get("offer"),
                                      brief.get("product"), json.dumps(u.get("facts") or [], ensure_ascii=False), u.get("offer")) if x)
    text = re.sub(r"\b\d{1,2}(:\d{2})?\s*(am|pm)\b|\b\d{1,2}:\d{2}\b", " ", text or "", flags=re.I)  # a time of day is a scene, not a claim
    return _numbers(text) - _numbers(known)


async def check_lines(lines: dict, brief: dict, idea: str = "", only: tuple = ()) -> dict:
    """The same line-by-line check for any set of lines (Edit Room carousels, rewrites): {id: fixed line} for the ones that fail."""
    if not lines:
        return {}
    u = brief.get("understood") or {}
    allowed = u.get("facts") or [x for x in (brief.get("truth"), brief.get("proof"), brief.get("price"), brief.get("offer")) if x]
    data, _ = await llm.complete_json(REVIEW, f"""PRODUCT: {u.get('product') or brief.get('product')}
CAMPAIGN IDEA: {idea}
LANGUAGE: {language(brief)}
FACTS ALLOWED: {json.dumps(allowed, ensure_ascii=False)}
CURRENT OFFER: {u.get('offer') or brief.get('offer') or 'none'}
LINES: {json.dumps(lines, ensure_ascii=False)}
Return {{"lines": [{{"id": "...", "ok": true or false, "test": "the failed test: grammar|natural|meaning|facts|true|language|fresh, or empty",
"problem": "short reason or empty", "fix": "the rewritten line or empty"}}]}}""",
                                      tier="review")
    return {x["id"]: str(x["fix"]).strip() for x in ((data or {}).get("lines") or [])
            if isinstance(x, dict) and x.get("id") in lines and not x.get("ok") and str(x.get("fix") or "").strip()
            and (not only or str(x.get("test") or "").lower() in only)}


async def review(kit: dict, brief: dict) -> tuple[dict, list]:
    """Every line checked on its own for grammar, natural speech, brand meaning and invented facts; failures rewritten."""
    lines = _lines(kit)
    u = brief.get("understood") or {}
    allowed = u.get("facts") or [x for x in (brief.get("truth"), brief.get("proof"), brief.get("price"), brief.get("offer")) if x]
    data, _ = await llm.complete_json(REVIEW, f"""PRODUCT: {u.get('product') or brief.get('product')}
CAMPAIGN IDEA: {kit['idea']['name']} - {kit['idea'].get('summary', '')}
LANGUAGE: {language(brief)}
FACTS ALLOWED: {json.dumps(allowed, ensure_ascii=False)}
CURRENT OFFER: {u.get('offer') or brief.get('offer') or 'none'}
LINES: {json.dumps(lines, ensure_ascii=False)}
Return {{"lines": [{{"id": "...", "ok": true or false, "problem": "short reason or empty", "fix": "the rewritten line or empty"}}]}}""",
                                      tier="review")
    if not data:  # Groq's per-minute budget ran out after the writers: wait for it rather than skip the check
        import asyncio
        await asyncio.sleep(20)
        data, _ = await llm.complete_json(REVIEW, f"""PRODUCT: {u.get('product') or brief.get('product')}
LANGUAGE: {language(brief)}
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
(natural English with no ad-speak, no cliches, #ad on captions, no religion/caste/body/region/politics jokes).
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
