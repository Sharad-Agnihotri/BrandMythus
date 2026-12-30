"""Turns raw signals into ranked trends.

score     = sum over sources of (source weight x signal weight), with a bonus when
            several independent sources agree on the same topic
velocity  = change vs the last stored snapshot (needs two fetches >15 min apart)
lifecycle = emerging | rising | peaking | cooling, from score + velocity
"""
import re

from ..collectors.sources import SOURCE_WEIGHTS
from .. import store
from . import playbook

STOP = set("""a an the of in on at to for and or is are was be with by from as it its this that
new news latest live today video watch how why what who vs after over into up out your our you
ka ki ke hai se ko me mein aur""".split())
GLOBAL_DISCOUNT = 0.45
# news a brand should never joke about, on top of the playbook's safety terms
TRAGEDY = ["death", "dead", "killed", "accident", "crash", "flood", "earthquake", "attack", "blast",
           "terror", "riot", "suicide", "rape", "murder", "war", "stampede", "funeral", "tragedy", "arrested"]


def _tokens(text: str) -> set[str]:
    words = re.findall(r"[\w']+", text.lower())
    return {w for w in words if len(w) > 2 and w not in STOP and not w.isdigit()}


def _sensitive(text: str) -> bool:
    t = text.lower()
    return any(re.search(rf"\b{re.escape(w)}", t) for w in TRAGEDY + playbook.safety_terms())


def cluster(signals: list[dict]) -> list[dict]:
    """Greedy clustering: a signal joins a cluster when it shares >=40% of its tokens
    (or two strong tokens) with the cluster's head. Cheap, language-agnostic enough."""
    clusters: list[dict] = []
    for s in sorted(signals, key=lambda x: -x["weight"] * SOURCE_WEIGHTS.get(x["source"], 0.3)):
        toks = _tokens(s["title"])
        if not toks:
            continue
        home = None
        for c in clusters:
            shared = toks & c["tokens"]
            if len(shared) >= 2 or (shared and len(shared) / min(len(toks), len(c["tokens"])) >= 0.4):
                home = c
                break
        if home:
            home["members"].append(s)
            home["tokens"] |= toks
        else:
            clusters.append({"head": s, "tokens": set(toks), "members": [s]})
    return clusters


def rank(signals: list[dict], market: str, keywords: list[str] | None = None, limit: int = 30) -> list[dict]:
    """keywords: words from the brief (product, category) used to flag on-brief trends."""
    clusters = cluster(signals)
    prev = store.previous_scores(market)
    cat_terms = [k.lower() for k in (keywords or []) if len(k) > 2]

    trends = []
    for c in clusters:
        by_source: dict[str, float] = {}
        for m in c["members"]:
            # global feeds are context for a national market, not local behaviour
            w = m["weight"] * (GLOBAL_DISCOUNT if m["region"] == "GLOBAL" else 1)
            by_source[m["source"]] = max(by_source.get(m["source"], 0), w)
        base = sum(SOURCE_WEIGHTS.get(src, 0.3) * w for src, w in by_source.items())
        agreement = 1 + 0.35 * (len(by_source) - 1)
        score = round(base * agreement * 100, 1)

        term = c["head"]["title"][:120]
        key = term.lower()
        velocity = round(score - prev[key], 1) if key in prev else None

        if velocity is None:
            lifecycle = "emerging" if score < 70 else "rising"
        elif velocity > 8:
            lifecycle = "rising"
        elif velocity < -8:
            lifecycle = "cooling"
        else:
            lifecycle = "peaking" if score >= 70 else "emerging"

        text = " ".join(m["title"] for m in c["members"]).lower()
        fit = sum(1 for t in cat_terms if t in text)
        trends.append({
            "term": term,
            "score": score,
            "velocity": velocity,
            "lifecycle": lifecycle,
            "sources": sorted(by_source),
            "brand_fit": min(fit / 2, 1.0) if cat_terms else None,
            "sensitive": _sensitive(text),
            "language": c["head"].get("language", ""),
            "url": c["head"].get("url", ""),
            "evidence": [{"title": m["title"], "source": m["source"], "url": m.get("url", "")}
                         for m in c["members"][:4]],
        })

    trends.sort(key=lambda t: -t["score"])
    store.record_scores(market, {t["term"].lower(): t["score"] for t in trends[:100]})
    return trends[:limit]
