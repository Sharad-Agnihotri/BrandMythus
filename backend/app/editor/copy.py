"""The editor's writers: a carousel built from the campaign idea, and one-click rewrites of any slide or scene."""
import asyncio
import json
import re

from ..agents import llm, writer
from ..agents.kit import FACTS_RULE, SYSTEM as CD_RULES, check_lines, invented_numbers, profile
from ..lang import language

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
(titles max 10 words, body max 24). Keep *asterisk* highlights on the key words. Follow the instruction exactly.
Always write in the LANGUAGE given, even if the piece is currently in another language - and the result must read
differently from the original: never hand back the same words.
Every comparison must be literally true - a Rs 299 product does not cost less than a chai."""


def _ctx(brief: dict, kit: dict) -> str:
    return (f"BRAND: {brief.get('brand')}\nPRODUCT: {brief.get('product')}\nWHY PEOPLE BUY IT: {brief.get('truth')}\n"
            f"AUDIENCE: {brief.get('audience')}\nLANGUAGE: {language(brief)}\n"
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
    best = (await writer.about(brief, direction) if direction else kit.get("lines")) or []
    user = (_ctx(brief, kit) + (f"\nDIRECTION FROM THE CLIENT: {direction}" if direction else "") +
            (f"\nAPPROVED LINES (strong, already judged - build the story from them: the best one is the cover, 2-3 more become slides or the "
             f"caption, word for word or nearly): {json.dumps(best[:8], ensure_ascii=False)}" if best else "") +
            f"\n\nWrite a {n}-slide carousel. Return JSON:\n"
            '{"slides": [{"kind": "cover|point|stat|quote|chat|product|cta", "kicker": "2-4 words, small label", '
            '"title": "the big text: a complete, natural sentence, max 11 words", "body": "max 24 words, or empty", "image": "photo|product|none"}],\n'
            ' "caption": "the Instagram caption, 1-3 short lines, starts with #ad", "hashtags": ["4-6 specific tags"],\n'
            ' "image_queries": ["4 concrete English stock-photo searches that fit the story, e.g. \\"runner checking watch at night\\""],\n'
            ' "scenes": ["2 English prompts for real-looking photos of moments in this story: who, where, light, the product in use. Sharp, no blur words"]}')
    data, _ = await llm.complete_json(CAROUSEL, user, tier="writer2" if best else "creative")
    slides = [x for x in (_slide(s) for s in (data or {}).get("slides") or []) if x]
    if len(slides) < 3:
        return {"ok": False, **fallback(brief, kit)}
    # the line-by-line check (grammar, natural English, invented facts or reviews, wrong language) before the client sees it
    lines = {f"s{i}.{k}": s[k].replace("*", "") for i, s in enumerate(slides) for k in ("title", "body") if s.get(k)}  # kickers are labels
    if data.get("caption"):
        lines["caption"] = str(data["caption"])
    fixes = await check_lines(lines, brief, f"{kit['idea']['name']} - {kit['idea'].get('summary', '')}",
                              only=("facts", "true", "language", "grammar") if best else ())
    for lid, text in lines.items():  # the checker missed a made-up number: drop that line's claim
        if invented_numbers(fixes.get(lid, text), brief):
            fixes[lid] = re.sub(r"\s*[₹$]?\d[\d,.%]*\+?\s*", " ", fixes.get(lid, text)).strip(" ,.-") + "."
    for lid, new in fixes.items():
        if lid == "caption":
            data["caption"] = new if new.lower().startswith("#ad") else "#ad " + new
        else:
            i, k = lid[1:].split(".")
            slides[int(i)][k] = new[:120 if k == "title" else 260]
    return {"ok": True, "slides": slides[:10], "caption": str(data.get("caption") or ""),
            "hashtags": [h if h.startswith("#") else f"#{h}" for h in (data.get("hashtags") or [])][:8],
            "image_queries": [str(q) for q in (data.get("image_queries") or [])][:5],
            "scenes": ([str(q) for q in (data.get("scenes") or [])][:3] or [kit.get("photo", "")])}


def fallback(brief: dict, kit: dict) -> dict:
    """A carousel straight from the kit when the writers are busy (still the same idea, never lorem ipsum)."""
    beats = [b.get("text") or b.get("vo") for b in kit.get("reel", []) if (b.get("text") or b.get("vo"))]
    posts = kit.get("posts", [])
    slides = [{"kind": "cover", "kicker": kit["idea"]["name"], "title": posts[0]["headline"] if posts else kit["idea"]["line"], "body": "", "image": "photo"}]
    for b in beats[1:2]:  # four slides: cover, one point, the product, the action
        slides.append({"kind": "point", "kicker": "", "title": b, "body": "", "image": "none"})
    slides.append({"kind": "product", "kicker": brief["brand"], "title": brief.get("truth", "").capitalize(), "body": posts[1]["sub"] if len(posts) > 1 else "", "image": "product"})
    slides.append({"kind": "cta", "kicker": brief["brand"], "title": kit["idea"]["line"], "body": posts[0].get("cta", "") if posts else "", "image": "none"})
    return {"slides": slides, "caption": posts[0].get("caption", "") if posts else "", "hashtags": kit.get("hashtags", []),
            "image_queries": [brief.get("product", "")], "scenes": [kit.get("photo", "")]}


async def rewrite(brief: dict, kit: dict, piece: dict, instruction: str) -> dict | None:
    user = (_ctx(brief, kit) + f"\n\nTHE PIECE: {json.dumps(piece, ensure_ascii=False)}\nINSTRUCTION: {instruction}\n"
            'Write 5 different versions, each from a different real moment in the buyer\'s day. Return JSON {"versions": [{the same keys, new values}]}')
    data, _ = await llm.complete_json(REWRITE, user, tier="writer2")
    vs = [v for v in ((data or {}).get("versions") or []) if isinstance(v, dict) and any(str(v.get(k) or "").strip() for k in piece)]
    vs = [v for v in vs if not invented_numbers(" ".join(str(v.get(k) or "") for k in piece), brief) - invented_numbers(" ".join(piece.values()), brief)] or vs
    if vs:
        shown = [" / ".join(str(v.get(k) or "") for k in piece if k != "kicker") for v in vs]
        data = vs[await writer.best_of(brief, shown, f"REWRITES - the client asked: {instruction}. Pick the one that does exactly that and reads best")]
    if not data:
        await asyncio.sleep(4)
        data, _ = await llm.complete_json(REWRITE, user.split("Write 5 different")[0] + "Return the same JSON keys with new values only.", tier="creative")
    if not data:
        return None
    out = {k: str(data.get(k, piece[k])) for k in piece}
    bad = invented_numbers(" ".join(out.values()), brief) - invented_numbers(" ".join(piece.values()), brief)
    if bad:  # a made-up price or stat: one redo with the rule spelled out
        again, _ = await llm.complete_json(REWRITE, user + f"\nDo NOT use these numbers - they are not real: {', '.join(sorted(bad))}. "
                                           "Use no number unless it is in the facts above.", tier="creative")
        if again and not (invented_numbers(" ".join(str(again.get(k, "")) for k in piece), brief) - invented_numbers(" ".join(piece.values()), brief)):
            out = {k: str(again.get(k, piece[k])) for k in piece}
    fixes = await check_lines({k: v.replace("*", "") for k, v in out.items() if v.strip() and k != "kicker"}, brief, kit["idea"]["name"],
                              only=("facts", "true", "language", "grammar"))  # style is the writer's call here; errors are not
    out.update(fixes)  # a fix drops *highlights* on that line; correctness first
    return {k: v[:260] for k, v in out.items()}
