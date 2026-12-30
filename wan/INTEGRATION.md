# Wan 2.1 Standalone End-to-End Video Backend (`wan/`)

Complete, zero-external-dependency backend package for **Wan 2.1** video/Reel generation.
Copy this entire `wan/` folder into any Node/TypeScript/Express project, or run it directly as a standalone microservice.

---

## Folder Contents
- `index.ts` — Main exports (`createWanRouter`, `createWanEngine`, `generateWanBlueprint`, `startWanServer`, TypeScript types)
- `router.ts` — Express Router (`/status`, `/blueprint`, `/generate`, `/jobs`, `/jobs/:jobId`, `/media/:filename`)
- `engine.ts` — Execution orchestrator (`local-gpu` Python worker, `comfyui` API, `cloud` HuggingFace / fal.ai / custom URL) + `ffmpeg` stitching + persistent `outputs/jobs.json`
- `director.ts` — Groq-powered Wan 2.1 scene prompt & caption writer (with offline deterministic fallback)
- `server.ts` — Standalone Express server entry (`npx tsx wan/server.ts`)
- `wan_worker.py` — PyTorch + Diffusers `Wan-AI/Wan2.1-T2V-1.3B-Diffusers` worker tuned for 4 GB+ laptop GPUs (`sequential_cpu_offload`, VAE tiling, self-contained `wan/cache/`)
- `setup-wan21.ps1` / `setup-wan21.sh` — One-command runtime & weight installer keeping everything inside `wan/.venv` and `wan/cache`

---

## Option A: Mount Inside an Existing Express Backend (1 Line)

Ensure `express`, `cors`, and `dotenv` are installed in your host project, then mount anywhere:

```ts
import express from 'express';
import { createWanRouter } from './wan/index.ts'; // or './wan'

const app = express();
app.use(express.json());

// Mounts /status, /blueprint, /generate, /jobs, /jobs/:jobId, /media/:filename
app.use('/api/reels', createWanRouter({ mediaBasePath: '/api/reels/media' }));
```

*(Note: If you mount at `/api/video`, pass `{ mediaBasePath: '/api/video/media' }` so generated `job.videoUrl` matches your route.)*

## Option B: Run as Standalone Microservice

```bash
cd wan
npm install
npx tsx server.ts
# Listens on http://localhost:3002/api/reels
```

---

## API Endpoints & Contracts

### 1. `GET /api/reels/status`
Checks local `.venv`, downloaded Wan 2.1 weights, ComfyUI reachability, cloud tokens, and `ffmpeg`.

### 2. `POST /api/reels/blueprint`
Fast (~1.5s) Groq scene prompt generator returning editable Wan 2.1 prompts before launching GPU renders.
```json
{
  "brand": {
    "name": "Acme Coffee",
    "summary": "Single-origin pour-over coffee gear",
    "tone": "Warm minimalist luxury",
    "differentiator": "Precision brass dripper",
    "audience": "Design-conscious home baristas",
    "platform": "Instagram Reels"
  },
  "concept": "Morning pour-over steam catching golden light",
  "sceneCount": 2,
  "aspectRatio": "9:16"
}
```

### 3. `POST /api/reels/generate` -> `202 Accepted`
Queues async background video generation + FFmpeg stitching. Accepts same body plus optional:
- `"requestedMode"`: `"auto" | "local-gpu" | "comfyui" | "cloud"`
- `"customBlueprint"`: edited blueprint from `/blueprint`
- `"framesPerScene"`: `33` (default), `"steps"`: `24`, `"fps"`: `16`, `"seed"`: `42`

### 4. `GET /api/reels/jobs/:jobId`
Poll every `2000ms` until `job.status` reaches `"completed"`, `"needs_setup"`, or `"failed"`:
- `"completed"` includes `job.videoUrl` (e.g. `"/api/reels/media/wan-..._final.mp4"`) and `job.clipUrls`.

### 5. `GET /api/reels/media/:filename`
Streams the stitched MP4 output cleanly.

### 6. `DELETE /api/reels/jobs/:jobId`
Terminates active worker if still running and deletes the job entry.

---

## Local GPU Setup (4 GB – 16 GB VRAM)

Windows PowerShell (keeps all caches inside `wan/cache`):
```powershell
powershell -ExecutionPolicy Bypass -File wan\setup-wan21.ps1
```

Linux / macOS:
```bash
bash wan/setup-wan21.sh
```
