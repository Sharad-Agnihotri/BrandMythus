import React from 'react';

/**
 * Exact geometric reconstruction of the brandMythus emblem.
 * Coordinates measured directly from the 1024x1024 master mark:
 *  - Left monolith pillar: x = 234..370, y = 186..836
 *  - Negative-space channel: x = 370..427
 *  - Right double-bowl mark: x = 427..790, y = 186..836
 */
export const LOGO_VIEWBOX = '194 146 636 730';

export const PILLAR_PATH = 'M 234 186 H 370 V 836 H 234 Z';

export const BOWLS_PATH = [
  'M 427 186',
  'L 555 186',
  'C 686 186 765 250 765 355',
  'C 765 422 714 474 646 496',
  'C 724 515 790 564 790 651',
  'C 790 762 706 836 575 836',
  'L 427 836',
  'L 427 724',
  'L 556 724',
  'C 616 724 648 688 648 636',
  'C 648 586 614 551 550 551',
  'L 427 551',
  'L 427 459',
  'L 536 459',
  'C 592 459 625 425 625 376',
  'C 625 328 590 296 532 296',
  'L 427 296',
  'Z',
].join(' ');

interface LogoMarkProps {
  /** 0..1 progress of wireframe stroke drawing */
  drawProgress: number;
  /** 0..1 opacity of wireframe stroke */
  strokeOpacity: number;
  /** 0..1 vertical/radial solid fill progress */
  fillProgress: number;
  /** 0..1 specular sweep position (-0.4 to 1.4) */
  sheenPos: number;
  /** 0..1 specular sheen visibility */
  sheenOpacity: number;
  /** Normalized pointer offset (-1..1) for live 3D sheen after settle */
  glintOffset: { x: number; y: number };
  /** Whether resting interactive glint is active */
  interactiveReady: boolean;
}

export const LogoMark: React.FC<LogoMarkProps> = ({
  drawProgress,
  strokeOpacity,
  fillProgress,
  sheenPos,
  sheenOpacity,
  glintOffset,
  interactiveReady,
}) => {
  // Approximate perimeter lengths for crisp stroke-dashoffset animation
  const pillarPerimeter = 1572;
  const bowlsPerimeter = 3280;

  const pillarDashOffset = pillarPerimeter * (1 - Math.min(1, drawProgress * 1.25));
  const bowlsDelayed = Math.max(0, (drawProgress - 0.14) / 0.86);
  const bowlsDashOffset = bowlsPerimeter * (1 - bowlsDelayed);

  // Liquid fill clip height sweeping upward from bottom + slight soft edge
  const fillY = 850 - fillProgress * 680;

  // Interactive resting specular gradient center follows pointer subtly
  const sheenX1 = interactiveReady
    ? `${20 + glintOffset.x * 28}%`
    : `${(sheenPos - 0.32) * 100}%`;
  const sheenX2 = interactiveReady
    ? `${65 + glintOffset.x * 28}%`
    : `${(sheenPos + 0.32) * 100}%`;
  const sheenY1 = interactiveReady ? `${10 + glintOffset.y * 22}%` : '0%';
  const sheenY2 = interactiveReady ? `${90 + glintOffset.y * 22}%` : '100%';

  return (
    <svg
      className="bm-logo-svg"
      viewBox={LOGO_VIEWBOX}
      role="img"
      aria-label="brandMythus emblem"
    >
      <defs>
        {/* Solid fill reveal clip */}
        <clipPath id="bm-fill-clip">
          <rect x="190" y={fillY} width="650" height="720" />
        </clipPath>

        {/* Combined emblem clip for specular sweep */}
        <clipPath id="bm-emblem-clip">
          <path d={PILLAR_PATH} />
          <path d={BOWLS_PATH} />
        </clipPath>

        {/* Precision blueprint stroke gradient */}
        <linearGradient id="bm-wire-grad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="rgba(255, 255, 255, 0.96)" />
          <stop offset="52%" stopColor="rgba(232, 218, 198, 0.88)" />
          <stop offset="100%" stopColor="rgba(255, 255, 255, 0.72)" />
        </linearGradient>

        {/* Sculpted pearl-white surface with ultra-subtle dimensional edge */}
        <linearGradient id="bm-solid-grad" x1="15%" y1="0%" x2="85%" y2="100%">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="68%" stopColor="#FAFAFA" />
          <stop offset="100%" stopColor="#EFECE6" />
        </linearGradient>

        {/* Anamorphic optical sheen */}
        <linearGradient
          id="bm-sheen-grad"
          x1={sheenX1}
          y1={sheenY1}
          x2={sheenX2}
          y2={sheenY2}
        >
          <stop offset="0%" stopColor="rgba(255, 255, 255, 0)" />
          <stop offset="35%" stopColor="rgba(255, 248, 236, 0.14)" />
          <stop offset="50%" stopColor="rgba(255, 255, 255, 0.95)" />
          <stop offset="65%" stopColor="rgba(255, 248, 236, 0.14)" />
          <stop offset="100%" stopColor="rgba(255, 255, 255, 0)" />
        </linearGradient>
      </defs>

      {/* Layer 1: Precision Drafting Wireframe */}
      {strokeOpacity > 0.005 && (
        <g opacity={strokeOpacity}>
          <path
            d={PILLAR_PATH}
            fill="none"
            stroke="url(#bm-wire-grad)"
            strokeWidth="2.8"
            strokeLinejoin="miter"
            strokeDasharray={pillarPerimeter}
            strokeDashoffset={pillarDashOffset}
          />
          <path
            d={BOWLS_PATH}
            fill="none"
            stroke="url(#bm-wire-grad)"
            strokeWidth="2.8"
            strokeLinejoin="round"
            strokeDasharray={bowlsPerimeter}
            strokeDashoffset={bowlsDashOffset}
          />
        </g>
      )}

      {/* Layer 2: Solid Monolith Materialization */}
      {fillProgress > 0.002 && (
        <g clipPath="url(#bm-fill-clip)">
          <path d={PILLAR_PATH} fill="url(#bm-solid-grad)" />
          <path d={BOWLS_PATH} fill="url(#bm-solid-grad)" />
        </g>
      )}

      {/* Layer 3: Anamorphic Specular Sweep + Live Pointer Glint */}
      {(sheenOpacity > 0.005 || interactiveReady) && fillProgress > 0.85 && (
        <g
          clipPath="url(#bm-emblem-clip)"
          opacity={interactiveReady ? 0.24 : sheenOpacity}
        >
          <rect
            x="190"
            y="140"
            width="650"
            height="740"
            fill="url(#bm-sheen-grad)"
          />
        </g>
      )}
    </svg>
  );
};
