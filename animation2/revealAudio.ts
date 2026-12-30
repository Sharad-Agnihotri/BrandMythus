import defaultRevealAudioUrl from './brandmythus-reveal.mp3';

let sharedAudio: HTMLAudioElement | null = null;
let sharedUrl = defaultRevealAudioUrl;
let wantsPlayback = false;
let cleanupUnlockListeners: (() => void) | null = null;

function getAudio(audioUrl: string = defaultRevealAudioUrl): HTMLAudioElement {
  if (!sharedAudio || sharedUrl !== audioUrl) {
    sharedUrl = audioUrl;
    sharedAudio = new Audio(audioUrl);
    sharedAudio.preload = 'auto';
  }
  return sharedAudio;
}

function clearUnlockListeners(): void {
  if (cleanupUnlockListeners) {
    cleanupUnlockListeners();
    cleanupUnlockListeners = null;
  }
}

function attachUnlockFallback(audioUrl?: string): void {
  clearUnlockListeners();
  if (typeof window === 'undefined') return;

  const retryOnGesture = () => {
    clearUnlockListeners();
    if (!wantsPlayback) return;
    const audio = getAudio(audioUrl);
    audio.muted = false;
    audio.volume = 0.92;
    void audio.play().catch(() => {});
  };

  window.addEventListener('pointerdown', retryOnGesture, { capture: true, once: true });
  window.addEventListener('keydown', retryOnGesture, { capture: true, once: true });

  cleanupUnlockListeners = () => {
    window.removeEventListener('pointerdown', retryOnGesture, { capture: true });
    window.removeEventListener('keydown', retryOnGesture, { capture: true });
  };
}

/**
 * Unlocks the shared HTMLAudioElement synchronously inside a user click gesture
 * so playback starts reliably after an async delay without autoplay blocks.
 */
export function primeRevealAudio(audioUrl?: string): void {
  try {
    const audio = getAudio(audioUrl);
    audio.muted = true;
    audio.currentTime = 0;
    const promise = audio.play();
    if (promise) {
      promise
        .then(() => {
          if (!wantsPlayback) {
            audio.pause();
            audio.currentTime = 0;
          }
          audio.muted = false;
        })
        .catch(() => {
          audio.muted = false;
        });
    }
  } catch {
    // Ignore audio priming errors on unsupported environments
  }
}

export function playRevealAudio(audioUrl?: string): void {
  wantsPlayback = true;
  clearUnlockListeners();

  try {
    const audio = getAudio(audioUrl);
    audio.muted = false;
    audio.volume = 0.92;
    audio.currentTime = 0;
    const promise = audio.play();
    if (promise) {
      promise.catch(() => {
        if (wantsPlayback) {
          attachUnlockFallback(audioUrl);
        }
      });
    }
  } catch {
    // Ignore playback errors
  }
}

export function stopRevealAudio(): void {
  wantsPlayback = false;
  clearUnlockListeners();
  if (!sharedAudio) return;
  try {
    sharedAudio.pause();
    sharedAudio.currentTime = 0;
  } catch {
    // Ignore cleanup errors
  }
}
