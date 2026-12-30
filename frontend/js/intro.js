/* ==========================================================================
   BrandMythus — Cinema Logo Reveal Intro
   Ported from animation/ (LogoReveal.tsx, LogoMark.tsx, revealAudio.ts)
   ========================================================================== */

(function () {
  const urlParams = new URLSearchParams(window.location.search);
  const forceIntro = urlParams.get("intro") === "1" || urlParams.get("replay") === "1";
  if (!forceIntro || location.hash) {
    return;
  }

  const LOGO_VIEWBOX = "194 146 636 730";
  const PILLAR_PATH = "M 234 186 H 370 V 836 H 234 Z";
  const BOWLS_PATH = [
    "M 427 186",
    "L 555 186",
    "C 686 186 765 250 765 355",
    "C 765 422 714 474 646 496",
    "C 724 515 790 564 790 651",
    "C 790 762 706 836 575 836",
    "L 427 836",
    "L 427 724",
    "L 556 724",
    "C 616 724 648 688 648 636",
    "C 648 586 614 551 550 551",
    "L 427 551",
    "L 427 459",
    "L 536 459",
    "C 592 459 625 425 625 376",
    "C 625 328 590 296 532 296",
    "L 427 296",
    "Z",
  ].join(" ");

  const PILLAR_PERIMETER = 1572;
  const BOWLS_PERIMETER = 3280;

  const WORDMARK_CHARS = [
    { char: "b", group: "brand" },
    { char: "r", group: "brand" },
    { char: "a", group: "brand" },
    { char: "n", group: "brand" },
    { char: "d", group: "brand" },
    { char: "M", group: "mythus" },
    { char: "y", group: "mythus" },
    { char: "t", group: "mythus" },
    { char: "h", group: "mythus" },
    { char: "u", group: "mythus" },
    { char: "s", group: "mythus" },
  ];

  const wordmarkSpansHTML = WORDMARK_CHARS.map(
    (item) =>
      `<span class="bm-char-mask"><span class="bm-char bm-char--${item.group}">${item.char}</span></span>`
  ).join("");

  const introHTML = `
  <div id="intro" class="bm-reveal-stage" role="dialog" aria-modal="true" aria-label="BrandMythus intro">
    <canvas id="bmRevealCanvas" class="bm-reveal-canvas" aria-hidden="true"></canvas>
    <div class="bm-reveal-grain" aria-hidden="true"></div>
    <div class="bm-reveal-vignette" aria-hidden="true"></div>

    <button class="bm-skip" id="introSkip" type="button" aria-label="Skip animation">
      Skip <kbd>Esc</kbd>
    </button>

    <button class="bm-sound-hint" id="introSoundHint" type="button" aria-label="Enable intro sound">
      Tap anywhere for sound
    </button>

    <div class="bm-center-lockup">
      <div class="bm-emblem-rig" id="bmEmblemRig">
        <div class="bm-aperture-slit" id="bmApertureSlit" aria-hidden="true" style="opacity:0;transform:translate(-50%,-50%) scaleY(0);"></div>
        <svg class="bm-logo-svg" viewBox="${LOGO_VIEWBOX}" role="img" aria-label="brandMythus emblem">
          <defs>
            <clipPath id="bm-fill-clip">
              <rect id="bmFillRect" x="190" y="850" width="650" height="720" />
            </clipPath>
            <clipPath id="bm-emblem-clip">
              <path d="${PILLAR_PATH}" />
              <path d="${BOWLS_PATH}" />
            </clipPath>
            <linearGradient id="bm-wire-grad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="rgba(255, 255, 255, 0.96)" />
              <stop offset="52%" stop-color="rgba(232, 218, 198, 0.88)" />
              <stop offset="100%" stop-color="rgba(255, 255, 255, 0.72)" />
            </linearGradient>
            <linearGradient id="bm-solid-grad" x1="15%" y1="0%" x2="85%" y2="100%">
              <stop offset="0%" stop-color="#FFFFFF" />
              <stop offset="68%" stop-color="#FAFAFA" />
              <stop offset="100%" stop-color="#EFECE6" />
            </linearGradient>
            <linearGradient id="bm-sheen-grad" x1="-72%" y1="0%" x2="-8%" y2="100%">
              <stop offset="0%" stop-color="rgba(255, 255, 255, 0)" />
              <stop offset="35%" stop-color="rgba(255, 248, 236, 0.14)" />
              <stop offset="50%" stop-color="rgba(255, 255, 255, 0.95)" />
              <stop offset="65%" stop-color="rgba(255, 248, 236, 0.14)" />
              <stop offset="100%" stop-color="rgba(255, 255, 255, 0)" />
            </linearGradient>
          </defs>

          <g id="bmWireGroup" opacity="0">
            <path id="bmWirePillar" d="${PILLAR_PATH}" fill="none" stroke="url(#bm-wire-grad)" stroke-width="2.8" stroke-linejoin="miter" stroke-dasharray="${PILLAR_PERIMETER}" stroke-dashoffset="${PILLAR_PERIMETER}" />
            <path id="bmWireBowls" d="${BOWLS_PATH}" fill="none" stroke="url(#bm-wire-grad)" stroke-width="2.8" stroke-linejoin="round" stroke-dasharray="${BOWLS_PERIMETER}" stroke-dashoffset="${BOWLS_PERIMETER}" />
          </g>

          <g id="bmSolidGroup" clip-path="url(#bm-fill-clip)" style="display:none;">
            <path d="${PILLAR_PATH}" fill="url(#bm-solid-grad)" />
            <path d="${BOWLS_PATH}" fill="url(#bm-solid-grad)" />
          </g>

          <g id="bmSheenGroup" clip-path="url(#bm-emblem-clip)" opacity="0" style="display:none;">
            <rect x="190" y="140" width="650" height="740" fill="url(#bm-sheen-grad)" />
          </g>
        </svg>
      </div>

      <div class="bm-wordmark-divider" id="bmDivider" aria-hidden="true"></div>

      <div class="bm-wordmark" id="bmWordmark" aria-label="brandMythus" style="letter-spacing:0.38em;">
        ${wordmarkSpansHTML}
      </div>
    </div>
  </div>`;

  document.body.insertAdjacentHTML("afterbegin", introHTML);
  document.body.style.overflow = "hidden";

  const stage = document.getElementById("intro");
  const canvas = document.getElementById("bmRevealCanvas");
  const ctx = canvas ? canvas.getContext("2d") : null;
  const skipBtn = document.getElementById("introSkip");
  const soundHint = document.getElementById("introSoundHint");
  const emblemRig = document.getElementById("bmEmblemRig");
  const apertureSlit = document.getElementById("bmApertureSlit");
  const wireGroup = document.getElementById("bmWireGroup");
  const wirePillar = document.getElementById("bmWirePillar");
  const wireBowls = document.getElementById("bmWireBowls");
  const solidGroup = document.getElementById("bmSolidGroup");
  const fillRect = document.getElementById("bmFillRect");
  const sheenGroup = document.getElementById("bmSheenGroup");
  const sheenGrad = document.getElementById("bm-sheen-grad");
  const dividerEl = document.getElementById("bmDivider");
  const wordmarkEl = document.getElementById("bmWordmark");
  const charEls = Array.from(stage.querySelectorAll(".bm-char"));

  const startTime = performance.now();

  // Audio playback with autoplay unlock fallback (mirrors animation2/revealAudio.ts)
  const DEFAULT_REVEAL_AUDIO_URL = "assets/brand/brandmythus-reveal.mp3";
  let revealAudio = null;
  let sharedAudioUrl = DEFAULT_REVEAL_AUDIO_URL;
  let wantsPlayback = false;
  let cleanupUnlockListeners = null;

  function getAudio(audioUrl) {
    const url = audioUrl || DEFAULT_REVEAL_AUDIO_URL;
    if (!revealAudio || sharedAudioUrl !== url) {
      sharedAudioUrl = url;
      revealAudio = new Audio(url);
      revealAudio.preload = "auto";
    }
    return revealAudio;
  }

  function clearUnlockListeners() {
    if (cleanupUnlockListeners) {
      cleanupUnlockListeners();
      cleanupUnlockListeners = null;
    }
    if (soundHint) {
      soundHint.classList.remove("is-visible");
    }
  }

  function attachUnlockFallback(audioUrl) {
    clearUnlockListeners();
    if (soundHint) {
      soundHint.classList.add("is-visible");
    }

    function retryOnGesture(e) {
      if (e && e.target && e.target.closest && e.target.closest("#introSkip")) {
        return;
      }
      if (e && e.type === "keydown" && e.key === "Escape") {
        return;
      }
      clearUnlockListeners();
      if (!wantsPlayback) return;
      try {
        const audio = getAudio(audioUrl);
        audio.muted = false;
        audio.volume = 0.92;
        const elapsed = (performance.now() - startTime) / 1000;
        if (Number.isFinite(audio.duration) && elapsed > 0.4 && elapsed < audio.duration - 0.5) {
          audio.currentTime = elapsed;
        }
        const p = audio.play();
        if (p && typeof p.catch === "function") {
          p.catch(function () {});
        }
      } catch (_) {}
    }

    window.addEventListener("pointerdown", retryOnGesture, { capture: true, once: true });
    window.addEventListener("keydown", retryOnGesture, { capture: true, once: true });

    cleanupUnlockListeners = function () {
      window.removeEventListener("pointerdown", retryOnGesture, { capture: true });
      window.removeEventListener("keydown", retryOnGesture, { capture: true });
    };
  }

  function playRevealAudio(audioUrl) {
    wantsPlayback = true;
    clearUnlockListeners();
    try {
      const audio = getAudio(audioUrl);
      audio.muted = false;
      audio.volume = 0.92;
      audio.currentTime = 0;
      const promise = audio.play();
      if (promise && typeof promise.catch === "function") {
        promise.catch(function () {
          if (wantsPlayback) {
            attachUnlockFallback(audioUrl);
          }
        });
      }
    } catch (_) {}
  }

  function stopAudio() {
    wantsPlayback = false;
    clearUnlockListeners();
    if (!revealAudio) return;
    try {
      revealAudio.pause();
      revealAudio.currentTime = 0;
    } catch (_) {}
  }

  playRevealAudio(window.BM_REVEAL_AUDIO_URL || DEFAULT_REVEAL_AUDIO_URL);

  function clamp01(v) {
    return Math.max(0, Math.min(1, v));
  }

  function segmentProgress(t, start, end) {
    return clamp01((t - start) / (end - start));
  }

  function easeOutExpo(x) {
    return x === 1 ? 1 : 1 - Math.pow(2, -10 * x);
  }

  function easeInOutCubic(x) {
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  }

  function easeOutQuart(x) {
    return 1 - Math.pow(1 - x, 4);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  const pointerTarget = { x: 0, y: 0 };
  const pointerSmooth = { x: 0, y: 0 };

  function onPointerMove(e) {
    pointerTarget.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointerTarget.y = (e.clientY / window.innerHeight) * 2 - 1;
  }

  function onPointerLeave() {
    pointerTarget.x = 0;
    pointerTarget.y = 0;
  }

  window.addEventListener("pointermove", onPointerMove, { passive: true });
  document.addEventListener("mouseleave", onPointerLeave);

  let width = window.innerWidth;
  let height = window.innerHeight;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  function resize() {
    if (!canvas || !ctx) return;
    width = window.innerWidth;
    height = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  resize();
  window.addEventListener("resize", resize);

  const motes = Array.from({ length: 84 }, function () {
    return {
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.16,
      vy: -0.06 - Math.random() * 0.18,
      radius: 0.6 + Math.random() * 1.4,
      alpha: 0.08 + Math.random() * 0.34,
      depth: 0.3 + Math.random() * 0.9,
    };
  });

  let rafId = 0;
  let exitTimer = 0;
  let completeTimer = 0;
  let hasEnded = false;
  let settled = false;
  let lastTilt = { rx: 0, ry: 0, gx: 0, gy: 0 };
  let activeTilt = { rx: 0, ry: 0, gx: 0, gy: 0 };
  let currentFrame = {
    emblemOffsetY: 0,
    emblemScale: 1.045,
    fillProgress: 0,
    sheenPos: -0.35,
    sheenOpacity: 0,
    interactiveReady: false,
  };

  function cleanup() {
    window.cancelAnimationFrame(rafId);
    window.clearTimeout(exitTimer);
    window.clearTimeout(completeTimer);
    window.removeEventListener("pointermove", onPointerMove);
    document.removeEventListener("mouseleave", onPointerLeave);
    window.removeEventListener("resize", resize);
    window.removeEventListener("keydown", onKeyDown);
    stopAudio();
    if (stage && stage.parentNode) {
      stage.remove();
    }
    document.body.style.overflow = "";
  }

  function skipIntro() {
    if (hasEnded) return;
    hasEnded = true;
    window.clearTimeout(exitTimer);
    window.clearTimeout(completeTimer);
    stopAudio();

    stage.classList.add("is-exiting");
    completeTimer = window.setTimeout(cleanup, 650);
  }

  function onKeyDown(e) {
    if (e.key === "Escape") {
      skipIntro();
    }
  }

  if (skipBtn) {
    skipBtn.addEventListener("click", skipIntro);
  }
  window.addEventListener("keydown", onKeyDown);

  exitTimer = window.setTimeout(function () {
    if (!hasEnded) {
      stage.classList.add("is-exiting");
    }
  }, 5350);

  completeTimer = window.setTimeout(function () {
    if (hasEnded) return;
    hasEnded = true;
    cleanup();
  }, 6150);

  function applyDOMState(f, tilt) {
    emblemRig.style.transform =
      `translate3d(0, ${f.emblemOffsetY}px, 0) scale(${f.emblemScale}) perspective(900px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`;

    if (f.slitOpacity > 0.01) {
      apertureSlit.style.display = "block";
      apertureSlit.style.opacity = String(f.slitOpacity);
      apertureSlit.style.transform = `translate(-50%, -50%) scaleY(${f.slitHeight})`;
    } else {
      apertureSlit.style.display = "none";
    }

    if (f.strokeOpacity > 0.005) {
      wireGroup.style.display = "";
      wireGroup.setAttribute("opacity", String(f.strokeOpacity));
      const pillarDashOffset = PILLAR_PERIMETER * (1 - Math.min(1, f.drawProgress * 1.25));
      const bowlsDelayed = Math.max(0, (f.drawProgress - 0.14) / 0.86);
      const bowlsDashOffset = BOWLS_PERIMETER * (1 - bowlsDelayed);
      wirePillar.setAttribute("stroke-dashoffset", String(pillarDashOffset));
      wireBowls.setAttribute("stroke-dashoffset", String(bowlsDashOffset));
    } else {
      wireGroup.style.display = "none";
    }

    if (f.fillProgress > 0.002) {
      solidGroup.style.display = "";
      fillRect.setAttribute("y", String(850 - f.fillProgress * 680));
    } else {
      solidGroup.style.display = "none";
    }

    if ((f.sheenOpacity > 0.005 || f.interactiveReady) && f.fillProgress > 0.85) {
      sheenGroup.style.display = "";
      sheenGroup.setAttribute("opacity", String(f.interactiveReady ? 0.24 : f.sheenOpacity));
      const sheenX1 = f.interactiveReady
        ? `${20 + tilt.gx * 28}%`
        : `${(f.sheenPos - 0.32) * 100}%`;
      const sheenX2 = f.interactiveReady
        ? `${65 + tilt.gx * 28}%`
        : `${(f.sheenPos + 0.32) * 100}%`;
      const sheenY1 = f.interactiveReady ? `${10 + tilt.gy * 22}%` : "0%";
      const sheenY2 = f.interactiveReady ? `${90 + tilt.gy * 22}%` : "100%";
      sheenGrad.setAttribute("x1", sheenX1);
      sheenGrad.setAttribute("x2", sheenX2);
      sheenGrad.setAttribute("y1", sheenY1);
      sheenGrad.setAttribute("y2", sheenY2);
    } else {
      sheenGroup.style.display = "none";
    }

    dividerEl.style.transform = `scaleX(${f.dividerProgress})`;
    dividerEl.style.opacity = String(f.dividerProgress);

    wordmarkEl.style.letterSpacing = `${lerp(0.38, 0.19, easeOutExpo(f.wordmarkProgress))}em`;
    for (let idx = 0; idx < charEls.length; idx++) {
      const delay = idx * 0.045;
      const charP = easeOutExpo(clamp01((f.wordmarkProgress - delay) / 0.55));
      const el = charEls[idx];
      el.style.transform = `translate3d(0, ${(1 - charP) * 115}%, 0)`;
      el.style.opacity = String(charP);
      el.style.filter = `blur(${(1 - charP) * 7}px)`;
    }
  }

  function render(now) {
    const t = (now - startTime) / 1000;

    pointerSmooth.x = lerp(pointerSmooth.x, pointerTarget.x, 0.065);
    pointerSmooth.y = lerp(pointerSmooth.y, pointerTarget.y, 0.065);
    const px = pointerSmooth.x;
    const py = pointerSmooth.y;

    const slitIn = easeOutExpo(segmentProgress(t, 0.12, 0.72));
    const slitOut = 1 - easeInOutCubic(segmentProgress(t, 0.95, 1.85));
    const slitHeight = slitIn;
    const slitOpacity = Math.min(slitIn, slitOut);

    const drawProgress = easeInOutCubic(segmentProgress(t, 0.52, 2.32));
    const strokeFadeIn = easeOutQuart(segmentProgress(t, 0.48, 0.75));
    const strokeFadeOut = 1 - easeInOutCubic(segmentProgress(t, 2.55, 3.25));
    const strokeOpacity = strokeFadeIn * strokeFadeOut;

    const fillProgress = easeOutExpo(segmentProgress(t, 1.95, 2.88));
    const sheenPhase = segmentProgress(t, 2.52, 3.45);
    const sheenPos = lerp(-0.35, 1.35, easeInOutCubic(sheenPhase));
    const sheenOpacity =
      Math.sin(sheenPhase * Math.PI) * (sheenPhase > 0 && sheenPhase < 1 ? 0.92 : 0);

    const settleP = easeOutExpo(segmentProgress(t, 1.95, 3.3));
    const pulseKick = Math.sin(segmentProgress(t, 2.48, 3.05) * Math.PI) * 0.014;
    const emblemScale = lerp(1.045, 1, settleP) + pulseKick;

    const liftProgress = easeOutExpo(segmentProgress(t, 3.22, 4.25));
    const emblemOffsetY = lerp(0, -34, liftProgress);
    const dividerProgress = easeOutExpo(segmentProgress(t, 3.42, 4.22));
    const wordmarkProgress = segmentProgress(t, 3.55, 4.75);

    const interactiveReady = t >= 4.75;

    if (ctx) {
      ctx.clearRect(0, 0, width, height);

      const emblemRect = emblemRig ? emblemRig.getBoundingClientRect() : null;
      const cx = emblemRect ? emblemRect.left + emblemRect.width * 0.5 : width * 0.5;
      const cy = emblemRect
        ? emblemRect.top + emblemRect.height * 0.5
        : height * 0.5 + emblemOffsetY;
      const emblemW = emblemRect ? emblemRect.width : Math.min(width * 0.23, 224);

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
      spotGrad.addColorStop(1, "rgba(5, 5, 5, 0)");
      ctx.fillStyle = spotGrad;
      ctx.fillRect(0, 0, width, height);

      const guideIn = easeOutQuart(segmentProgress(t, 0.42, 1.25));
      const guideOut = 1 - easeInOutCubic(segmentProgress(t, 2.15, 3.15));
      const guideAlpha = guideIn * guideOut;

      if (guideAlpha > 0.005) {
        const scale = emblemW / 636;
        const toCanvasX = function (lx) {
          return cx + (lx - 512) * scale;
        };
        const toCanvasY = function (ly) {
          return cy + (ly - 511) * scale;
        };

        ctx.save();
        ctx.strokeStyle = `rgba(244, 234, 218, ${0.22 * guideAlpha})`;
        ctx.lineWidth = 1;

        const hSpan = width * 0.38 * guideIn;
        [186, 496, 836].forEach(function (ly) {
          const yPos = toCanvasY(ly);
          ctx.beginPath();
          ctx.moveTo(cx - hSpan, yPos);
          ctx.lineTo(cx + hSpan, yPos);
          ctx.stroke();
        });

        const vSpan = height * 0.32 * guideIn;
        [234, 370, 427].forEach(function (lx) {
          const xPos = toCanvasX(lx);
          ctx.beginPath();
          ctx.moveTo(xPos, cy - vSpan);
          ctx.lineTo(xPos, cy + vSpan);
          ctx.stroke();
        });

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
    }

    if (!settled) {
      currentFrame = {
        slitHeight: slitHeight,
        slitOpacity: slitOpacity,
        drawProgress: drawProgress,
        strokeOpacity: strokeOpacity,
        fillProgress: fillProgress,
        sheenPos: sheenPos,
        sheenOpacity: sheenOpacity,
        emblemScale: interactiveReady ? 1 : emblemScale,
        emblemOffsetY: interactiveReady ? -34 : emblemOffsetY,
        dividerProgress: interactiveReady ? 1 : dividerProgress,
        wordmarkProgress: interactiveReady ? 1 : wordmarkProgress,
        interactiveReady: interactiveReady,
      };
      applyDOMState(currentFrame, activeTilt);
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
        activeTilt = nextTilt;
        applyDOMState(currentFrame, activeTilt);
      }
    } else if (lastTilt.rx !== 0 || lastTilt.ry !== 0) {
      lastTilt = { rx: 0, ry: 0, gx: 0, gy: 0 };
      activeTilt = lastTilt;
    }

    rafId = window.requestAnimationFrame(render);
  }

  rafId = window.requestAnimationFrame(render);
})();
