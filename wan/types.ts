export type WanBackendMode = 'auto' | 'local-gpu' | 'comfyui' | 'cloud';

export type WanAspectRatio = '9:16' | '16:9' | '1:1';

export interface WanBrandContext {
  id?: string;
  name: string;
  summary?: string;
  tone?: string;
  differentiator?: string;
  audience?: string;
  platform?: string;
}

export interface WanReelScene {
  index: number;
  durationSec: number;
  visualPrompt: string;
  negativePrompt: string;
  onScreenText: string;
  cameraNote: string;
}

export interface WanReelBlueprint {
  title: string;
  hook: string;
  voiceoverScript: string;
  caption: string;
  hashtags: string[];
  musicMood: string;
  aspectRatio: WanAspectRatio;
  scenes: WanReelScene[];
  modelUsed: string;
}

export interface WanEngineStatus {
  localWorkerPresent: boolean;
  localVenvReady: boolean;
  localModelCached: boolean;
  comfyReachable: boolean;
  comfyUrl: string;
  cloudConfigured: boolean;
  cloudProvider: 'huggingface' | 'fal' | 'custom' | 'none';
  ffmpegAvailable: boolean;
  recommendedMode: WanBackendMode;
  ready: boolean;
  wanDir: string;
  cacheDir: string;
  outputDir: string;
  setupCommand: string;
}

export type WanJobStatus =
  | 'queued'
  | 'scripting'
  | 'rendering'
  | 'stitching'
  | 'completed'
  | 'needs_setup'
  | 'failed';

export interface WanReelJob {
  id: string;
  brandName: string;
  status: WanJobStatus;
  backendUsed: WanBackendMode;
  aspectRatio: WanAspectRatio;
  width: number;
  height: number;
  progress: number;
  stageLabel: string;
  blueprint?: WanReelBlueprint;
  clipUrls: string[];
  videoUrl?: string;
  outputFilePath?: string;
  error?: string;
  setupHint?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WanBlueprintRequest {
  brand: WanBrandContext;
  concept?: string;
  sceneCount?: number;
  aspectRatio?: WanAspectRatio;
}

export interface WanGenerateRequest extends WanBlueprintRequest {
  requestedMode?: WanBackendMode;
  customBlueprint?: WanReelBlueprint;
  steps?: number;
  framesPerScene?: number;
  fps?: number;
  seed?: number;
}

export interface WanEngineConfig {
  /** Base URL path prefix where media files are served (default: '/api/reels/media') */
  mediaBasePath?: string;
  /** Override output directory (default: '<wanDir>/outputs') */
  outputDir?: string;
  /** Override cache directory (default: '<wanDir>/cache') */
  cacheDir?: string;
  /** Override local ComfyUI endpoint (default: env.WAN_COMFY_URL || 'http://127.0.0.1:8188') */
  comfyUrl?: string;
}
