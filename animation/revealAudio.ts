const DEFAULT_REVEAL_AUDIO_URL = '/audio/brandmythus-reveal.mp3';

let sharedAudio: HTMLAudioElement | null = null;
let sharedUrl = DEFAULT_REVEAL_AUDIO_URL;

function getAudio(audioUrl: string = DEFAULT_REVEAL_AUDIO_URL): HTMLAudioElement {
  if (!sharedAudio || sharedUrl !== audioUrl) {
    sharedUrl = audioUrl;
    sharedAudio = new Audio(audioUrl);
    sharedAudio.preload = 'auto';
  }
  return sharedAudio;
}

/**
 * Unlocks the shared HTMLAudioElement synchronously inside a user click gesture
 * so playback starts reliably after the async auth delay without autoplay blocks.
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
          audio.pause();
          audio.currentTime = 0;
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
  try {
    const audio = getAudio(audioUrl);
    audio.muted = false;
    audio.volume = 0.92;
    audio.currentTime = 0;
    void audio.play().catch(() => {
      // Autoplay blocked fallback
    });
  } catch {
    // Ignore playback errors
  }
}

export function stopRevealAudio(): void {
  if (!sharedAudio) return;
  try {
    sharedAudio.pause();
    sharedAudio.currentTime = 0;
  } catch {
    // Ignore cleanup errors
  }
}
