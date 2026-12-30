"""Start BrandMythus: API + website on http://localhost:8000

Forgot the owner's password?   python run.py reset-password you@example.com"""
import os
import sys
import webbrowser

import uvicorn


def reset_password(email: str) -> None:
    """Prints a one-time link (24 hours). Only someone at this computer can run it."""
    from backend.app.team import accounts
    u = next((u for u in accounts.users() if u["email"] == email.strip().lower()), None)
    if not u:
        print("No account with that email. Accounts here:", ", ".join(x["email"] for x in accounts.users()) or "none yet")
        return
    print(f"Open this link within 24 hours to choose a new password for {u['email']}:")
    print(f"http://localhost:{os.getenv('PORT', '8000')}/login.html?reset={accounts.make_reset(u['id'])}")


def natural_voice() -> None:
    """Starts the local natural-voice service for reels when it is installed (tools/omnivoice). Reels fall back to
    the regular voices without it. Set NO_VOICE=1 to skip."""
    import subprocess
    import urllib.request
    from pathlib import Path
    here = Path(__file__).parent / "tools" / "omnivoice"
    py = here / "venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    if os.getenv("NO_VOICE") == "1" or not py.exists():
        return
    try:
        urllib.request.urlopen("http://127.0.0.1:8130/health", timeout=1)
        return  # already running
    except Exception:
        pass
    log = open(here / "server.log", "a", encoding="utf-8")
    subprocess.Popen([str(py), str(here / "server.py")], stdout=log, stderr=log, cwd=str(here.parent.parent),
                     creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "reset-password":
        reset_password(sys.argv[2])
        sys.exit()
    natural_voice()
    port = int(os.getenv("PORT", "8000"))
    if os.getenv("NO_BROWSER") != "1":
        webbrowser.open(f"http://localhost:{port}")
    uvicorn.run("backend.app.main:app", host="127.0.0.1", port=port, reload=os.getenv("RELOAD") == "1", server_header=False)
