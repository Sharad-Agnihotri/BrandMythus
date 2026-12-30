"""The studio camera: renders the campaign's posts and reel with the same drawing engine the client sees in the Edit Room, in a
headless browser on this machine, so what is downloaded is exactly what was designed. Nothing goes over the network: every
file the page asks for is served from disk. Without a browser here, the caller uses the simpler built-in video maker."""
import asyncio
import base64
import json
import subprocess
from pathlib import Path

from .. import config
from . import music
from .common import FFMPEG, RUNS_DIR

FPS = 30
WORKERS = 3
_state: dict = {"ok": None}


def available() -> bool:
    if _state["ok"] is None:
        try:
            import playwright  # noqa: F401
            _state["ok"] = not config.NO_CAMERA
        except ImportError:
            _state["ok"] = False
    return _state["ok"]


PAGE = """<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="css/fonts.css"><link rel="stylesheet" href="css/type.css"><body>
<script src="js/render.js"></script><script src="js/worlds.js"></script>"""
SETUP = """async ([doc, audio]) => { window.DOC = doc; window.T = NKR.timeline(doc, audio); window.MEDIA = { videos: {} }; await NKR.loadWorld(doc); await NKR.loadFonts(doc.look.fonts === 'auto' ? 'loud' : doc.look.fonts);
 if (doc.reel?.style) await Promise.all(["editorial","condensed","tech","loud"].map(key => NKR.loadFonts(key)));
 const imgs = [NKR.image(doc.brand.logo), ...(doc.library || []).filter(a => !a.video).map(a => NKR.image(a.url))];
 const vids = (doc.library || []).filter(a => a.video).map(a => new Promise((res) => {
   const v = Object.assign(document.createElement('video'), { src: a.url, muted: true, playsInline: true, preload: 'auto', crossOrigin: 'anonymous' });
   const done = () => { MEDIA.videos[a.id] = v; res(); };
   v.addEventListener('loadeddata', done, { once: true });
   v.addEventListener('error', res, { once: true });
   setTimeout(res, 5000);
 }));
 await Promise.all([...imgs, ...vids]); return T.total; }"""
FRAMES = """async ([from, to, fps, W, H]) => { const cv = window.CV || (window.CV = Object.assign(document.createElement('canvas'), {width: W, height: H})), g = cv.getContext('2d'), out = [];
 const seekTo = async (el, want) => {
   if (!el || el.readyState < 1 || !isFinite(want)) return;
   const target = Math.max(0, want % (el.duration || 5));
   if (Math.abs(el.currentTime - target) < 0.015) return;
   await new Promise((res) => { const done = () => res(); const tid = setTimeout(done, 400); el.addEventListener('seeked', () => { clearTimeout(tid); done(); }, { once: true }); el.currentTime = target; });
 };
 for (let i = from; i < to; i++) {
   const t = Math.min(T.total - 0.001, i / fps);
   let k = T.scenes.findIndex((s) => t >= s.start && t < s.start + s.dur);
   if (k < 0 && t < T.endStart) k = 0;
   if (k >= 0 && t < T.endStart) {
     const sc = T.scenes[k], a = sc.s.visual && sc.s.visual.asset && MEDIA.videos[sc.s.visual.asset];
     if (a) await seekTo(a, NKR.videoTime(sc, t - sc.start, a.duration));
     if (k > 0 && t - sc.start < 0.42) {
       const prev = T.scenes[k - 1], pa = prev.s.visual && prev.s.visual.asset && MEDIA.videos[prev.s.visual.asset];
       if (pa) await seekTo(pa, NKR.videoTime(prev, prev.dur + (t - sc.start), pa.duration));
     }
   }
   g.setTransform(1,0,0,1,0,0); g.globalAlpha = 1; NKR.reel(g, W, H, DOC, T, t, MEDIA); out.push(cv.toDataURL('image/jpeg', 0.9).slice(23));
 } return out; }"""
POST = """([i, set]) => { const s = DOC[set][i], [W, H] = NKR.ASPECTS[DOC.look.aspect] || NKR.ASPECTS['4:5'], cv = Object.assign(document.createElement('canvas'), {width: W, height: H}), f = set === 'carousel' ? NKR.carousel : NKR.slide;
 f(cv.getContext('2d'), W, H, DOC, s, set === 'posts' ? 0 : i, set === 'posts' ? 1 : DOC[set].length); return cv.toDataURL('image/png').slice(22); }"""


