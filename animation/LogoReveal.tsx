import React, { useEffect, useRef, useState } from 'react';
import { playRevealAudio, stopRevealAudio } from './revealAudio';
import { LogoMark } from './LogoMark';
import './reveal.css';

interface LogoRevealProps {
  onComplete: () => void;
  audioUrl?: string;
}

interface RevealFrameState {
  slitHeight: number;
  slitOpacity: number;
  drawProgress: number;
  strokeOpacity: number;
  fillProgress: number;
  sheenPos: number;
  sheenOpacity: number;
  emblemScale: number;
  emblemOffsetY: number;
  dividerProgress: number;
  wordmarkProgress: number;
  interactiveReady: boolean;
}

interface DustMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  depth: number;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function segmentProgress(t: number, start: number, end: number): number {
  return clamp01((t - start) / (end - start));
}

function easeOutExpo(x: number): number {
  return x === 1 ? 1 : 1 - Math.pow(2, -10 * x);
}

function easeInOutCubic(x: number): number {
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function easeOutQuart(x: number): number {
  return 1 - Math.pow(1 - x, 4);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

const WORDMARK_CHARS = [
  { char: 'b', group: 'brand' },
  { char: 'r', group: 'brand' },
  { char: 'a', group: 'brand' },
  { char: 'n', group: 'brand' },
  { char: 'd', group: 'brand' },
  { char: 'M', group: 'mythus' },
  { char: 'y', group: 'mythus' },
  { char: 't', group: 'mythus' },
  { char: 'h', group: 'mythus' },
  { char: 'u', group: 'mythus' },
  { char: 's', group: 'mythus' },
] as const;

export const LogoReveal: React.FC<LogoRevealProps> = ({
  onComplete,
  audioUrl,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const emblemRef = useRef<HTMLDivElement>(null);
  const pointerTargetRef = useRef({ x: 0, y: 0 });
  const pointerSmoothRef = useRef({ x: 0, y: 0 });

  const [isExiting, setIsExiting] = useState(false);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, gx: 0, gy: 0 });
  const [frame, setFrame] = useState<RevealFrameState>({
    slitHeight: 0,
    slitOpacity: 0,
    drawProgress: 0,
    strokeOpacity: 0,
    fillProgress: 0,
    sheenPos: -0.4,
    sheenOpacity: 0,
    emblemScale: 1.04,
    emblemOffsetY: 0,
    dividerProgress: 0,
    wordmarkProgress: 0,
    interactiveReady: false,
  });

  // Play synchronized cinema soundtrack + clear "Brand Mythus" voiceover
  useEffect(() => {
    playRevealAudio(audioUrl);
    return () => {
      stopRevealAudio();
    };
  }, [audioUrl]);

  // Auto-transition smoothly into the Home Page once the reveal settles
  useEffect(() => {
    setIsExiting(false);
    const exitTimer = window.setTimeout(() => {
      setIsExiting(true);
    }, 5350);
    const completeTimer = window.setTimeout(() => {
      onComplete();
    }, 6150);

    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(completeTimer);
    };
  }, [onComplete]);

  // Track subtle 3D tilt pointer in the resting showcase
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const nx = (e.clientX / window.innerWidth) * 2 - 1;
      const ny = (e.clientY / window.innerHeight) * 2 - 1;
      pointerTargetRef.current = { x: nx, y: ny };
    };
    const onLeave = () => {
      pointerTargetRef.current = { x: 0, y: 0 };
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('mouseleave', onLeave);
    return () => {
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('mouseleave', onLeave);
    };
  }, []);

  // Main high-DPI Canvas + Timeline Choreographer
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    // Seed atmospheric dust motes
    const motes: DustMote[] = Array.from({ length: 84 }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.16,
      vy: -0.06 - Math.random() * 0.18,
      radius: 0.6 + Math.random() * 1.4,
      alpha: 0.08 + Math.random() * 0.34,
      depth: 0.3 + Math.random() * 0.9,
    }));

    const startTime = performance.now();
    let rafId = 0;
    let settled = false;
    let lastTilt = { rx: 0, ry: 0, gx: 0, gy: 0 };

    const render = (now: number) => {
      const t = (now - startTime) / 1000;

      // Smooth pointer interpolation
      pointerSmoothRef.current.x = lerp(
        pointerSmoothRef.current.x,
        pointerTargetRef.current.x,
        0.065
      );
      pointerSmoothRef.current.y = lerp(
        pointerSmoothRef.current.y,
        pointerTargetRef.current.y,
        0.065
      );
      const px = pointerSmoothRef.current.x;
      const py = pointerSmoothRef.current.y;

      // --- Timeline Choreography (seconds) ---
      // Act I: Negative-space slit (0.10 -> 1.15)
      const slitIn = easeOutExpo(segmentProgress(t, 0.12, 0.72));
      const slitOut = 1 - easeInOutCubic(segmentProgress(t, 0.95, 1.85));
      const slitHeight = slitIn;
      const slitOpacity = Math.min(slitIn, slitOut);

      // Act II: Precision wireframe drafting (0.52 -> 2.30)
      const drawProgress = easeInOutCubic(segmentProgress(t, 0.52, 2.32));
      const strokeFadeIn = easeOutQuart(segmentProgress(t, 0.48, 0.75));
      const strokeFadeOut = 1 - easeInOutCubic(segmentProgress(t, 2.55, 3.25));
      const strokeOpacity = strokeFadeIn * strokeFadeOut;

      // Act III: Monolith fill & anamorphic sweep (1.95 -> 3.40)
      const fillProgress = easeOutExpo(segmentProgress(t, 1.95, 2.88));
      const sheenPhase = segmentProgress(t, 2.52, 3.45);
      const sheenPos = lerp(-0.35, 1.35, easeInOutCubic(sheenPhase));
      const sheenOpacity =
        Math.sin(sheenPhase * Math.PI) * (sheenPhase > 0 && sheenPhase < 1 ? 0.92 : 0);

      // Elastic micro-settle on solidification
      const settleP = easeOutExpo(segmentProgress(t, 1.95, 3.3));
      const pulseKick =
        Math.sin(segmentProgress(t, 2.48, 3.05) * Math.PI) * 0.014;
      const emblemScale = lerp(1.045, 1, settleP) + pulseKick;

      // Act IV: Upward glide + divider + brandMythus typography (3.20 -> 4.65)
      const liftProgress = easeOutExpo(segmentProgress(t, 3.22, 4.25));
      const emblemOffsetY = lerp(0, -34, liftProgress);
      const dividerProgress = easeOutExpo(segmentProgress(t, 3.42, 4.22));
      const wordmarkProgress = segmentProgress(t, 3.55, 4.75);

      const interactiveReady = t >= 4.75;

      // --- Canvas Drawing (Blueprint geometry, shockwave, optical dust) ---
      ctx.clearRect(0, 0, width, height);

      const emblemRect = emblemRef.current?.getBoundingClientRect();
      const cx = emblemRect
        ? emblemRect.left + emblemRect.width * 0.5
        : width * 0.5;
      const cy = emblemRect
        ? emblemRect.top + emblemRect.height * 0.5
        : height * 0.5 + emblemOffsetY;
      const emblemW = emblemRect ? emblemRect.width : Math.min(width * 0.23, 224);

      // Soft ambient studio spotlight centered behind emblem
      const spotRadius = Math.min(width, height) * 0.52;
      const spotAlpha = lerp(0.04, 0.13, easeOutQuart(segmentProgress(t, 0.2, 2.8)));
      const spotGrad = ctx.createRadialGradient(
        cx + px * 10,
        cy + py * 8,
        0,
        cx + px * 10,
        cy + py * 8,
        spotRadius
      );
      spotGrad.addColorStop(0, `rgba(248, 240, 228, ${spotAlpha})`);
      spotGrad.addColorStop(0.5, `rgba(180, 162, 138, ${spotAlpha * 0.32})`);
      spotGrad.addColorStop(1, 'rgba(5, 5, 5, 0)');
      ctx.fillStyle = spotGrad;
      ctx.fillRect(0, 0, width, height);

      // Act II: Architectural drafting rings & tangent guides locked to SVG coordinates
      const guideIn = easeOutQuart(segmentProgress(t, 0.42, 1.25));
      const guideOut = 1 - easeInOutCubic(segmentProgress(t, 2.15, 3.15));
      const guideAlpha = guideIn * guideOut;

      if (guideAlpha > 0.005) {
        const scale = emblemW / 636;
        // ViewBox center is (194 + 636/2, 146 + 730/2) = (512, 511)
        const toCanvasX = (lx: number) => cx + (lx - 512) * scale;
        const toCanvasY = (ly: number) => cy + (ly - 511) * scale;

        ctx.save();
        ctx.strokeStyle = `rgba(244, 234, 218, ${0.22 * guideAlpha})`;
        ctx.lineWidth = 1;

        // Horizontal capline, waist, baseline guides expanding symmetrically
        const hSpan = width * 0.38 * guideIn;
        [186, 496, 836].forEach((ly) => {
          const yPos = toCanvasY(ly);
          ctx.beginPath();
          ctx.moveTo(cx - hSpan, yPos);
          ctx.lineTo(cx + hSpan, yPos);
          ctx.stroke();
        });

        // Vertical monolith & negative-channel guides
        const vSpan = height * 0.32 * guideIn;
        [234, 370, 427].forEach((lx) => {
          const xPos = toCanvasX(lx);
          ctx.beginPath();
          ctx.moveTo(xPos, cy - vSpan);
          ctx.lineTo(xPos, cy + vSpan);
          ctx.stroke();
        });

        // Concentric geometric construction circles around upper & lower bowls
        ctx.strokeStyle = `rgba(244, 234, 218, ${0.18 * guideAlpha})`;
        const upperR = 169 * scale;
        const lowerR = 190 * scale;

        ctx.beginPath();
        ctx.arc(
          toCanvasX(596),
          toCanvasY(355),
          upperR,
          -Math.PI * 0.5,
          -Math.PI * 0.5 + Math.PI * 2 * guideIn
        );
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(
          toCanvasX(600),
          toCanvasY(651),
          lowerR,
          -Math.PI * 0.5,
          -Math.PI * 0.5 + Math.PI * 2 * guideIn
        );
        ctx.stroke();

        // Outer orbital drafting circle
        ctx.strokeStyle = `rgba(255, 255, 255, ${0.11 * guideAlpha})`;
        ctx.beginPath();
        ctx.arc(
          cx,
          cy,
          emblemW * 0.88,
          0,
          Math.PI * 2 * easeInOutCubic(segmentProgress(t, 0.5, 1.9))
        );
        ctx.stroke();

        ctx.restore();
      }

      // Act III: Subtle optical shockwave ring upon solidification
      const waveP = segmentProgress(t, 2.48, 3.85);
      if (waveP > 0 && waveP < 1) {
        const waveE = easeOutExpo(waveP);
        const waveAlpha = (1 - waveP) * 0.22;
        const waveR = lerp(40, Math.min(width, height) * 0.44, waveE);
        ctx.beginPath();
        ctx.arc(cx, cy, waveR, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255, 248, 236, ${waveAlpha})`;
        ctx.lineWidth = 1.25;
        ctx.stroke();
      }

      // Atmospheric drifting dust motes
      const dustVisibility = easeOutQuart(segmentProgress(t, 0.3, 1.8));
      for (let i = 0; i < motes.length; i++) {
        const m = motes[i];
        m.x += m.vx + px * 0.25 * m.depth;
        m.y += m.vy + py * 0.18 * m.depth;

        if (m.y < -10) m.y = height + 10;
        if (m.x < -10) m.x = width + 10;
        if (m.x > width + 10) m.x = -10;

        ctx.beginPath();
        ctx.arc(m.x, m.y, m.radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(250, 244, 234, ${m.alpha * dustVisibility})`;
        ctx.fill();
      }

      // Update React UI state cleanly (freeze frame updates once reveal completes)
      if (!settled) {
        setFrame({
          slitHeight,
          slitOpacity,
          drawProgress,
          strokeOpacity,
          fillProgress,
          sheenPos,
          sheenOpacity,
          emblemScale,
          emblemOffsetY,
          dividerProgress,
          wordmarkProgress,
          interactiveReady,
        });
        if (interactiveReady) {
          settled = true;
        }
      }

      if (interactiveReady) {
        const nextTilt = {
          rx: -py * 6.5,
          ry: px * 7.5,
          gx: px,
          gy: py,
        };
        if (
          Math.abs(nextTilt.rx - lastTilt.rx) > 0.015 ||
          Math.abs(nextTilt.ry - lastTilt.ry) > 0.015
        ) {
          lastTilt = nextTilt;
          setTilt(nextTilt);
        }
      } else if (lastTilt.rx !== 0 || lastTilt.ry !== 0) {
        lastTilt = { rx: 0, ry: 0, gx: 0, gy: 0 };
        setTilt(lastTilt);
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <div
      className={`bm-reveal-stage ${isExiting ? 'is-exiting' : ''}`}
      ref={stageRef}
    >
      <canvas ref={canvasRef} className="bm-reveal-canvas" aria-hidden="true" />
      <div className="bm-reveal-grain" aria-hidden="true" />
      <div className="bm-reveal-vignette" aria-hidden="true" />

      {/* Center Stage: Monolith + Wordmark */}
      <div className="bm-center-lockup">
        <div
          ref={emblemRef}
          className="bm-emblem-rig"
          style={{
            transform: `translate3d(0, ${frame.emblemOffsetY}px, 0) scale(${frame.emblemScale}) perspective(900px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
          }}
        >
          {/* Act I Negative-Space Light Aperture */}
          {frame.slitOpacity > 0.01 && (
            <div
              className="bm-aperture-slit"
              style={{
                opacity: frame.slitOpacity,
                transform: `translate(-50%, -50%) scaleY(${frame.slitHeight})`,
              }}
              aria-hidden="true"
            />
          )}

          <LogoMark
            drawProgress={frame.drawProgress}
            strokeOpacity={frame.strokeOpacity}
            fillProgress={frame.fillProgress}
            sheenPos={frame.sheenPos}
            sheenOpacity={frame.sheenOpacity}
            glintOffset={{ x: tilt.gx, y: tilt.gy }}
            interactiveReady={frame.interactiveReady}
          />
        </div>

        {/* Hairline Architectural Divider */}
        <div
          className="bm-wordmark-divider"
          style={{
            transform: `scaleX(${frame.dividerProgress})`,
            opacity: frame.dividerProgress,
          }}
          aria-hidden="true"
        />

        {/* Act IV Kinetic Wordmark: brandMythus */}
        <div
          className="bm-wordmark"
          aria-label="brandMythus"
          style={{
            letterSpacing: `${lerp(0.38, 0.19, easeOutExpo(frame.wordmarkProgress))}em`,
          }}
        >
          {WORDMARK_CHARS.map((item, idx) => {
            const delay = idx * 0.045;
            const charP = easeOutExpo(
              clamp01((frame.wordmarkProgress - delay) / 0.55)
            );
            return (
              <span key={idx} className="bm-char-mask">
                <span
                  className={`bm-char ${
                    item.group === 'brand' ? 'bm-char--brand' : 'bm-char--mythus'
                  }`}
                  style={{
                    transform: `translate3d(0, ${(1 - charP) * 115}%, 0)`,
                    opacity: charP,
                    filter: `blur(${(1 - charP) * 7}px)`,
                  }}
                >
                  {item.char}
                </span>
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
};
