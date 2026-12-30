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
# headlines come out wittier from Qwen than from gpt-oss (which reasons better, so it judges); each has its own budget
WRITER_PREFERENCE = ["qwen/qwen3.8-27b", "qwen/qwen3-32b", "openai/gpt-oss-120b", "llama-3.3-70b-versatile"]
# Groq reserves max tokens against the limits, and Qwen may only write 1K tokens a minute: every cap is close to what the job needs
TOKENS = {"crowd": 1500, "creative": 3200, "analysis": 1800, "review": 3000, "writer": 700, "writer2": 900, "art": 3000, "judge": 2000, "vote": 60, "pen": 260,
          "thinker": 2600, "brief": 1800}
TEMPERATURE = {"crowd": 0.55, "creative": 0.8, "art": 0.9, "review": 0.3, "writer": 0.85, "writer2": 0.8, "judge": 0.2, "vote": 0.2, "pen": 0.9, "thinker": 0.8}
EFFORT = {"creative": "medium", "art": "low", "review": "medium", "writer": "low", "judge": "medium", "thinker": "medium"}


PATIENT = ("writer", "writer2", "pen", "thinker", "judge", "vote", "art", "crowd")  # the writers' room and the designer wait for its model: a weaker one writes cheap copy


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
    if tier in ("writer", "writer2", "pen", "vote"):
        order = WRITER_PREFERENCE[:3] + ["openai/gpt-oss-20b"]
    elif tier in ("brief", "crowd"):  # small jobs on the small model (the viral test's audience too): the big one has 200K tokens a day, kept for writing and the final call
        order = ["openai/gpt-oss-20b", best] + WRITER_PREFERENCE[:1]
    elif tier in ("judge", "thinker"):
        order = [best] + WRITER_PREFERENCE[:2] + ["openai/gpt-oss-20b"]
    else:
        order = [best] + [m for m in ANALYSIS_PREFERENCE if m != best] if tier in ("creative", "review", "art") else ANALYSIS_PREFERENCE + [best]
    out = []
    for m in order:
        if m in _groq_ids and m not in out:
            out.append(m)
    return [m for m in out if not dry(m)] or out or [best]


_dry: dict[str, float] = {}


def dry(model: str = "") -> bool:
    """A model that used up its free tokens for the day (they come back slowly). No name: is the main writer or judge out?"""
    if model:
        return _dry.get(model, 0) > time.time()
    return any(dry(m) for m in (WRITER_PREFERENCE[0], *_groq_pick[:1]))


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


_calls: list[tuple[float, bool]] = []  # the last answers: did the AI reply?


def _note(ok: bool) -> None:
    _calls.append((time.time(), ok))
    del _calls[:-8]


def status() -> str:
    """"ready", "limited" (a smaller model is filling in), "busy" (not answering right now) or "off"."""
    if not keyed():
        return "off"
    recent = [ok for t, ok in _calls if time.time() - t < 420][-4:]
    if len(recent) >= 2 and not any(recent):
        return "busy"
    if groq_only() and _groq_ids and all(dry(m) for m in _groq_ids if m in GROQ_PREFERENCE + ANALYSIS_PREFERENCE):
        return "busy"
    return "limited" if groq_only() and dry() else "ready"


def label() -> str:
    p = available()
    if not p:
        return "rule engine"
    return {"pollinations": "free AI" + (" (key)" if config.POLLINATIONS_TOKEN else ""), "gemini": "Gemini",
            "groq": "Groq" + (f" · {_groq_pick[0].split('/')[-1]}" if _groq_pick else ""), "ollama": "Ollama", "anthropic": "Claude"}[p[0]]


def pro() -> bool:
    """True when a fast keyed model is available - enables the full multi-step agency process."""
    return bool(keyed())


def meter(provider: str, model: str, tier: str, usage: dict) -> None:
    """One line per paid call in data/usage.jsonl (tokens in and out), so the real cost of a campaign can be added up."""
    try:
        with open(config.DATA_DIR / "usage.jsonl", "a", encoding="utf-8") as f:
            f.write(json.dumps({"t": round(time.time(), 2), "provider": provider, "model": model, "tier": tier,
                                "in": int(usage.get("prompt_tokens") or 0), "out": int(usage.get("completion_tokens") or 0)}) + "\n")
    except Exception:
        pass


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