SFX = """() => NKR.sfx ? NKR.sfx(DOC, T) : []"""
CLIP = 6.0  # seconds of a post that moves
MOVE = """async ([i, from, to, fps, W, H, dur]) => { const cv = window.CV || (window.CV = Object.assign(document.createElement('canvas'), {width: W, height: H})), g = cv.getContext('2d'), out = [];
 for (let f = from; f < to; f++) { g.setTransform(1,0,0,1,0,0); g.globalAlpha = 1; NKR.motion(g, W, H, DOC, DOC.posts[i], f / fps, dur); out.push(cv.toDataURL('image/jpeg', 0.92).slice(23)); } return out; }"""
EVENTS = """([i, dur]) => NKR.motionSfx ? NKR.motionSfx(DOC, DOC.posts[i], dur) : []"""


def _file(url: str) -> Path | None:
    u = "/" + url.split("://", 1)[-1].split("/", 1)[-1].split("?")[0] if "://" in url else url.split("?")[0]
    for prefix, root in (("/media/", RUNS_DIR), ("/library/", config.DATA_DIR / "library"), ("/uploads/", config.DATA_DIR / "uploads"), ("/fonts/", config.ROOT / "backend" / "assets" / "fonts"), ("/", config.FRONTEND_DIR)):
        if u.startswith(prefix):
            p = (root / u[len(prefix):]).resolve()
            return p if p.is_file() and Path(root).resolve() in p.parents else None
    return None


def _local_server():
    """Lightweight in-process HTTP server with Range support so Chromium loads MP4 videos directly without Node IPC OOM."""
    import contextlib
    import http.server
    import mimetypes
    import socketserver
    import threading

    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def do_GET(self):
            path = self.path.split("?")[0]
            if path == "/camera":
                data = PAGE.encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return
            f = _file(path)
            if not f:
                self.send_response(404)
                self.end_headers()
                return
            size = f.stat().st_size
            ctype, _ = mimetypes.guess_type(str(f))
            if not ctype:
                ctype = "video/mp4" if f.suffix.lower() == ".mp4" else "application/octet-stream"
            rng = self.headers.get("Range")
            if rng and rng.startswith("bytes="):
                spec = rng[6:].split(",")[0].strip()
                a, _, b = spec.partition("-")
                start = int(a) if a else 0
                end = int(b) if b else size - 1
                end = min(end, size - 1)
                if start >= size or start > end:
                    self.send_response(416)
                    self.send_header("Content-Range", f"bytes */{size}")
                    self.end_headers()
                    return
                length = end - start + 1
                self.send_response(206)
                self.send_header("Content-Type", ctype)
                self.send_header("Accept-Ranges", "bytes")
                self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
                self.send_header("Content-Length", str(length))
                self.end_headers()
                try:
                    with f.open("rb") as fp:
                        fp.seek(start)
                        rem = length
                        while rem > 0:
                            chunk = fp.read(min(65536, rem))
                            if not chunk:
                                break
                            self.wfile.write(chunk)
                            rem -= len(chunk)
                except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                    pass
            else:
                self.send_response(200)
                self.send_header("Content-Type", ctype)
                self.send_header("Accept-Ranges", "bytes")
                self.send_header("Content-Length", str(size))
                self.end_headers()
                try:
                    with f.open("rb") as fp:
                        while True:
                            chunk = fp.read(65536)
                            if not chunk:
                                break
                            self.wfile.write(chunk)
                except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                    pass

    class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
        daemon_threads = True

    @contextlib.contextmanager
    def ctx():
        srv = Server(("127.0.0.1", 0), Handler)
        th = threading.Thread(target=srv.serve_forever, daemon=True)
        th.start()
        try:
            yield f"http://127.0.0.1:{srv.server_address[1]}"
        finally:
            srv.shutdown()
            srv.server_close()

    return ctx()


async def _open(p):
    errs = []
    for kw in ({}, {"channel": "chrome"}, {"channel": "msedge"}):
        try:
            return await p.chromium.launch(args=["--disable-gpu"] if not kw else [], **kw)
        except Exception as e:
            errs.append(str(e)[:80])
    raise RuntimeError("no browser: " + " / ".join(errs))


