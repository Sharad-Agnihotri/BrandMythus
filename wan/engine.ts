import { execFile, spawn, type ChildProcess } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { generateWanBlueprint } from './director.ts';
import type {
  WanAspectRatio,
  WanBackendMode,
  WanEngineConfig,
  WanEngineStatus,
  WanGenerateRequest,
  WanReelJob,
  WanReelScene,
} from './types.ts';

const execFileAsync = promisify(execFile);

const WAN_DIR = path.dirname(fileURLToPath(import.meta.url));
const WAN_WORKER = path.join(WAN_DIR, 'wan_worker.py');

function resolveDimensions(aspect: WanAspectRatio): { width: number; height: number } {
  if (aspect === '16:9') return { width: 832, height: 480 };
  if (aspect === '1:1') return { width: 480, height: 480 };
  return { width: 480, height: 832 };
}

function findVenvPython(wanDir: string): string {
  const winPy = path.join(wanDir, '.venv', 'Scripts', 'python.exe');
  if (existsSync(winPy)) return winPy;
  const posixPy = path.join(wanDir, '.venv', 'bin', 'python');
  if (existsSync(posixPy)) return posixPy;
  return winPy;
}

function hasCachedWanWeights(hfCacheDir: string): boolean {
  if (!existsSync(hfCacheDir)) return false;
  try {
    const entries = readdirSync(hfCacheDir, { recursive: true }) as string[];
    return entries.some(
      (entry) =>
        typeof entry === 'string' &&
        (entry.includes('Wan2.1') || entry.endsWith('.safetensors'))
    );
  } catch {
    return false;
  }
}

