"""One interface over several LLM providers.

Default is Pollinations: free, no key (anonymous tier allows 1 reply per 45 s per IP, so the
pipeline makes a single big creative call per brief). A free Pollinations key removes the limit.
Gemini / Groq / Ollama / Anthropic are used first when their keys are set."""
import asyncio
import json
import re
import time

import httpx
import json_repair

from .. import config

_pollinations_lock = asyncio.Lock()
_pollinations_next = [0.0]
ANON_GAP = 46.0


# strongest first; the list is matched against what the key can actually use
GROQ_PREFERENCE = ["openai/gpt-oss-120b", "moonshotai/kimi-k2-instruct-0905", "moonshotai/kimi-k2-instruct",
                   "meta-llama/llama-4-maverick-17b-128e-instruct", "qwen/qwen3-32b", "llama-3.3-70b-versatile",
                   "openai/gpt-oss-20b", "llama-3.1-8b-instant"]
_groq_pick: list[str] = []
_groq_ids: set[str] = set()
# each free model has its own 8K tokens/min budget, so work is spread: the strongest model writes,
# the others analyse; when one is busy the next takes over
ANALYSIS_PREFERENCE = ["qwen/qwen3.8-27b", "qwen/qwen3-32b", "openai/gpt-oss-20b", "llama-3.3-70b-versatile", "openai/gpt-oss-120b"]
TOKENS = {"creative": 3200, "analysis": 1800, "review": 3000}


async def groq_model(c: httpx.AsyncClient) -> str:
    if config.GROQ_MODEL:
        return config.GROQ_MODEL
    if _groq_pick:
        return _groq_pick[0]
    pick = "llama-3.3-70b-versatile"
    try:
        r = await c.get("https://api.groq.com/openai/v1/models", headers={"Authorization": f"Bearer {config.GROQ_API_KEY}"})
        ids = {m["id"] for m in r.json().get("data", []) if m.get("active", True)}
        _groq_ids.update(ids)
        pick = next((m for m in GROQ_PREFERENCE if m in ids), None) or next(
            (m for m in sorted(ids) if not any(x in m for x in ("whisper", "guard", "tts", "playai", "compound"))), pick)
    except Exception:
        pass
    _groq_pick.append(pick)
    return pick


async def groq_models(c: httpx.AsyncClient, tier: str) -> list[str]:
    best = await groq_model(c)
    if config.GROQ_MODEL or not _groq_ids:
        return [best]
    order = [best] + [m for m in ANALYSIS_PREFERENCE if m != best] if tier in ("creative", "review") else ANALYSIS_PREFERENCE + [best]
    out = []
    for m in order:
        if m in _groq_ids and m not in out:
            out.append(m)
    return out or [best]


def groq_only() -> bool:
    """With a Groq key, Groq does all the thinking (it waits out rate limits instead of handing over to a weaker model)."""
    return bool(config.GROQ_API_KEY) and config.LLM_PROVIDER in ("auto", "groq")


def available() -> list[str]:
    order = {
        "groq": bool(config.GROQ_API_KEY),
        "gemini": bool(config.GEMINI_API_KEY),
        "ollama": bool(config.OLLAMA_URL),
        "anthropic": bool(config.ANTHROPIC_API_KEY),
        "pollinations": True,
    }
    if config.LLM_PROVIDER == "none":
        return []
    if config.LLM_PROVIDER != "auto":
        return [config.LLM_PROVIDER] if order.get(config.LLM_PROVIDER) else []
    return [p for p, ok in order.items() if ok]


def label() -> str:
    p = available()
    if not p:
        return "rule engine"
    return {"pollinations": "free AI" + (" (key)" if config.POLLINATIONS_TOKEN else ""), "gemini": "Gemini",
            "groq": "Groq" + (f" · {_groq_pick[0].split('/')[-1]}" if _groq_pick else ""), "ollama": "Ollama", "anthropic": "Claude"}[p[0]]


def pro() -> bool:
    """True when a fast keyed model is available - enables the full multi-step agency process."""
    return bool(keyed())


def wait_seconds() -> float:
    """How long until the free Pollinations tier accepts the next request (0 with a key)."""
    if config.POLLINATIONS_TOKEN:
        return 0.0
    return max(0.0, _pollinations_next[0] - time.time())


def _extract_json(text: str):
    text = text.strip()
    text = re.sub(r"^```(?:json)?|```$", "", text, flags=re.M).strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        start = text.find("{")
        # small models drop commas or stop mid-object: repair rather than waste a 45 s free-tier slot
        fixed = json_repair.loads(text[start:] if start >= 0 else text)
        if isinstance(fixed, dict) and fixed:
            return fixed
        (config.DATA_DIR / "last_ai_raw.txt").write_text(text, encoding="utf-8")
        raise


