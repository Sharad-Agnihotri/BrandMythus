"""Tests for Reel export (WebM/MP4 container detection, silent fallback, and empty upload guard)."""
import asyncio
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from backend.app.editor import doc
from backend.app.production.common import FFMPEG, RUNS_DIR


def test_export_video_rejects_empty_upload():
    async def _run():
        try:
            await doc.export_video("test-empty-export", b"", "Brand")
            raise AssertionError("Should reject empty upload")
        except ValueError as e:
            assert "empty" in str(e).lower()

    asyncio.run(_run())
    print("test_export_video_rejects_empty_upload passed!")


def test_export_video_handles_video_only_webm_and_mp4_with_audio():
    tmp = Path(tempfile.mkdtemp())
    webm = tmp / "sample_noaudio.webm"
    mp4 = tmp / "sample_audio.mp4"
    subprocess.run(
        [FFMPEG, "-y", "-f", "lavfi", "-i", "color=c=#111111:s=360x640:d=0.6", "-c:v", "libvpx", str(webm)],
        check=True, capture_output=True,
    )
    subprocess.run(
        [FFMPEG, "-y", "-f", "lavfi", "-i", "color=c=#E0A458:s=360x640:d=0.6", "-f", "lavfi", "-i", "sine=frequency=440:duration=0.6",
         "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", str(mp4)],
        check=True, capture_output=True,
    )

    run_id = "test-export-vid"
    edit_dir = RUNS_DIR / run_id / "edit"

    async def _run():
        res1 = await doc.export_video(run_id, webm.read_bytes(), "TestBrand")
        out1 = edit_dir / res1["name"]
        assert out1.exists() and out1.stat().st_size > 2000
        probe1 = subprocess.run([FFMPEG, "-hide_banner", "-i", str(out1)], capture_output=True)
        assert b"Video: h264" in probe1.stderr and b"Audio: aac" in probe1.stderr

        res2 = await doc.export_video(run_id, mp4.read_bytes(), "TestBrand")
        out2 = edit_dir / res2["name"]
        assert out2.exists() and out2.stat().st_size > 2000
        probe2 = subprocess.run([FFMPEG, "-hide_banner", "-i", str(out2)], capture_output=True)
        assert b"Video: h264" in probe2.stderr and b"Audio: aac" in probe2.stderr

    try:
        asyncio.run(_run())
    finally:
        import shutil
        shutil.rmtree(tmp, ignore_errors=True)
        shutil.rmtree(RUNS_DIR / run_id, ignore_errors=True)
    print("test_export_video_handles_video_only_webm_and_mp4_with_audio passed!")


if __name__ == "__main__":
    test_export_video_rejects_empty_upload()
    test_export_video_handles_video_only_webm_and_mp4_with_audio()
    print("ALL REEL EXPORT TESTS PASSED!")
