/* Client presentation for a campaign kit: full-screen, one idea per slide, PDF-ready. */
(function () {
  const { api, esc } = NK;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const q = new URLSearchParams(location.search);
  const slide = (inner, bg) => `<section class="slide">${bg ? `<div class="bgimg" style="background-image:url('${bg}')"></div>` : ""}<div class="slide-in">${inner}</div></section>`;

  async function load() {
    const runId = q.get("run");
    let r = null;
    try { if (runId) r = await api(`/api/runs/${runId}`); } catch (_) {}
    if (!r || !r.kit) {
      $("#deck").innerHTML = slide('<h1 class="big">We can&rsquo;t find this campaign.</h1><p class="lede2">The link may be old, or the campaign was removed.</p><div class="final-cta" style="margin-top:34px"><a class="btn primary" href="hq.html">Open Brand HQ</a><a class="btn" href="studio.html">Start a project</a></div>');
      return;
    }
    const k = r.kit, p = r.production || {}, b = r.brief;
    let doc = null;
    try { if (window.NKR) doc = (await api(`/api/runs/${runId}/editor`)).doc; } catch (_) {}
    const styled = doc && (doc.posts || []).length;
    const date = new Date((r.created || Date.now() / 1000) * 1000).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
    document.title = `${b.brand} — ${k.idea.name} · BrandMythus`;

    const slides = [
      slide(`<div class="kick mono"><b>BrandMythus</b> for ${esc(b.brand)} · ${date}</div>
        <h1 class="mega reveal">${esc(k.idea.name)}</h1>
        <div class="meta-row reveal"><span style="background:var(--bone);color:var(--ink);font-size:16px;letter-spacing:0;text-transform:none;font-family:var(--f-sans);font-weight:600">“${esc(k.idea.line)}”</span></div>`, p.photo),
      slide(`<div class="kick mono"><b>01</b> What we noticed</div><p class="quote reveal">“${esc(k.brand.insight)}”</p>
        <p class="lede2 reveal">${esc(b.audience)} · ${esc(b.product)}</p>`),
      slide(`<div class="kick mono"><b>02</b> The idea</div><h2 class="big reveal">${esc(k.idea.summary)}</h2>
        <p class="lede2 reveal">${esc(k.idea.why || "")}</p>`),
      slide(`<div class="kick mono"><b>03</b> The ad · ${p.duration ? Math.round(p.duration) + " seconds" : ""} for Reels &amp; Shorts</div>
        <div class="film"><div id="filmPhone"></div>
          <div><h2 class="big reveal" style="font-size:clamp(36px,4.4vw,72px)">Press play.</h2>
          <div class="scenes reveal">${k.reel.map((s, i) => `<div class="scene" data-i="${i}"><b>${String(i + 1).padStart(2, "0")}</b><div><p>${esc(s.text)}</p><small>${esc(s.vo)}</small></div></div>`).join("")}</div></div></div>`),
      styled ? slide(`<div class="kick mono"><b>04</b> The posts</div><h2 class="big reveal">One idea. ${(doc && doc.posts || p.posts || []).length} ways to say it.</h2>
        <div class="board2 reveal" style="grid-auto-columns:minmax(220px,1fr)">${doc.posts.map((x, i) => `<figure><canvas class="pc" data-i="${i}" width="1080" height="1350"></canvas><figcaption><span>${esc(x.type || "post")}</span>${esc(x.caption || "")}</figcaption></figure>`).join("")}</div>`)
      : (p.posts || []).length ? slide(`<div class="kick mono"><b>04</b> The posts</div><h2 class="big reveal">One idea. ${(doc && doc.posts || p.posts || []).length} ways to say it.</h2>
        <div class="board2 reveal" style="grid-auto-columns:minmax(220px,1fr)">${p.posts.map((x) => `<figure><img src="${x.url}" alt="${esc(x.layout)}" style="aspect-ratio:auto"><figcaption><span>${esc(x.layout)}</span>${esc(x.caption || "")}</figcaption></figure>`).join("")}</div>`) : "",
      slide(`<div class="kick mono"><b>05</b> The brand</div><h2 class="big reveal">How ${esc(b.brand)} looks and sounds.</h2>
        <div class="roll reveal">${k.brand.colors.map((c) => `<div style="background:${c};min-height:180px;display:grid;align-content:end"><p class="mono" style="color:${parseInt(c.slice(1), 16) > 0x888888 ? "#14110e" : "#f6f0e6"}">${c}</p></div>`).join("")}</div>
        <div class="chips2 reveal"><span>Voice: ${esc(k.brand.voice || "")}</span>${(k.hashtags || []).map((h) => `<span style="color:var(--haldi)">${esc(h)}</span>`).join("")}</div>`),
      slide(`<div class="kick mono"><b>06</b> Sign-off</div><h2 class="mega reveal" style="font-size:clamp(56px,9vw,150px)">Approve it.<br><em>Post it.</em></h2>
        <div class="final-cta reveal">
          ${p.package ? `<a class="btn primary" href="${p.package}" download data-cursor="Save">Download the campaign kit</a>` : ""}
          ${p.reel ? `<a class="btn" href="${p.reel}" download data-cursor="Save">Download the ad</a>` : ""}
          <a class="btn" href="studio.html" data-wipe data-cursor="New">Start a new campaign</a>
        </div>
        <p class="lede2 reveal" style="font-size:15px">The kit: the ad, the posts, captions, the main photo and campaign notes. AI-assisted visuals are labelled; paid posts carry #ad.</p>`),
    ].filter(Boolean);
    $("#deck").innerHTML = slides.join("");
    const back = $("#backTo"); back.href = `hq.html?brand=${encodeURIComponent(b.brand)}`; back.textContent = `← ${b.brand}`; back.hidden = !!b.sample;
    $("#slideNo").textContent = `01 / ${String(slides.length).padStart(2, "0")}`;

    if (styled) {
      await Promise.all([NKR.image(doc.brand.logo), ...(doc.library || []).filter((a) => !a.video).map((a) => NKR.image(a.url))]);
      await Promise.all(Object.keys(NKR.FONTS).map(NKR.loadFonts).concat(NKR.loadWorld(doc)));
      $$("canvas.pc").forEach((cv) => NKR.slide(cv.getContext("2d"), 1080, 1350, doc, doc.posts[+cv.dataset.i], 0, 1));
    }
    const ph = NK.phone($("#filmPhone"), { brand: b.brand, caption: k.posts[0]?.caption || k.idea.line });
    if (p.reel) {
      const v = ph.setVideo(p.reel_web || p.reel, p.poster, true);
      new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting && !NK.reduce) { if (!v.src) v.src = v.dataset.src; v.play().catch(() => {}); } else v.pause(); }), { threshold: 0.5 }).observe($("#filmPhone"));
    } else if (p.photo) ph.showFrame(p.photo);

    const secs = $$(".slide");
    $("#dots").innerHTML = secs.map((_, i) => `<a href="#" data-i="${i}" aria-label="Slide ${i + 1}"></a>`).join("");
    const dots = $$("#dots a");
    const io = new IntersectionObserver((es) => es.forEach((e) => {
      if (!e.isIntersecting) return;
      const i = secs.indexOf(e.target);
      dots.forEach((d, j) => d.classList.toggle("on", j === i));
      $("#slideNo").textContent = `${String(i + 1).padStart(2, "0")} / ${String(secs.length).padStart(2, "0")}`;
    }), { rootMargin: "-45% 0px -45% 0px" });
    secs.forEach((s) => io.observe(s));
    let batch = [], bt = 0;
    const rv = new IntersectionObserver((es) => es.forEach((e) => {
      if (!e.isIntersecting || e.target._in) return;
      e.target._in = true; rv.unobserve(e.target); batch.push(e.target);
      clearTimeout(bt); bt = setTimeout(() => { gsap.to(batch, { autoAlpha: 1, y: 0, duration: 0.9, ease: "expo.out", stagger: 0.08 }); batch = []; }, 16);
    }), { rootMargin: "0px 0px -8% 0px", threshold: 0.01 });
    $$(".reveal").forEach((x) => rv.observe(x));
    const go = (d) => secs[Math.max(0, Math.min(secs.length - 1, dots.findIndex((x) => x.classList.contains("on")) + d))].scrollIntoView({ behavior: "smooth" });
    addEventListener("keydown", (e) => {
      if (["ArrowDown", "PageDown", " ", "ArrowRight"].includes(e.key)) { e.preventDefault(); go(1); }
      if (["ArrowUp", "PageUp", "ArrowLeft"].includes(e.key)) { e.preventDefault(); go(-1); }
    });
    $("#dots").addEventListener("click", (e) => { const a = e.target.closest("a"); if (a) { e.preventDefault(); secs[+a.dataset.i].scrollIntoView({ behavior: "smooth" }); } });
    addEventListener("beforeprint", () => gsap.set(".reveal", { autoAlpha: 1, y: 0 }));
  }
  load();
})();
