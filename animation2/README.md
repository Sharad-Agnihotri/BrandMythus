# Brandmythus Logo Reveal Animation

Self-contained portable animation bundle (including CSS, SVG mark, and `brandmythus-reveal.mp3` audio). Copy this entire `animation/` folder into any React + TypeScript + Vite project.

## Usage

```tsx
import { LogoReveal, primeRevealAudio } from './animation';

// Call primeRevealAudio() inside your click handler so the browser allows immediate sound
const handleStart = () => {
  primeRevealAudio();
  setShowReveal(true);
};

{showReveal && <LogoReveal onComplete={() => setShowReveal(false)} />}
```

If `<LogoReveal />` mounts on page load without a prior user click, modern browsers block unmuted autoplay until the user clicks or taps once (`revealAudio.ts` automatically retries on the first `pointerdown`/`keydown`). You can also override the audio track by passing `audioUrl="/path/to/sound.mp3"`.
