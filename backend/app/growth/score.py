"""Predicted strength of a post before it goes out - a 0-100 score with what to fix.

It starts as an expert rubric (hook, clarity, brand, call to action, cultural fit) and gets sharper per brand as real
results come in: the brand's measured winners and losers (from Instagram Insights or logged numbers) are part of the
judgement. Honest about what it is: a trained eye plus this brand's own data, not a model trained on others' ad spend."""
import json

from ..agents import llm
from ..agents.kit import identity
from ..lang import language

RUBRIC = """You are a performance creative director who has reviewed thousands of Indian brand posts and knows what
stops a thumb on Instagram. Score this post honestly - most posts are 55-75; 85+ is rare. Judge:
- hook (0-25): would the first line stop someone scrolling? specific beats generic.
- clarity (0-20): is the message understood in 2 seconds? one idea, few words.
- brand (0-20): is it clearly THIS brand and its real benefit - not something any competitor could post?
- action (0-15): is it clear what to do next (save, share, buy, comment)?
- culture (0-20): does it feel native to the audience (natural language, real moments), not translated or forced?
If WHAT WORKS FOR THIS BRAND is given, reward posts that use it and mark down ones that repeat what failed.
Give 3 short, concrete fixes that would raise the score. Fixes may only use facts in the brief (offer, price, proof,
product): never suggest a discount, number, review or claim the brand didn't give. Strict JSON only."""


async def score(item: dict, brief: dict, learnings: dict | None = None) -> dict:
    works = ", ".join(f"{w['attribute']}={w['value']}" for w in (learnings or {}).get("works", [])[:4])
    fails = ", ".join(f"{w['attribute']}={w['value']}" for w in (learnings or {}).get("doesnt", [])[:4])
    data, _ = await llm.complete_json(RUBRIC, f"""{identity(brief)}
AUDIENCE: {brief.get('audience', '')} · LANGUAGE: {language(brief)}
FACTS THE BRAND GAVE: offer: {brief.get('offer') or 'none'} · price: {brief.get('price') or 'not given'} · proof: {brief.get('proof') or 'none'}
POST ({item.get('kind', 'post')}{', content type: ' + item['type'] if item.get('type') else ''}):
  small line: {item.get('kicker', '')}
  big text: {item.get('title', '')}
  supporting line: {item.get('body', '')}
  caption: {item.get('caption', '')}
  picture: {item.get('picture', 'none')}
{('WHAT WORKS FOR THIS BRAND (measured): ' + works) if works else ''}
{('WHAT FAILED FOR THIS BRAND (measured): ' + fails) if fails else ''}
Return {{"hook": 0-25, "clarity": 0-20, "brand": 0-20, "action": 0-15, "culture": 0-20, "verdict": "one sentence",
"fixes": ["three concrete fixes"]}}""", tier="analysis")
    if not isinstance(data, dict):
        return {"ok": False}
    parts = {k: max(0, min(int(data.get(k) or 0), cap)) for k, cap in (("hook", 25), ("clarity", 20), ("brand", 20), ("action", 15), ("culture", 20))}
    return {"ok": True, "score": sum(parts.values()), "parts": parts, "verdict": str(data.get("verdict") or ""),
            "fixes": [str(f) for f in (data.get("fixes") or [])][:3], "learned": bool(works or fails)}
