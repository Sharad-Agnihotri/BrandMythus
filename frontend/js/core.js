/* Shared runtime for every page: smooth scroll, cursor, clock, page wipe, API. */
(function () {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const touch = matchMedia("(hover: none)").matches;
  const API = location.protocol.startsWith("http") ? "" : "http://localhost:8000";

  gsap.registerPlugin(ScrollTrigger, SplitText);
  // phones: the address bar sliding in and out resizes the window; don't recompute (and jump) every scroll effect for it
  ScrollTrigger.config({ ignoreMobileResize: true });

  // ---- smooth scroll, driven by GSAP's ticker so ScrollTrigger and Lenis share one clock
  let lenis = null;
  // pages with native scroll-snap (the pitch room) opt out of smooth scrolling
  if (!reduce && document.body.dataset.smooth !== "off") {
    lenis = new Lenis({ lerp: 0.085, wheelMultiplier: 0.9, smoothWheel: true });
    lenis.on("scroll", ScrollTrigger.update);
    gsap.ticker.add((t) => lenis.raf(t * 1000));
    gsap.ticker.lagSmoothing(0);
  }
  // scroll velocity, smoothed, available to every effect (-1..1-ish)
  const vel = { v: 0 };
  let lastY = scrollY;
  gsap.ticker.add(() => {
    const raw = (lenis ? lenis.velocity : scrollY - lastY) / 40;
    lastY = scrollY;
    vel.v += (gsap.utils.clamp(-1.5, 1.5, raw) - vel.v) * 0.12;
  });

  // anchor links go through Lenis
  document.addEventListener("click", (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a) return;
    const el = document.querySelector(a.getAttribute("href"));
    if (!el) return;
    e.preventDefault();
    lenis ? lenis.scrollTo(el, { duration: 1.6 }) : el.scrollIntoView();
  });

  // ---- cursor: lerped dot that grows into a label over [data-cursor]
  const cur = document.getElementById("cursor");
  if (cur && !touch) {
    const label = cur.querySelector("span");
    const pos = { x: innerWidth / 2, y: innerHeight / 2 };
    const xTo = gsap.quickTo(cur, "x", { duration: 0.35, ease: "power3" });
    const yTo = gsap.quickTo(cur, "y", { duration: 0.35, ease: "power3" });
    addEventListener("pointermove", (e) => { pos.x = e.clientX; pos.y = e.clientY; xTo(pos.x); yTo(pos.y); cur.classList.add("seen"); });
    document.addEventListener("pointerover", (e) => {
      const t = e.target.closest("[data-cursor]");
      cur.classList.toggle("big", !!t);
      if (t) label.textContent = t.dataset.cursor;
    });
  } else if (cur) {
    document.body.classList.remove("has-cursor");
  }

  // ---- live IST clock: the network never sleeps
  const clock = document.getElementById("clock");
  if (clock) {
    const fmt = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Asia/Kolkata" });
    const tick = () => (clock.innerHTML = `IST <b>${fmt.format(new Date())}</b>`);
    tick(); setInterval(tick, 1000);
  }

  // ---- page wipe: kumkum circle grows from the click point
  const wipe = document.getElementById("wipe");
  document.addEventListener("click", (e) => {
    const a = e.target.closest("a[data-wipe]");
    if (!a || !wipe || reduce || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    const x = (e.clientX / innerWidth) * 100, y = (e.clientY / innerHeight) * 100;
    gsap.fromTo(wipe, { clipPath: `circle(0% at ${x}% ${y}%)` },
      { clipPath: `circle(150% at ${x}% ${y}%)`, duration: 0.9, ease: "power3.inOut", onComplete: () => (location.href = a.href) });
  });
  addEventListener("pageshow", () => wipe && gsap.set(wipe, { clipPath: "circle(0% at 50% 50%)" }));
  // arriving from another BrandMythus page: open the wipe back up
  try {
    if (wipe && !reduce && document.referrer && new URL(document.referrer).origin === location.origin) {
      gsap.fromTo(wipe, { clipPath: "circle(150% at 50% 50%)" }, { clipPath: "circle(0% at 50% 50%)", duration: 1, ease: "power3.inOut", delay: 0.05 });
    }
  } catch (_) {}

  // ---- API with graceful fallback (site still tells its story without the backend)
  async function api(path, opts = {}) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), opts.timeout || 25000);
    try {
      const r = await fetch(API + path, { ...opts, signal: ctrl.signal, headers: { "Content-Type": "application/json", ...(opts.headers || {}) } });
      if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
      return await r.json();
    } finally { clearTimeout(t); }
  }

  // everything from external sources / LLMs goes through this before innerHTML
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const safeUrl = (u) => (/^https?:\/\//i.test(u || "") ? esc(u) : "#");

  window.NK = { reduce, touch, lenis, vel, api, API, esc, safeUrl };
})();
