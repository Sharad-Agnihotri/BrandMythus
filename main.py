"""Hosted entry point (Embarko and similar hosts): serve the API + website on $PORT, all interfaces."""
import os

import uvicorn

from backend.app.main import app

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", "8000")), server_header=False)