async function checkCommandExists(cmd: string): Promise<boolean> {
  try {
    await execFileAsync(cmd, ['-version'], { timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

async function checkComfyReachable(comfyUrl: string): Promise<boolean> {
  try {
    const res = await fetch(`${comfyUrl.replace(/\/+$/, '')}/system_stats`, {
      signal: AbortSignal.timeout(1500),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function createWanEngine(config: WanEngineConfig = {}) {
  const mediaBasePath = (config.mediaBasePath || '/api/reels/media').replace(/\/+$/, '');
  const cacheDir = path.resolve(
    config.cacheDir || process.env.WAN_CACHE_DIR || path.join(WAN_DIR, 'cache')
  );
  const hfCacheDir = path.join(cacheDir, 'huggingface');
  const outputDir = path.resolve(
    config.outputDir || process.env.WAN_OUTPUT_DIR || path.join(WAN_DIR, 'outputs')
  );
  const jobsStorePath = path.join(outputDir, 'jobs.json');
  const venvPython = findVenvPython(WAN_DIR);

  const jobs = new Map<string, WanReelJob>();
  const activeProcesses = new Map<string, ChildProcess>();

  function loadPersistedJobs(): void {
    try {
      mkdirSync(outputDir, { recursive: true });
      if (!existsSync(jobsStorePath)) return;
      const list = JSON.parse(readFileSync(jobsStorePath, 'utf8')) as WanReelJob[];
      for (const job of list) {
        if (
          job.status === 'queued' ||
          job.status === 'scripting' ||
          job.status === 'rendering' ||
          job.status === 'stitching'
        ) {
          job.status = 'failed';
          job.error = 'Server restarted while render was running.';
          job.stageLabel = 'Interrupted by restart';
        }
        jobs.set(job.id, job);
      }
    } catch {
      // Ignore corrupt store
    }
  }

  function persistJobs(): void {
    try {
      mkdirSync(outputDir, { recursive: true });
      const recent = Array.from(jobs.values())
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 50);
      writeFileSync(jobsStorePath, JSON.stringify(recent, null, 2), 'utf8');
    } catch {
      // Ignore write failures
    }
  }

  loadPersistedJobs();

  function updateJob(id: string, patch: Partial<WanReelJob>): WanReelJob | null {
    const existing = jobs.get(id);
    if (!existing) return null;
    const next: WanReelJob = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    jobs.set(id, next);
    persistJobs();
    return next;
  }

  async function getStatus(): Promise<WanEngineStatus> {
    const comfyUrl = (
      config.comfyUrl ||
      process.env.WAN_COMFY_URL ||
      'http://127.0.0.1:8188'
    ).trim();

    const [comfyReachable, ffmpegAvailable] = await Promise.all([
      checkComfyReachable(comfyUrl),
      checkCommandExists('ffmpeg'),
    ]);

    const localWorkerPresent = existsSync(WAN_WORKER);
    const localVenvReady = existsSync(venvPython);
    const localModelCached = hasCachedWanWeights(hfCacheDir);

    const cloudProvider: WanEngineStatus['cloudProvider'] = process.env.WAN_CLOUD_URL?.trim()
      ? 'custom'
      : process.env.HF_TOKEN?.trim()
        ? 'huggingface'
        : process.env.FAL_KEY?.trim()
          ? 'fal'
          : 'none';
    const cloudConfigured = cloudProvider !== 'none';

    const localReady = localWorkerPresent && localVenvReady && localModelCached;
    const recommendedMode: WanBackendMode = localReady
      ? 'local-gpu'
      : comfyReachable
        ? 'comfyui'
        : cloudConfigured
          ? 'cloud'
          : 'local-gpu';

    const setupCommand =
      process.platform === 'win32'
        ? `powershell -ExecutionPolicy Bypass -File "${path.join(WAN_DIR, 'setup-wan21.ps1')}"`
        : `bash "${path.join(WAN_DIR, 'setup-wan21.sh')}"`;

    return {
      localWorkerPresent,
      localVenvReady,
      localModelCached,
      comfyReachable,
      comfyUrl,
      cloudConfigured,
      cloudProvider,
      ffmpegAvailable,
      recommendedMode,
      ready: localReady || comfyReachable || cloudConfigured,
      wanDir: WAN_DIR,
      cacheDir,
      outputDir,
      setupCommand,
    };
  }

  async function renderSceneLocalGpu(
    jobId: string,
    scene: WanReelScene,
    outputPath: string,
    opts: { width: number; height: number; frames: number; steps: number; fps: number; seed?: number },
    onProgress: (pct: number, detail: string) => void
  ): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const workerArgs = [
        WAN_WORKER,
        '--prompt',
        scene.visualPrompt,
        '--negative-prompt',
        scene.negativePrompt,
        '--output',
        outputPath,
        '--width',
        String(opts.width),
        '--height',
        String(opts.height),
        '--frames',
        String(opts.frames),
        '--steps',
        String(opts.steps),
        '--fps',
        String(opts.fps),
      ];
      if (typeof opts.seed === 'number' && opts.seed >= 0) {
        workerArgs.push('--seed', String(opts.seed));
      }

      const child = spawn(venvPython, workerArgs, {
        cwd: WAN_DIR,
        windowsHide: true,
        env: {
          ...process.env,
          WAN_CACHE_DIR: cacheDir,
        },
      });
      activeProcesses.set(jobId, child);

      let stderrBuf = '';
      let stdoutRem = '';

      child.stdout.on('data', (chunk: Buffer) => {
        stdoutRem += chunk.toString('utf8');
        const lines = stdoutRem.split(/\r?\n/);
        stdoutRem = lines.pop() ?? '';
        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            const msg = JSON.parse(line) as { progress?: number; detail?: string };
            if (typeof msg.progress === 'number') {
              onProgress(msg.progress, msg.detail || 'Rendering on local GPU');
            }
          } catch {
            // Ignore plain stdout lines
          }
        }
      });

      child.stderr.on('data', (chunk: Buffer) => {
        stderrBuf += chunk.toString('utf8');
      });

      child.on('error', (err) => {
        activeProcesses.delete(jobId);
        reject(err);
      });

      child.on('close', (code) => {
        activeProcesses.delete(jobId);
        if (code === 0 && existsSync(outputPath)) {
          resolve();
        } else {
          reject(new Error(stderrBuf.trim() || `Wan 2.1 worker exited with code ${code}`));
        }
      });
    });
  }

  async function renderSceneComfyUI(
    scene: WanReelScene,
    outputPath: string,
    comfyUrl: string,
    opts: { width: number; height: number; frames: number; steps: number; fps: number; seed?: number }
  ): Promise<void> {
    const baseUrl = comfyUrl.replace(/\/+$/, '');
    const prefix = `wan_${Date.now()}_${scene.index}`;
    const workflow = {
      '1': {
        class_type: 'CLIPLoader',
        inputs: {
          clip_name: process.env.WAN_COMFY_CLIP || 'umt5_xxl_fp8_e4m3fn_scaled.safetensors',
          type: 'wan',
        },
      },
      '2': {
        class_type: 'CLIPTextEncode',
        inputs: { text: scene.visualPrompt, clip: ['1', 0] },
      },
      '3': {
        class_type: 'CLIPTextEncode',
        inputs: { text: scene.negativePrompt, clip: ['1', 0] },
      },
      '4': {
        class_type: 'UNETLoader',
        inputs: {
          unet_name: process.env.WAN_COMFY_UNET || 'wan2.1_t2v_1.3B_bf16.safetensors',
          weight_dtype: 'fp8_e4m3fn',
        },
      },
      '5': {
        class_type: 'VAELoader',
        inputs: { vae_name: process.env.WAN_COMFY_VAE || 'wan_2.1_vae.safetensors' },
      },
      '6': {
        class_type: 'EmptyHunyuanLatentVideo',
        inputs: { width: opts.width, height: opts.height, length: opts.frames, batch_size: 1 },
      },
      '7': {
        class_type: 'KSampler',
        inputs: {
          seed:
            typeof opts.seed === 'number' && opts.seed >= 0
              ? opts.seed
              : Math.floor(Math.random() * 1_000_000_000),
          steps: opts.steps,
          cfg: 6,
          sampler_name: 'uni_pc',
          scheduler: 'simple',
          denoise: 1,
          model: ['4', 0],
          positive: ['2', 0],
          negative: ['3', 0],
          latent_image: ['6', 0],
        },
      },
      '8': {
        class_type: 'VAEDecode',
        inputs: { samples: ['7', 0], vae: ['5', 0] },
      },
      '9': {
        class_type: 'SaveVideo',
        inputs: { images: ['8', 0], fps: opts.fps, format: 'mp4', filename_prefix: prefix },
      },
    };

    const queueRes = await fetch(`${baseUrl}/prompt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: workflow }),
    });
    if (!queueRes.ok) {
      throw new Error(`ComfyUI rejected Wan 2.1 workflow (${queueRes.status}).`);
    }

    const { prompt_id: promptId } = (await queueRes.json()) as { prompt_id: string };
    for (let i = 0; i < 400; i++) {
      await new Promise((r) => setTimeout(r, 3000));
      const histRes = await fetch(`${baseUrl}/history/${promptId}`);
      if (!histRes.ok) continue;
      const hist = (await histRes.json()) as Record<
        string,
        {
          outputs?: Record<
            string,
            { videos?: Array<{ filename: string; subfolder?: string; type?: string }> }
          >;
        }
      >;
      const videos = hist[promptId]?.outputs?.['9']?.videos;
      if (videos && videos.length > 0) {
        const vid = videos[0];
        const dl = await fetch(
          `${baseUrl}/view?filename=${encodeURIComponent(vid.filename)}&subfolder=${encodeURIComponent(vid.subfolder || '')}&type=${encodeURIComponent(vid.type || 'output')}`
        );
        if (!dl.ok) throw new Error('Failed downloading video from ComfyUI.');
        writeFileSync(outputPath, Buffer.from(await dl.arrayBuffer()));
        return;
      }
    }
    throw new Error('ComfyUI render timed out.');
  }

  async function renderSceneCloud(
    scene: WanReelScene,
    outputPath: string,
    cloudProvider: WanEngineStatus['cloudProvider'],
    opts: { width: number; height: number; frames: number }
  ): Promise<void> {
    if (cloudProvider === 'huggingface' && process.env.HF_TOKEN?.trim()) {
      const modelId = process.env.HF_WAN_MODEL?.trim() || 'Wan-AI/Wan2.1-T2V-1.3B';
      const res = await fetch(`https://router.huggingface.co/hf-inference/models/${modelId}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.HF_TOKEN.trim()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          inputs: scene.visualPrompt,
          parameters: {
            negative_prompt: scene.negativePrompt,
            width: opts.width,
            height: opts.height,
            num_frames: opts.frames,
          },
        }),
      });
      if (!res.ok) {
        const err = await res.text();
        throw new Error(`HuggingFace Wan 2.1 failed (${res.status}): ${err.slice(0, 220)}`);
      }
      writeFileSync(outputPath, Buffer.from(await res.arrayBuffer()));
      return;
    }

    if (cloudProvider === 'fal' && process.env.FAL_KEY?.trim()) {
      const res = await fetch('https://fal.run/fal-ai/wan-t2v', {
        method: 'POST',
        headers: {
          Authorization: `Key ${process.env.FAL_KEY.trim()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          prompt: scene.visualPrompt,
          negative_prompt: scene.negativePrompt,
          aspect_ratio: opts.width < opts.height ? '9:16' : opts.width > opts.height ? '16:9' : '1:1',
        }),
      });
      if (!res.ok) {
        const err = await res.text();
        throw new Error(`fal.ai Wan 2.1 failed (${res.status}): ${err.slice(0, 220)}`);
      }
      const data = (await res.json()) as { video?: { url?: string } };
      if (!data.video?.url) {
        throw new Error('fal.ai Wan 2.1 did not return a video URL.');
      }
      const videoRes = await fetch(data.video.url);
      if (!videoRes.ok) throw new Error('Failed downloading video from fal.ai.');
      writeFileSync(outputPath, Buffer.from(await videoRes.arrayBuffer()));
      return;
    }

    if (cloudProvider === 'custom' && process.env.WAN_CLOUD_URL?.trim()) {
      const res = await fetch(process.env.WAN_CLOUD_URL.trim(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: scene.visualPrompt,
          negative_prompt: scene.negativePrompt,
          width: opts.width,
          height: opts.height,
          frames: opts.frames,
        }),
      });
      if (!res.ok) {
        throw new Error(`Custom Wan 2.1 endpoint failed (${res.status}).`);
      }
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = (await res.json()) as { videoUrl?: string };
        if (!data.videoUrl) throw new Error('Custom endpoint JSON missing videoUrl.');
        const dl = await fetch(data.videoUrl);
        if (!dl.ok) throw new Error('Failed downloading videoUrl from custom endpoint.');
        writeFileSync(outputPath, Buffer.from(await dl.arrayBuffer()));
      } else {
        writeFileSync(outputPath, Buffer.from(await res.arrayBuffer()));
      }
      return;
    }

    throw new Error('Cloud Wan 2.1 requires HF_TOKEN, FAL_KEY, or WAN_CLOUD_URL.');
  }

  async function stitchClips(clipPaths: string[], finalPath: string): Promise<void> {
    if (clipPaths.length === 1) {
      await execFileAsync('ffmpeg', ['-y', '-i', clipPaths[0], '-c', 'copy', finalPath]);
      return;
    }
    const listFile = finalPath.replace(/\.mp4$/, '_concat.txt');
    const lines = clipPaths
      .map((p) => `file '${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`)
      .join('\n');
    writeFileSync(listFile, lines, 'utf8');

    await execFileAsync('ffmpeg', [
      '-y',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      listFile,
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      finalPath,
    ]);
  }

  async function startJob(req: WanGenerateRequest): Promise<WanReelJob> {
    mkdirSync(outputDir, { recursive: true });
    const statusSnapshot = await getStatus();
    const id = `wan-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const aspectRatio: WanAspectRatio =
      req.aspectRatio || req.customBlueprint?.aspectRatio || '9:16';
    const { width, height } = resolveDimensions(aspectRatio);
    const frames = Number(req.framesPerScene) || 33;
    const steps = Number(req.steps) || 24;
    const fps = Number(req.fps) || 16;

    const requested = req.requestedMode || 'auto';
    const backendUsed: WanBackendMode =
      requested === 'auto' ? statusSnapshot.recommendedMode : requested;

    const initialJob: WanReelJob = {
      id,
      brandName: req.brand.name,
      status: 'scripting',
      backendUsed,
      aspectRatio,
      width,
      height,
      progress: 6,
      stageLabel: 'Drafting Wan 2.1 scene plan with Groq...',
      blueprint: req.customBlueprint,
      clipUrls: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    jobs.set(id, initialJob);
    persistJobs();

    void (async () => {
      try {
        const blueprint =
          req.customBlueprint ||
          (await generateWanBlueprint({
            brand: req.brand,
            concept: req.concept,
            sceneCount: req.sceneCount ?? 1,
            aspectRatio,
          }));

        updateJob(id, {
          blueprint,
          progress: 14,
          stageLabel: 'Scene blueprint ready. Checking Wan 2.1 runtime...',
        });

        const localReady =
          statusSnapshot.localWorkerPresent &&
          statusSnapshot.localVenvReady &&
          statusSnapshot.localModelCached;

        if (backendUsed === 'local-gpu' && !localReady) {
          updateJob(id, {
            status: 'needs_setup',
            progress: 14,
            stageLabel: 'Scene blueprint ready — local Wan 2.1 weights not installed yet.',
            setupHint: `Run "${statusSnapshot.setupCommand}" once to install PyTorch CUDA + Wan 2.1 (1.3B) inside ${WAN_DIR}.`,
          });
          return;
        }

        if (backendUsed === 'comfyui' && !statusSnapshot.comfyReachable) {
          updateJob(id, {
            status: 'needs_setup',
            stageLabel: `ComfyUI not reachable at ${statusSnapshot.comfyUrl}.`,
            setupHint: 'Start ComfyUI with --lowvram or switch mode to local-gpu / cloud.',
          });
          return;
        }

        if (backendUsed === 'cloud' && !statusSnapshot.cloudConfigured) {
          updateJob(id, {
            status: 'needs_setup',
            stageLabel: 'Cloud Wan 2.1 credentials missing.',
            setupHint: 'Set HF_TOKEN, FAL_KEY, or WAN_CLOUD_URL in your environment.',
          });
          return;
        }

        updateJob(id, {
          status: 'rendering',
          progress: 18,
          stageLabel: `Rendering ${blueprint.scenes.length} scene(s) with Wan 2.1 (${backendUsed})...`,
        });

        const clipPaths: string[] = [];
        const clipUrls: string[] = [];
        const total = blueprint.scenes.length;

        for (let i = 0; i < total; i++) {
          if (!jobs.has(id)) return;
          const scene = blueprint.scenes[i];
          const clipName = `${id}_scene_${scene.index}.mp4`;
          const clipPath = path.join(outputDir, clipName);
          const basePct = 18 + Math.round((i / total) * 68);
          const spanPct = Math.round(68 / total);

          updateJob(id, {
            progress: basePct,
            stageLabel: `Rendering scene ${i + 1}/${total} via ${backendUsed}...`,
          });

          if (backendUsed === 'local-gpu') {
            await renderSceneLocalGpu(
              id,
              scene,
              clipPath,
              { width, height, frames, steps, fps, seed: req.seed },
              (workerPct, detail) => {
                updateJob(id, {
                  progress: Math.min(86, basePct + Math.round((workerPct / 100) * spanPct)),
                  stageLabel: `Scene ${i + 1}/${total}: ${detail}`,
                });
              }
            );
          } else if (backendUsed === 'comfyui') {
            await renderSceneComfyUI(scene, clipPath, statusSnapshot.comfyUrl, {
              width,
              height,
              frames,
              steps,
              fps,
              seed: req.seed,
            });
          } else {
            await renderSceneCloud(scene, clipPath, statusSnapshot.cloudProvider, {
              width,
              height,
              frames,
            });
          }

          clipPaths.push(clipPath);
          clipUrls.push(`${mediaBasePath}/${clipName}`);
          updateJob(id, { clipUrls: [...clipUrls] });
        }

        const finalName = `${id}_final.mp4`;
        const finalPath = path.join(outputDir, finalName);

        if (statusSnapshot.ffmpegAvailable) {
          updateJob(id, {
            status: 'stitching',
            progress: 92,
            stageLabel: 'Stitching scenes with FFmpeg...',
          });
          await stitchClips(clipPaths, finalPath);
          updateJob(id, {
            status: 'completed',
            progress: 100,
            stageLabel: 'Wan 2.1 video ready',
            videoUrl: `${mediaBasePath}/${finalName}`,
            outputFilePath: finalPath,
          });
        } else {
          updateJob(id, {
            status: 'completed',
            progress: 100,
            stageLabel: 'Wan 2.1 render complete',
            videoUrl: clipUrls[0],
            outputFilePath: clipPaths[0],
          });
        }
      } catch (err) {
        if (!jobs.has(id)) return;
        const message = err instanceof Error ? err.message : 'Wan 2.1 generation failed';
        updateJob(id, {
          status: 'failed',
          error: message,
          stageLabel: 'Render failed',
        });
      }
    })();

    return initialJob;
  }

  function getJob(id: string): WanReelJob | null {
    return jobs.get(id) ?? null;
  }

  function listJobs(): WanReelJob[] {
    return Array.from(jobs.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
  }

  function deleteJob(id: string): boolean {
    const child = activeProcesses.get(id);
    if (child && !child.killed) {
      child.kill();
      activeProcesses.delete(id);
    }
    const existing = jobs.get(id);
    if (!existing) return false;
    jobs.delete(id);
    if (existing.outputFilePath && existsSync(existing.outputFilePath)) {
      try {
        unlinkSync(existing.outputFilePath);
      } catch {
        // Ignore cleanup failure
      }
    }
    persistJobs();
    return true;
  }

  function resolveMediaFile(filename: string): string | null {
    if (!/^[a-zA-Z0-9._-]+\.mp4$/.test(filename)) return null;
    const target = path.join(outputDir, path.basename(filename));
    return existsSync(target) ? target : null;
  }

  return {
    getStatus,
    generateBlueprint: generateWanBlueprint,
    startJob,
    getJob,
    listJobs,
    deleteJob,
    resolveMediaFile,
  };
}