async def _page(br, doc: dict, audio: dict | None, base_url: str | None = None):
    pg = await br.new_page()
    if base_url:
        await pg.goto(f"{base_url}/camera")
    else:
        async def serve(route):
            if route.request.url.endswith("/camera"):
                return await route.fulfill(body=PAGE, content_type="text/html")
            f = _file(route.request.url)
            await (route.fulfill(path=str(f)) if f else route.fulfill(status=404, body=""))
        await pg.route("**/*", lambda r: serve(r) if r.request.url.startswith("http://studio.local/") else r.abort())
        await pg.goto("http://studio.local/camera")
    total = await pg.evaluate(SETUP, [doc, audio])
    return pg, total


async def _posts(doc: dict, out: Path) -> list[Path]:
    from playwright.async_api import async_playwright
    async with async_playwright() as p:
        br = await _open(p)
        pg, _ = await _page(br, doc, None)
        if doc.get("worlds"):  # the design check: a piece that overlaps or won't read on a phone is made as something else
            doc["worlds"] = await pg.evaluate("() => { try { NKR.tune(DOC); } catch (e) { console.error(e); } return DOC.worlds; }")
        files = []
        for i, s in enumerate(doc["posts"]):
            data = await pg.evaluate(POST, [i, "posts"])
            f = out / f"{i + 1}-{s.get('type') or 'post'}.png"
            f.write_bytes(base64.b64decode(data))
            files.append(f)
        await br.close()
    return files


async def _reel(doc: dict, audio: dict, base: Path, out: Path, poster: Path, W: int, H: int) -> float:
    from playwright.async_api import async_playwright
    base.mkdir(parents=True, exist_ok=True)
    has_video = any((s.get("visual") or {}).get("type") == "video" for s in (doc.get("reel") or {}).get("scenes") or [])
    workers = 1 if has_video else WORKERS
    with _local_server() as base_url:
        async with async_playwright() as p:
            br = await _open(p)
            pages = [await _page(br, doc, audio, base_url) for _ in range(workers)]
            total = pages[0][1]
            n = round(total * FPS)
            cuts = [round(n * k / workers) for k in range(workers + 1)]

            async def part(k: int) -> Path:
                seg = base / f"cam-{k}.mp4"
                ff = subprocess.Popen([FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-f", "image2pipe", "-framerate", str(FPS), "-c:v", "mjpeg", "-i", "-", "-c:v", "libx264", "-preset", "veryfast", "-crf", "17",
                                       "-pix_fmt", "yuv420p", "-r", str(FPS), str(seg)], stdin=subprocess.PIPE, stderr=subprocess.PIPE)
                for a in range(cuts[k], cuts[k + 1], 10):
                    for f in await pages[k][0].evaluate(FRAMES, [a, min(a + 10, cuts[k + 1]), FPS, W, H]):
                        ff.stdin.write(base64.b64decode(f))
                ff.stdin.close()
                err = ff.stderr.read()
                if ff.wait():
                    raise RuntimeError(err.decode(errors="ignore")[-200:])
                return seg
            segs = await asyncio.gather(*[part(k) for k in range(workers)])
            first = await pages[0][0].evaluate(FRAMES, [round(min(1.6, total / 3) * FPS), round(min(1.6, total / 3) * FPS) + 1, FPS, W, H])
            poster.write_bytes(base64.b64decode(first[0]))
            events = await pages[0][0].evaluate(SFX)
            await br.close()
    lst = base / "cam.txt"
    lst.write_text("".join(f"file '{s.name}'\n" for s in segs))
    snd, filt, maps = [], "", []
    fx = base / "cam-sfx.wav"
    if events:
        await asyncio.to_thread(music.sfx, events, total, fx)
    media = lambda u: str(RUNS_DIR / u.removeprefix("/media/"))
    if audio.get("music"):
        snd += ["-i", media(audio["music"])]
    if audio.get("voice"):
        snd += ["-i", media(audio["voice"]["url"])]
    # Match the editor: place each voice line at the start of its own timed shot.
    filters, inputs = [], []
    if audio.get("music"):
        inputs.append("[1:a]")
    if audio.get("voice"):
        take = audio["voice"]
        voice_in = len(snd) // 2
        pieces = []
        for i, start in enumerate(take["starts"]):
            stop = take["starts"][i+1] if i+1 < len(take["starts"]) else take["duration"]
            lead = 0 if i else .12
            at = round((audio["starts"][i] + lead)*1000)
            stop = min(stop, start + max(.1, audio["durs"][i]-lead))
            filters.append(f"[{voice_in}:a]atrim=start={start}:end={stop},asetpts=PTS-STARTPTS,adelay={at}:all=1[line{i}]")
            pieces.append(f"[line{i}]")
        filters.append("".join(pieces) + f"amix=inputs={len(pieces)}:normalize=0,apad=whole_dur={total}[speech]")
        if inputs:
            filters += ["[speech]asplit=2[key][spoken]",
                        "[1:a]volume=0.5[bed]",
                        "[bed][key]sidechaincompress=threshold=0.025:ratio=9:attack=8:release=380[ducked]"]
            inputs = ["[ducked]", "[spoken]"]
        else:
            inputs = ["[speech]"]
    if events:
        snd += ["-i", str(fx)]
        inputs.append(f"[{len(snd)//2}:a]")
    if inputs:
        filters.append("".join(inputs) + f"amix=inputs={len(inputs)}:duration=longest:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=9[a]")
        filt = ";".join(filters)
    maps = ["-filter_complex", filt, "-map", "0:v", "-map", "[a]", "-c:a", "aac", "-b:a", "160k", "-ar", "48000"] if filt else ["-map", "0:v"]
    r = subprocess.run([FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(lst), *snd, *maps, "-t", f"{total:.3f}", "-c:v", "libx264", "-preset", "medium", "-crf", "23",
                        "-maxrate", "4500k", "-bufsize", "9000k", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(out)], capture_output=True)
    for f in [*segs, lst, fx]:
        f.unlink(missing_ok=True)
    if r.returncode:
        raise RuntimeError(r.stderr.decode(errors="ignore")[-300:])
    return total


