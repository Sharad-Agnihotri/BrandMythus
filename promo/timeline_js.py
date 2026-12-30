"""timeline.json -> timeline.js (the film page is opened from disk, where fetch() is blocked)."""
from pathlib import Path

B = Path(__file__).parent / "build"
(B / "timeline.js").write_text("window.TL = " + (B / "timeline.json").read_text(encoding="utf-8") + ";\n", encoding="utf-8")
print("ok")
