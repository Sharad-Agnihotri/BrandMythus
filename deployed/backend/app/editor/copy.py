"""The editor's writers: a carousel built from the campaign idea, and one-click rewrites of any slide or scene."""
import json

from ..agents import llm
from ..agents.kit import FACTS_RULE, SYSTEM as CD_RULES, profile

KINDS = ("cover", "point", "stat", "quote", "chat", "product", "cta")
LABELS = {"hook", "fact", "facts", "chat", "hero", "action", "cta", "quote", "stat", "point", "product", "cover", "story",
          "tension", "twist", "payoff", "proof", "athlete", "insight", "call to action", "close", "intro", "bragging"}

CAROUSEL = CD_RULES + """

NOW YOU ARE THE HEAD OF SOCIAL. You turn the campaign idea into an Instagram carousel people SAVE and SEND.
A carousel is a story told one swipe at a time:
  slide 1  hook - stops the thumb: one complete, natural sentence (max 10 words). Make them need slide 2.
  middle   tension -> twist -> payoff. ONE complete thought per slide, in natural language - never fragments.
  last     the brand line + a clear action.
Slide kinds: cover (the hook), point (a beat of the story), stat (a big number or short fact - ONLY real facts from the
brief, never invent numbers), quote (something the audience would say), chat (a 2-4 line text conversation, lines like
"Friend: ..." / "You: ..."), product (the product as the hero), cta (the close).
Wrap the 1-2 most important words of a title in *asterisks* - the designer highlights them.
The kicker is a tiny line of copy that adds meaning ("Mile 21", "Sunday long run", "Your coach, probably") -
NEVER a label like "Hook", "Fact", "Chat", "Hero", "Action", "Slide 2".
NUMBERS: never invent statistics, percentages, prices or claims ("99% accurate", "lab-tested", "guaranteed"). Use a
"stat" slide only if FACTS WE KNOW contains a real number; otherwise use a relatable number from life ("5:47 AM",
"Km 18") or skip the stat slide.
The carousel must be about THIS product and its real benefit, in the brief's language."""

REWRITE = CD_RULES + """

You are the copy chief editing ONE piece of copy inside a finished design. Keep the same job and length budget
(titles max 10 words, body max 24). Keep *asterisk* highlights on the key words. Follow the instruction exactly."""


def _ctx(brief: dict, kit: dict) -> str:
    return (f"BRAND: {brief.get('brand')}\nPRODUCT: {brief.get('product')}\nWHY PEOPLE BUY IT: {brief.get('truth')}\n"
            f"AUDIENCE: {brief.get('audience')}\nLANGUAGE: {brief.get('language', 'Hinglish')}\n"
            f"CAMPAIGN IDEA: {kit['idea']['name']} - line: \"{kit['idea']['line']}\" - {kit['idea'].get('summary', '')}\n"
            f"INSIGHT: {kit['brand'].get('insight', '')}\n"
            f"FACTS WE KNOW: {json.dumps((kit.get('research') or {}).get('proof') or [], ensure_ascii=False)}\n"
            f"{profile(brief)}\n{FACTS_RULE}")


def _slide(s: dict) -> dict | None:
    title = str(s.get("title") or "").strip()
    if not title:
        return None
    kind = s.get("kind") if s.get("kind") in KINDS else "point"
    kicker = str(s.get("kicker") or "").strip()[:40]
    if kicker.lower().strip(" .:*") in LABELS or kicker.lower().startswith("slide"):  # a label, not copy
        kicker = ""
    return {"kind": kind, "kicker": kicker, "title": title[:120],
            "body": str(s.get("body") or "").strip()[:260], "image": s.get("image") if s.get("image") in ("photo", "product", "none") else "photo"}


async def carousel(brief: dict, kit: dict, direction: str = "", n: int = 7) -> dict:
    user = (_ctx(brief, kit) + (f"\nDIRECTION FROM THE CLIENT: {direction}" if direction else "") +
            f"\n\nWrite a {n}-slide carousel. Return JSON:\n"
            '{"slides": [{"kind": "cover|point|stat|quote|chat|product|cta", "kicker": "2-4 words, small label", '
            '"title": "the big text: a complete, natural sentence, max 11 words", "body": "max 24 words, or empty", "image": "photo|product|none"}],\n'
            ' "caption": "the Instagram caption, 1-3 short lines, starts with #ad", "hashtags": ["4-6 specific tags"],\n'
            ' "image_queries": ["4 concrete English stock-photo searches that fit the story, e.g. \\"runner checking watch at night\\""],\n'
            ' "scenes": ["2 English prompts for real-looking photos of moments in this story: who, where, light, the product in use. Sharp, no blur words"]}')
    data, _ = await llm.complete_json(CAROUSEL, user, tier="creative")
    slides = [x for x in (_slide(s) for s in (data or {}).get("slides") or []) if x]
    if len(slides) < 3:
        return {"ok": False, **fallback(brief, kit)}
    return {"ok": True, "slides": slides[:10], "caption": str(data.get("caption") or ""),
            "hashtags": [h if h.startswith("#") else f"#{h}" for h in (data.get("hashtags") or [])][:8],
            "image_queries": [str(q) for q in (data.get("image_queries") or [])][:5],
            "scenes": ([str(q) for q in (data.get("scenes") or [])][:3] or [kit.get("photo", "")])}


def fallback(brief: dict, kit: dict) -> dict:
    """A carousel straight from the kit when the writers are busy (still the same idea, never lorem ipsum)."""
    beats = [b.get("text") or b.get("vo") for b in kit.get("reel", []) if (b.get("text") or b.get("vo"))]
    posts = kit.get("posts", [])
    slides = [{"kind": "cover", "kicker": kit["idea"]["name"], "title": posts[0]["headline"] if posts else kit["idea"]["line"], "body": "", "image": "photo"}]
    for b in beats[1:4]:
        slides.append({"kind": "point", "kicker": "", "title": b, "body": "", "image": "none"})
    slides.append({"kind": "product", "kicker": brief["brand"], "title": brief.get("truth", "").capitalize(), "body": posts[1]["sub"] if len(posts) > 1 else "", "image": "product"})
    slides.append({"kind": "cta", "kicker": brief["brand"], "title": kit["idea"]["line"], "body": posts[0].get("cta", "") if posts else "", "image": "none"})
    return {"slides": slides, "caption": posts[0].get("caption", "") if posts else "", "hashtags": kit.get("hashtags", []),
            "image_queries": [brief.get("product", "")], "scenes": [kit.get("photo", "")]}


async def rewrite(brief: dict, kit: dict, piece: dict, instruction: str) -> dict | None:
    user = (_ctx(brief, kit) + f"\n\nTHE PIECE: {json.dumps(piece, ensure_ascii=False)}\nINSTRUCTION: {instruction}\n"
            "Return the same JSON keys with new values only.")
    data, _ = await llm.complete_json(REWRITE, user, tier="analysis")
    if not data:
        return None
    return {k: str(data.get(k, piece[k]))[:260] for k in piece}
