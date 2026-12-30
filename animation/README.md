# Brandmythus Logo Reveal Animation

Self-contained portable animation bundle. Copy this entire `animation/` folder into any React + TypeScript + Vite project.

## Usage

```tsx
import { LogoReveal, primeRevealAudio } from './animation';

// Optional: call primeRevealAudio() inside a click handler before showing LogoReveal
<LogoReveal onComplete={() => setDone(true)} />;
```

Optional audio: place `brandmythus-reveal.mp3` at `public/audio/brandmythus-reveal.mp3` or pass `audioUrl="/path/to/sound.mp3"`.