def _run(coro):
    """The browser gets its own event loop in its own thread, whatever loop the server runs on."""
    return asyncio.to_thread(lambda: asyncio.run(coro))


async def posts(doc: dict, out: Path) -> list[Path]:
    """The finished posts. A piece that fails the design check is remade, and the document remembers it."""
    d = json.loads(json.dumps(doc))
    files = await _run(_posts(d, out))
    if d.get("worlds"):
        doc["worlds"] = d["worlds"]
    return files


async def _motion(doc: dict, out: Path, which: list[int]) -> list[Path]:
    from playwright.async_api import async_playwright
    W, H = {"4:5": (1080, 1350), "1:1": (1080, 1080), "9:16": (1080, 1920)}.get(doc["look"].get("aspect"), (1080, 1350))
    n = round(CLIP * FPS)
    async with async_playwright() as p:
        br = await _open(p)

        async def one(i: int) -> Path:
            pg, _ = await _page(br, doc, None)
            f, fx = out / f"{i + 1}-{doc['posts'][i].get('type') or 'post'}-moving.mp4", out / f"fx{i}.wav"
            music.sfx(await pg.evaluate(EVENTS, [i, CLIP]), CLIP, fx)
            ff = subprocess.Popen([FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-f", "image2pipe", "-framerate", str(FPS), "-c:v", "mjpeg", "-i", "-", "-i", str(fx), "-t", str(CLIP), "-c:v", "libx264", "-preset", "fast",
                                   "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", str(f)], stdin=subprocess.PIPE, stderr=subprocess.PIPE)
            for a in range(0, n, 10):
                for im in await pg.evaluate(MOVE, [i, a, min(a + 10, n), FPS, W, H, CLIP]):
                    ff.stdin.write(base64.b64decode(im))
            ff.stdin.close()
            err = ff.stderr.read()
            fx.unlink(missing_ok=True)
            if ff.wait():
                raise RuntimeError(err.decode(errors="ignore")[-200:])
            await pg.close()
            return f
        files = await asyncio.gather(*[one(i) for i in which])
        await br.close()
    return list(files)


async def motion(doc: dict, out: Path, which: list[int] | None = None) -> list[Path]:
    """The posts as short clips: the same designs, arriving piece by piece."""
    return await _run(_motion(json.loads(json.dumps(doc)), out, which if which is not None else list(range(len(doc["posts"])))))


async def reel(doc: dict, audio: dict, base: Path, name: str = "reel") -> dict:
    W, H = {"9:16": (1080, 1920), "4:5": (1080, 1350), "1:1": (1080, 1080)}.get(doc["reel"].get("aspect"), (1080, 1920))
    out, poster = base / f"{name}.mp4", base / f"{name}_poster.jpg"
    total = await _run(_reel(json.loads(json.dumps(doc)), audio, base, out, poster, W, H))
    return {"path": out, "poster": poster, "duration": round(total, 1)}
