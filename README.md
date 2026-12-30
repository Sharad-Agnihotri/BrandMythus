# BrandMythus: AI creative agency

Give BrandMythus a four-line brief. About 90 seconds later you get a **campaign kit**: one big idea with a tagline, a 20-second ad for Reels and Shorts, 4 designed posts, captions, and a client presentation, all in one download.

## Run it
```bash
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
python run.py            # opens http://localhost:8000
```
- `/` is the agency homepage: a scroll story of what we do, plus real campaigns
- `/studio.html` is Start a project: brief, then "making it", then the campaign revealed one chapter at a time
- `/pitch.html?run=…` is the client presentation (one click to PDF)

## How a campaign is made
1. **Creative director, then copy chief (two AI passes):** the director writes the insight, big idea, tagline, alternatives, reel script, post copy, photo direction and colours. The copy chief then rewrites every line sharper (`backend/app/agents/kit.py`). The photo shoot starts while the copy is being edited.
2. **Photo:** one premium AI photo used across the whole campaign, for consistency (Pollinations, free).
3. **Posts:** poster, bold statement, chat and story layouts in the campaign colours. Text is rendered with libass, so Indian scripts shape correctly (`production/kit_render.py`).
4. **Ad** (`production/motion.py`):
   - the voice is read as one continuous take (edge-tts Neerja Expressive / native voices), and every on-screen word appears the moment it is spoken
   - animated gradient scenes, a photo card and a full-bleed push-in, xfade transitions, story progress bars and an animated logo end card with a call-to-action
   - original music and sound design (`production/music.py`), ducked under the voice and loudness-normalised
   - film grain and vignette
5. **Kit:** a ZIP containing the ad, posts, photo, captions, campaign notes and subtitles.

## AI keys (all optional)
- **No key:** free Pollinations AI (a small model, limited to 1 reply / 45 s). It works, but the writing is basic.
- **Much better writing:** a free Gemini key (`GEMINI_API_KEY`) or Groq key, or a free Pollinations key (`POLLINATIONS_TOKEN`, from https://enter.pollinations.ai), which also removes the image wait and watermark.

Refresh the homepage campaigns with `python -m backend.make_showcase`.
