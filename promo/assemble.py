"""Frames + voice-over + score -> final MP4 (H.264 1080p30, AAC 48 kHz, -14 LUFS)."""
import json, subprocess
from pathlib import Path

import imageio_ffmpeg

HERE = Path(__file__).parent
B = HERE / "build"
TL = json.loads((B / "timeline.json").read_text(encoding="utf-8"))
FF = imageio_ffmpeg.get_ffmpeg_exe()
OUT = HERE / "nukkad-film.mp4"

args = [FF, "-hide_banner", "-loglevel", "error", "-y", "-framerate", "30", "-i", str(B / "frames" / "%05d.jpg"), "-i", str(B / "score.wav")]
for l in TL["lines"]:
    args += ["-i", str(B / l["file"])]
n = len(TL["lines"])
parts = [f"[{i + 2}:a]aresample=48000,adelay={int(l['start'] * 1000)}|{int(l['start'] * 1000)},volume=1.0[v{i}]" for i, l in enumerate(TL["lines"])]
vo = "".join(f"[v{i}]" for i in range(n)) + f"amix=inputs={n}:normalize=0,highpass=f=80,acompressor=threshold=-18dB:ratio=3:attack=5:release=120,aformat=channel_layouts=stereo,asplit=2[vo][key]"
music = "[1:a]aresample=48000,aformat=channel_layouts=stereo,volume=0.62[m];[m][key]sidechaincompress=threshold=0.03:ratio=6:attack=15:release=450[md]"
mix = f"[md][vo]amix=inputs=2:normalize=0:duration=longest,atrim=0:{TL['total']:.3f},loudnorm=I=-14:TP=-1.5:LRA=10,aformat=channel_layouts=stereo[a]"
args += ["-filter_complex", ";".join(parts + [vo, music, mix]), "-map", "0:v", "-map", "[a]", "-vf", "scale=in_range=pc:out_range=tv,format=yuv420p", "-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
         "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "256k", "-ar", "48000", "-ac", "2",
         "-movflags", "+faststart", "-t", f"{TL['total']:.3f}", str(OUT)]
subprocess.run(args, check=True)
print("film", OUT)