async def _call(provider: str, system: str, user: str, c: httpx.AsyncClient, tier: str = "creative") -> str:
    if provider == "pollinations":
        headers = {"User-Agent": config.USER_AGENT}
        if config.POLLINATIONS_TOKEN:
            headers["Authorization"] = f"Bearer {config.POLLINATIONS_TOKEN}"
        async with _pollinations_lock:
            for attempt in range(3):
                wait = wait_seconds()
                if wait:
                    await asyncio.sleep(wait)
                sent = time.time()
                r = await c.post("https://text.pollinations.ai/openai", headers=headers, json={
                    "model": config.POLLINATIONS_MODEL, "response_format": {"type": "json_object"}, "seed": int(time.time()) % 100000, "temperature": 0.7,
                    "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}]})
                _pollinations_next[0] = sent + (0 if config.POLLINATIONS_TOKEN else ANON_GAP)
                if r.status_code in (402, 429):
                    m = re.search(r"Retry after (\d+)s", r.text)
                    _pollinations_next[0] = time.time() + (int(m[1]) + 1 if m else ANON_GAP)
                    continue
                r.raise_for_status()
                return r.json()["choices"][0]["message"]["content"]
            raise RuntimeError("pollinations rate limited")
    if provider == "gemini":
        r = await c.post(
            f"https://generativelanguage.googleapis.com/v1beta/models/{config.GEMINI_MODEL}:generateContent",
            headers={"x-goog-api-key": config.GEMINI_API_KEY},
            json={"systemInstruction": {"parts": [{"text": system}]},
                  "contents": [{"role": "user", "parts": [{"text": user}]}],
                  "generationConfig": {"responseMimeType": "application/json", "temperature": 0.85}})
        r.raise_for_status()
        return r.json()["candidates"][0]["content"]["parts"][0]["text"]
    if provider == "groq":
        headers = {"Authorization": f"Bearer {config.GROQ_API_KEY}"}
        models = await groq_models(c, tier)
        waits = []
        for rnd in range(2):
            for model in models:
                body = {"model": model, "temperature": {"creative": 0.8, "review": 0.3}.get(tier, 0.4),
                        "max_completion_tokens": TOKENS.get(tier, 2400), "response_format": {"type": "json_object"},
                        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}]}
                if "gpt-oss" in model:
                    body["reasoning_effort"] = {"creative": "medium", "review": "high"}.get(tier, "low")
                for attempt in range(3):
                    r = await c.post("https://api.groq.com/openai/v1/chat/completions", headers=headers, json=body)
                    if r.status_code == 429:
                        ra = float(r.headers.get("retry-after", 5) or 5)
                        waits.append(ra)
                        if ra <= 8:  # a short wait on the same model is cheaper than switching
                            await asyncio.sleep(ra + 0.3)
                            continue
                        break  # long wait: let the next model take it
                    if r.status_code == 400 and "response_format" in body:
                        body.pop("response_format")  # some models reject JSON mode; the prompt still asks for JSON
                        body.pop("reasoning_effort", None)
                        continue
                    r.raise_for_status()
                    return r.json()["choices"][0]["message"]["content"]
            if rnd == 0 and waits:  # every model was busy: wait for the soonest budget refill, then one more pass
                await asyncio.sleep(min(60, min(waits)) + 0.5)
        raise RuntimeError("groq rate limited")
    if provider == "ollama":
        r = await c.post(
            f"{config.OLLAMA_URL.rstrip('/')}/api/chat",
            json={"model": config.OLLAMA_MODEL, "stream": False, "format": "json",
                  "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}]})
        r.raise_for_status()
        return r.json()["message"]["content"]
    if provider == "anthropic":
        r = await c.post(
            "https://api.anthropic.com/v1/messages",
            headers={"x-api-key": config.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01"},
            json={"model": config.ANTHROPIC_MODEL, "max_tokens": 8000, "system": system,
                  "messages": [{"role": "user", "content": user + "\n\nRespond with JSON only."}]})
        r.raise_for_status()
        return "".join(b.get("text", "") for b in r.json()["content"])
    raise ValueError(provider)


async def complete_json(system: str, user: str, providers: list[str] | None = None, tier: str = "creative") -> tuple[dict | None, str]:
    """Returns (parsed_json, provider_name). (None, reason) when nothing worked."""
    errors = []
    if groq_only():
        providers = ["groq"]  # one strong reader for every step: a weaker fallback model misreads briefs
    async with httpx.AsyncClient(timeout=httpx.Timeout(180.0, connect=10.0)) as c:
        # default: only providers that can take many calls; the brain opts into free Pollinations explicitly
        for p in (providers if providers is not None else keyed()):
            try:
                return _extract_json(await _call(p, system, user, c, tier)), p
            except Exception as e:  # try the next provider
                errors.append(f"{p}: {str(e)[:120]}")
    return None, "; ".join(errors) or "no LLM configured"


def keyed() -> list[str]:
    """Providers that are cheap to call many times (everything except anonymous Pollinations)."""
    return [p for p in available() if p != "pollinations" or config.POLLINATIONS_TOKEN]
