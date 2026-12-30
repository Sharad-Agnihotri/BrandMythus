"""The copy language. Hinglish was retired (2026-11-23): older briefs and brands that still say "Hinglish" are written in English."""


def language(d: dict | None) -> str:
    lang = str((d or {}).get("language") or "English").strip()
    return "English" if not lang or lang.lower() == "hinglish" else lang
