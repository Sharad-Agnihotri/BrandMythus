/* Homepage: real campaigns up front, and a 6-step scroll story of what the agency does. */
(function () {
  const { api, esc, vel, reduce } = NK;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  ScrollTrigger.create({ start: 80, onToggle: (s) => $("#nav").classList.toggle("solid", s.isActive) });
  $("#year").textContent = `© ${new Date().getFullYear()} BrandMythus`;

  gsap.from("#heroH1 .line > span", { yPercent: 110, duration: 1.3, ease: "expo.out", stagger: 0.12, delay: 0.15 });
  gsap.from([".eyebrow", ".hero .sub", ".hero-ctas", ".langs"], { y: 24, autoAlpha: 0, duration: 1, ease: "power3.out", stagger: 0.08, delay: 0.4 });
  gsap.from("#stage", { y: 60, autoAlpha: 0, duration: 1.4, ease: "expo.out", delay: 0.35 });
  if (!NK.touch && !reduce) {
    const layers = [["#heroPhone", 10], ["#float1", 28], ["#float2", 36], ["#float3", 18]];
    addEventListener("pointermove", (e) => {
      const x = e.clientX / innerWidth - 0.5, y = e.clientY / innerHeight - 0.5;
      layers.forEach(([s, d]) => gsap.to(s, { x: x * d, y: y * d, duration: 1.2, ease: "power3.out" }));
    });
  }
  gsap.to("#float1", { yPercent: -60, ease: "none", scrollTrigger: { trigger: ".hero", start: "top top", end: "bottom top", scrub: true } });
  gsap.to("#float2", { yPercent: -110, ease: "none", scrollTrigger: { trigger: ".hero", start: "top top", end: "bottom top", scrub: true } });

  const strip = $("#strip");
  strip.innerHTML += strip.innerHTML;
  let sx = 0;
  if (!reduce) gsap.ticker.add(() => {
    sx -= 0.7 + Math.abs(vel.v) * 6;
    const half = strip.scrollWidth / 2;
    if (half && sx < -half) sx += half;
    strip.style.transform = `translate3d(${sx}px,0,0)`;
  });
  ScrollTrigger.batch(".rv", { start: "top 88%", onEnter: (els) => gsap.to(els, { autoAlpha: 1, y: 0, duration: 1.1, ease: "expo.out", stagger: 0.08 }) });

  /* ------------------------------------------------------------------ the 6-step story */
  const steps = $$("#storySteps .sstep"), views = $$(".sv"), bars = $$("#storyBar b");
  let cur = -1, typed = false, fanned = false;
  function showStep(i, local) {
    bars.forEach((b, j) => gsap.set(b, { scaleX: j < i ? 1 : j === i ? local : 0 }));
    if (i === cur) return;
    const dir = i > cur ? 1 : -1;
    cur = i;
    steps.forEach((s, j) => gsap.to(s, { autoAlpha: j === i ? 1 : 0, y: j === i ? 0 : j < i ? -40 : 40, duration: 0.6, ease: "power3.out" }));
    views.forEach((v, j) => gsap.to(v, { autoAlpha: j === i ? 1 : 0, scale: j === i ? 1 : 0.94, y: j === i ? 0 : 30 * dir, duration: 0.7, ease: "expo.out" }));
    if (i === 0 && !typed) typeBrief();
    if (i === 4) fan(true); else if (fanned) fan(false);
    if (i === 5) $$("#svKit li").forEach((li, k) => setTimeout(() => li.classList.add("on"), 180 * k));
    const v = $("#svPhone video"); if (v) { if (i === 3 && !v.src && v.dataset.src) v.src = v.dataset.src; i === 3 ? v.play().catch(() => {}) : v.pause(); }
  }
  function typeBrief() {
    typed = true;
    const tl = gsap.timeline();
    $$(".brief-card .a").forEach((a) => {
      const text = a.dataset.type, o = { n: 0 };
      tl.to(o, { n: text.length, duration: text.length * 0.035, ease: "none", onUpdate: () => (a.innerHTML = esc(text.slice(0, Math.round(o.n))) + '<span class="caret"></span>') })
        .add(() => (a.textContent = text));
    });
  }
  function fan(open) {
    fanned = open;
    const imgs = $$("#svFan img"), n = imgs.length;
    imgs.forEach((im, k) => gsap.to(im, open
      ? { x: (k - (n - 1) / 2) * 150, y: Math.abs(k - (n - 1) / 2) * 26, rotate: (k - (n - 1) / 2) * 7, duration: 0.9, ease: "expo.out", delay: k * 0.05 }
      : { x: 0, y: 0, rotate: 0, duration: 0.5 }));
  }
  if (reduce) document.documentElement.classList.add("calm");
  if (innerWidth > 900 && !reduce) {
    gsap.set(views, { autoAlpha: 0 });
    gsap.set(steps, { autoAlpha: 0 });
    ScrollTrigger.create({
      trigger: "#how", start: "top top", end: "bottom bottom",
      onUpdate: (s) => { const p = s.progress * 6; showStep(Math.min(5, Math.floor(p)), Math.min(1, p - Math.floor(p))); },
      onEnter: () => showStep(0, 0),
    });
  }

  /* ------------------------------------------------------------------ real campaigns */
  async function work() {
    let items = [];
    try { items = await api("/api/showcase", { timeout: 8000 }); } catch (_) {}
    const grid = $("#workGrid");
    if (!items.length) {
      grid.innerHTML = `<div class="work-empty">Our first campaigns are being made. <a href="studio.html" style="color:var(--kumkum)">Start yours →</a></div>`;
      return;
    }
    grid.innerHTML = items.map((c) => `
      <a class="kcase rv" href="pitch.html?run=${c.run_id}" data-wipe data-cursor="View">
        <div class="vid"><video muted loop playsinline preload="none" poster="${c.poster || ""}" data-src="${c.reel}"></video></div>
        <div class="body">
          <div><span class="brand">${esc(c.brand)} · ${esc(c.product)}</span><h3>${esc(c.idea.name)}</h3><span class="line">“${esc(c.idea.line)}”</span>
            <p style="color:var(--bone-2);font-size:15px;line-height:1.5;margin:16px 0 0">${esc(c.idea.summary || "")}</p></div>
          <div class="kfoot"><div class="thumbs">${c.posts.slice(0, 3).map((p) => `<img src="${p.url}" alt="" loading="lazy">`).join("")}</div><span class="open">See the campaign →</span></div>
        </div>
      </a>`).join("");
    const io = new IntersectionObserver((es) => es.forEach((e) => {
      const v = e.target;
      if (e.isIntersecting && !reduce) { if (!v.src) v.src = v.dataset.src; v.play().catch(() => {}); } else v.pause();
    }), { threshold: 0.4 });
    $$("#workGrid video").forEach((v) => io.observe(v));
    ScrollTrigger.batch("#workGrid .rv", { start: "top 90%", onEnter: (els) => gsap.to(els, { autoAlpha: 1, y: 0, duration: 1.1, ease: "expo.out", stagger: 0.1 }) });

    // hero shows one campaign, the story walks through another (preferably the one in the brief card)
    const storyItem = items.find((c) => c.brand === "Paisa Pal") || items[1] || items[0];
    story(storyItem);
    hero(items.find((c) => c !== storyItem) || items[0]);
    ScrollTrigger.refresh();
  }

  function hero(c) {
    NK.phone($("#heroPhone"), { brand: c.brand, caption: c.caption || c.idea.line }).setVideo(c.reel, c.poster);
    const posts = c.posts.map((p) => p.url);
    $("#float1").innerHTML = posts[0] ? `<img src="${posts[0]}" alt="post" style="aspect-ratio:4/5">` : "";
    $("#float2").innerHTML = posts[1] ? `<img src="${posts[1]}" alt="post" style="aspect-ratio:4/5">` : "";
    $("#float3").innerHTML = `<b>The big idea for ${esc(c.brand)}</b><span>${esc(c.idea.name)} — “${esc(c.idea.line)}”</span>`;
  }

  function story(c) {
    const cards = $$(".brief-card .a");
    cards[0].dataset.type = c.brand;
    cards[1].dataset.type = c.product;
    if (c.truth) cards[2].dataset.type = c.truth;
    if (c.audience) cards[3].dataset.type = c.audience;
    $("#svInsight").textContent = `“${c.insight}”`;
    $("#svIdeaName").textContent = c.idea.name;
    $("#svIdeaLine").textContent = `“${c.idea.line}”`;
    $("#svIdea").style.background = c.colors[2] || "var(--bone)";
    NK.phone($("#svPhone"), { brand: c.brand, caption: c.caption || c.idea.line }).setVideo(c.reel, c.poster, true);
    $("#svFan").innerHTML = c.posts.map((p) => `<img src="${p.url}" alt="">`).join("");
  }

  work();
  (async () => { try { const { contact } = await api("/api/site", { timeout: 5000 }); if (contact) { const a = $("#contactLink"); a.href = `mailto:${contact}`; a.hidden = false; } } catch (_) {} })();
})();
