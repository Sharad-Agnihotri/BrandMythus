"""Shared helpers for the production desk: paths, script detection, fonts, ffmpeg."""
import asyncio
import os
import re
from pathlib import Path

import imageio_ffmpeg

from ..config import DATA_DIR, ROOT

RUNS_DIR = DATA_DIR / "runs"
FONTS_DIR = ROOT / "backend" / "assets" / "fonts"
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
W, H, FPS = 720, 1280, 30

INK, BONE, KUMKUM, HALDI = (13, 12, 10), (236, 228, 214), (208, 100, 58), (214, 166, 74)

# Unicode block -> (font family for libass, edge-tts voice A, voice B)
SCRIPTS = [
    (r"[ऀ-ॿ]", "Noto Sans Devanagari", "hi-IN-MadhurNeural", "hi-IN-SwaraNeural"),
    (r"[஀-௿]", "Noto Sans Tamil", "ta-IN-ValluvarNeural", "ta-IN-PallaviNeural"),
    (r"[ঀ-৿]", "Noto Sans Bengali", "bn-IN-BashkarNeural", "bn-IN-TanishaaNeural"),
    (r"[ఀ-౿]", "Noto Sans Telugu", "te-IN-MohanNeural", "te-IN-ShrutiNeural"),
    (r"[ಀ-೿]", "Noto Sans Kannada", "kn-IN-GaganNeural", "kn-IN-SapnaNeural"),
    (r"[ഀ-ൿ]", "Noto Sans Malayalam", "ml-IN-MidhunNeural", "ml-IN-SobhanaNeural"),
    (r"[઀-૿]", "Noto Sans Gujarati", "gu-IN-NiranjanNeural", "gu-IN-DhwaniNeural"),
    (r"[਀-੿]", "Noto Sans Gurmukhi", "hi-IN-MadhurNeural", "hi-IN-SwaraNeural"),
]
LATIN = ("Bricolage Grotesque", "en-US-AndrewMultilingualNeural", "en-US-AvaMultilingualNeural")


def script_of(text: str) -> tuple[str, str, str]:
    for pat, font, va, vb in SCRIPTS:
        if re.search(pat, text or ""):
            return font, va, vb
    return LATIN


def run_dir(run_id: str) -> Path:
    d = RUNS_DIR / run_id
    d.mkdir(parents=True, exist_ok=True)
    return d


def media_url(path: Path) -> str:
    return "/media/" + path.relative_to(RUNS_DIR).as_posix()


def spoken(text: str) -> str:
    """Dialogue as it should be voiced/captioned: drop speaker names, stage directions, *sfx* and quotes."""
    t = re.sub(r"^\s*[\w .'-]{1,24}?(\s*\([^)]*\))?\s*:\s+", "", text or "")  # "Madhu (cheery): ..."
    t = re.sub(r"\([^)]*\)|\[[^\]]*\]|\*[^*]*\*", " ", t)
    t = t.replace("“", "").replace("”", "").replace('"', "")
    return re.sub(r"\s+", " ", t).strip(" -—")


def ass_escape(text: str) -> str:
    return (text or "").replace("\\", "\\\\").replace("{", "(").replace("}", ")").replace("\n", "\\N")


def ass_time(t: float) -> str:
    h, rem = divmod(max(t, 0), 3600)
    m, s = divmod(rem, 60)
    return f"{int(h)}:{int(m):02d}:{s:05.2f}"


def ffpath(p: Path) -> str:
    """Path usable inside an ffmpeg filter argument on Windows (escape drive colon)."""
    return p.as_posix().replace(":", r"\:")


def _memory_limit() -> int:
    """The container's memory cap in bytes (cgroup v2/v1), or 0 when there isn't one (a normal PC)."""
    for f in ("/sys/fs/cgroup/memory.max", "/sys/fs/cgroup/memory/memory.limit_in_bytes"):
        try:
            v = Path(f).read_text().strip()
            if v.isdigit() and int(v) < 1 << 50:
                return int(v)
        except OSError:
            pass
    return 0


# small hosts kill ffmpeg (exit -9) when a 1080p encode buffers too much: encode lean there
LEAN = os.getenv("LEAN_FFMPEG") == "1" or bool(os.getenv("DATA_DIR")) or 0 < _memory_limit() < 3 * 1024 ** 3


def memory_now() -> dict:
    """Live memory: this process (RSS) and the whole container, in MB (zeros where the OS doesn't say)."""
    out = {"process_mb": 0, "container_mb": 0}
    try:
        for line in Path("/proc/self/status").read_text().splitlines():
            if line.startswith("VmRSS:"):
                out["process_mb"] = int(line.split()[1]) // 1024
    except OSError:
        pass
    for f in ("/sys/fs/cgroup/memory.current", "/sys/fs/cgroup/memory/memory.usage_in_bytes"):
        try:
            out["container_mb"] = int(Path(f).read_text().strip()) // (1024 * 1024)
            break
        except (OSError, ValueError):
            pass
    return out


def release_memory() -> None:
    """Give freed memory back to the OS before a big ffmpeg pass (glibc keeps it otherwise)."""
    import ctypes
    import gc
    gc.collect()
    try:
        ctypes.CDLL("libc.so.6").malloc_trim(0)
    except OSError:
        pass


def _lean(args: tuple) -> list[str]:
    if not LEAN:
        return list(args)
    swap = {"medium": "superfast", "veryfast": "superfast", "18": "23", "19": "24"}  # presets, and CRFs (only ever follow -crf)
    out = ["-filter_threads", "1", "-filter_complex_threads", "1"]
    for i, a in enumerate(args[:-1]):
        out.append(swap.get(a, a) if i and args[i - 1] in ("-preset", "-crf") else a)
    if "libx264" in args:  # one thread and almost no lookahead: the smallest memory footprint x264 has
        out += ["-threads", "1", "-x264-params", "rc-lookahead=4:ref=1:sync-lookahead=0"]
    return out + [args[-1]]


async def ffmpeg(*args: str, cwd: Path | None = None) -> None:
    if LEAN:
        release_memory()
    proc = await asyncio.create_subprocess_exec(
        FFMPEG, "-hide_banner", "-loglevel", "error", "-y", *_lean(args),
        stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE, cwd=str(cwd) if cwd else None)
    _, err = await proc.communicate()
    if proc.returncode != 0:
        raise RuntimeError(f"ffmpeg failed making {args[-1]} (exit {proc.returncode}): {err.decode(errors='ignore')[-600:]}")


async def probe_duration(path: Path) -> float:
    """Duration via ffmpeg's own stderr (no ffprobe in imageio-ffmpeg)."""
    proc = await asyncio.create_subprocess_exec(FFMPEG, "-hide_banner", "-i", str(path),
                                                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
    _, err = await proc.communicate()
    m = re.search(r"Duration: (\d+):(\d+):([\d.]+)", err.decode(errors="ignore"))
    return int(m[1]) * 3600 + int(m[2]) * 60 + float(m[3]) if m else 0.0