async def _call(provider: str, system: str, user: str, c: httpx.AsyncClient, tier: str = "creative", text: bool = False) -> str:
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
                body = {"model": model, "temperature": TEMPERATURE.get(tier, 0.4),
                        "max_completion_tokens": TOKENS.get(tier, 2400), **({} if text else {"response_format": {"type": "json_object"}}),
                        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}]}
                if "gpt-oss" in model:
                    body["reasoning_effort"] = EFFORT.get(tier, "low")
                    body["max_completion_tokens"] = max(TOKENS.get(tier, 2400), 1200)  # its thinking counts too
                elif "qwen" in model and tier in ("writer", "writer2", "pen", "vote"):
                    body["reasoning_effort"] = "none"  # thinking makes it explain the joke
                if "qwen" in model:  # its free allowance is 1K answer tokens a minute: a bigger ask is always refused
                    body["max_completion_tokens"] = min(body["max_completion_tokens"], 950)
                    if tier == "art":
                        body["reasoning_effort"] = "none"
                        body.pop("response_format", None)  # a cut-off answer still holds one or two whole directions
                for attempt in range(7 if tier in PATIENT else 3):
                    r = await c.post("https://api.groq.com/openai/v1/chat/completions", headers=headers, json=body)
                    if r.status_code == 429:
                        ra = float(r.headers.get("retry-after", 5) or 5)
                        if "per day" in r.text:  # out for today: it trickles back, so don't wait for it call by call
                            _dry[model] = time.time() + max(ra, 900)
                            break
                        waits.append(ra)
                        if ra <= (45 if tier in PATIENT else 8):  # a wait on the same model beats a weaker writer or judge
                            await asyncio.sleep(ra + 0.3)
                            continue
                        break  # long wait: let the next model take it
                    if r.status_code == 413:  # too big for this model's per-minute budget: the next one takes it
                        break
                    if r.status_code == 400 and "response_format" in body:
                        body.pop("response_format")  # some models reject JSON mode; the prompt still asks for JSON
                        body.pop("reasoning_effort", None)
                        continue
                    r.raise_for_status()
                    j = r.json()
                    meter("groq", model, tier, j.get("usage") or {})
                    return j["choices"][0]["message"]["content"]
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
    if config.WRITER == "gemini" and config.GEMINI_API_KEY and tier == "creative":
        providers = ["gemini", "groq"]  # Gemini writes the copy; Groq stays the planner and checker (other tiers)
    elif groq_only():
        providers = ["groq"]  # one strong reader for every step: a weaker fallback model misreads briefs
    async with httpx.AsyncClient(timeout=httpx.Timeout(180.0, connect=10.0)) as c:
        # default: only providers that can take many calls; the brain opts into free Pollinations explicitly
        for p in (providers if providers is not None else keyed()):
            try:
                out = _extract_json(await _call(p, system, user, c, tier))
                _note(True)
                return out, p
            except Exception as e:  # try the next provider
                errors.append(f"{p}: {str(e)[:120]}")
    _note(False)
    return None, "; ".join(errors) or "no LLM configured"


async def complete_lines(system: str, user: str, tier: str = "pen") -> list[str]:
    """Plain text, one line per answer: writers think about the words instead of the brackets. Other providers answer in JSON mode."""
    async with httpx.AsyncClient(timeout=httpx.Timeout(180.0, connect=10.0)) as c:
        for p in (["groq"] if groq_only() else keyed()):
            try:
                raw = await _call(p, system, user, c, tier, text=True)
            except Exception:
                continue
            raw = re.sub(r"<think>.*?</think>", "", raw or "", flags=re.S)
            try:
                d = json.loads(raw)
                raw = "\n".join(str(x) for v in (d.values() if isinstance(d, dict) else [d]) for x in (v if isinstance(v, list) else [v]))
            except (json.JSONDecodeError, TypeError):
                pass
            out = [x.strip() for x in raw.splitlines() if x.strip()]
            if out:
                _note(True)
                return out
    _note(False)
    return []


def keyed() -> list[str]:
    """Providers that are cheap to call many times (everything except anonymous Pollinations)."""
    return [p for p in available() if p != "pollinations" or config.POLLINATIONS_TOKEN]
