# Deployed snapshot: do not edit

This folder is an exact copy of what is live at **https://nukkad.embarko.app**. It is the claimed Embarko app "nukkad", deployed on 22 November 2026.

- New work happens in the main project (`D:\creative_marketing`) and runs on localhost (`python run.py`).
- This folder only changes when the live app is deliberately redeployed. When that happens, it is replaced with the new package.
- It contains no `.env`, API keys or client data. The live app's settings (such as `GROQ_API_KEY`) live in Embarko's App setup tab.

To run this exact live version locally: open a terminal in this folder and run `python main.py`. It serves on port 8000 by default and uses the main project's `.venv`.
