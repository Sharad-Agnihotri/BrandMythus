/* Brand HQ: every brand in one place. Each tab does one job and says what it is in one plain line. */
(function () {
  const { api, esc } = NK;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const mem = { get: (k) => { try { return localStorage.getItem("bm_hq_" + k); } catch (_) { return null; } }, set: (k, v) => { try { localStorage.setItem("bm_hq_" + k, v); } catch (_) {} } };
  let list = [], current = null, busy = false, tab = "home", filter = "all", histFilter = "all", draftAsk = "";

  const STATUS = { awaiting_approval: "Needs your OK", ready: "Ready to post", posted: "Posted", rejected: "Rejected" };
  const GOALS = { awareness: "more people knowing it", engagement: "more likes and shares", followers: "more followers", sales: "more sales", launch: "a launch" };
  const WHY = { trend: "Rides a trend", moment: "For an upcoming date", competitor_gap: "Something competitors miss", audience_insight: "A truth about your buyers",
    whats_working: "More of what worked", bold_test: "A bold test" };
  const ATTR = { emotion: "Feeling", theme: "Theme", format: "Style", cultural_ref: "Cultural hook", type: "Reason" };
  const STEPS = ["Looking at your results so far", "Finding the best idea right now", "Choosing the theme", "Writing the campaign", "Making the reel and posts",
    "Checking quality and facts", "Getting it ready", "Saving it to your campaigns"];
  const when = (t) => {
    if (!t) return "";
    const d = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(t * 1000).setHours(0, 0, 0, 0)) / 864e5);
    return d <= 0 ? "today" : d === 1 ? "yesterday" : d < 7 ? `${d} days ago` : new Date(t * 1000).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  };
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const hue = (s) => ["#8A4B2A", "#6E5A2B", "#4F5B33", "#7A3B32", "#5B4636", "#80612F"][[...s.toLowerCase()].reduce((a, c) => a + c.charCodeAt(0), 0) % 6];
  const avatar = (c) => c.logo ? `<img src="${esc(c.logo)}" alt="">` : `<b style="background:${hue(c.brand)}">${esc(c.brand.trim()[0].toUpperCase())}</b>`;
  const intro = (title, text, act = "") => `<div class="intro"><div><h2>${title}</h2><p>${text}</p></div>${act}</div>`;

  /* ------------------------------------------------------------------ brands */
  async function loadBrands(select) {
    list = await api("/api/brands");
    drawList();
    const q = new URLSearchParams(location.search).get("brand");
    const qTab = new URLSearchParams(location.search).get("tab");
    if (qTab && ["home", "campaigns", "brand", "history"].includes(qTab)) tab = qTab;
    const id = select || (current && list.some((b) => b.id === current.brand.id) && current.brand.id)
      || (q && (list.find((b) => b.brand.toLowerCase() === q.toLowerCase()) || {}).id)
      || (list.some((b) => b.id === mem.get("last")) && mem.get("last")) || (list[0] && list[0].id);
    if (id) return openBrand(id);
    current = null;
    $("#emptyHq").hidden = false; $("#bview").hidden = true;
  }
  function drawList() {
    const f = $("#find").value.trim().toLowerCase();
    $("#brandCount").textContent = list.length || "";
    $("#findRow").hidden = list.length < 7;
    const shown = list.filter((b) => !f || `${b.brand} ${b.product}`.toLowerCase().includes(f));
    $("#brandList").innerHTML = shown.map((b) => `<button data-id="${b.id}" class="${current && current.brand.id === b.id ? "on" : ""}" ${current && current.brand.id === b.id ? 'aria-current="true"' : ""}>
      <span class="av2">${avatar(b)}</span><span class="nm"><b>${esc(b.brand)}</b><small>${b.campaigns ? plural(b.campaigns, "campaign") : "No campaigns yet"}${b.autopilot ? " · autopilot on" : ""}</small></span>
      ${b.waiting ? `<i title="${b.waiting} waiting for your OK">${b.waiting}</i>` : ""}</button>`).join("") || `<p class="dim side-none">${list.length ? "No brand by that name." : "No brands yet."}</p>`;
  }
  $("#find").addEventListener("input", drawList);
  $("#brandList").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { if (busy && b.dataset.id !== current.brand.id) return say("Let this finish first, then switch brands."); openBrand(b.dataset.id, b.dataset.id !== (current && current.brand.id) ? "home" : tab); } });

  async function openBrand(id, to) {
    const changed = !current || current.brand.id !== id;
    try {
      current = await api(`/api/brands/${id}`);
    } catch (_) {
      say("Couldn't load that brand. Please try again.");
      return;
    }
    mem.set("last", id);
    BM.setBrand(current.card, true);
    $("#emptyHq").hidden = true; $("#bview").hidden = false;
    if (changed) { filter = "all"; draftAsk = ""; if (!busy) $("#run").hidden = true; }
    if (to) tab = to;
    drawList();
    render();
    if (changed) { $("#brandList .on")?.scrollIntoView({ block: "nearest", inline: "center" }); }
  }

  function render() {
    const { brand: b, card: c } = current;
    $("#bAv").innerHTML = avatar(c);
    $("#bName").textContent = b.brand;
    $("#bWhat").textContent = [b.product, b.audience && `for ${b.audience}`].filter(Boolean).join(", ");
    $("#tWait").textContent = c.waiting || "";
    $("#tAuto").textContent = b.autopilot ? "on" : "";
    if ($("#tHist")) $("#tHist").textContent = (current.history || []).length || "";
    drawPath();
    setTab(tab);
  }
  const measured = () => current.posts.some((p) => (p.metrics || {}).views);
  function drawPath() {
    const c = current.card;
    const b = current.brand, it = (b.flow || {}).items || [];
    const done = [!!(b.identity || {}).colors, !!(b.brain || {}).positioning, it.length > 0, it.some((x) => ["awaiting", "approved", "posted"].includes(x.status)), it.some((x) => x.status === "posted") || c.posted > 0, measured()];
    // each step opens where that work happens: the profile, the plan, or the campaigns waiting at that stage
    const names = [["Identity read", "Read identity", "brand"], ["Brand understood", "Understand", "brand"], ["Month planned", "Plan month", "home"], ["Posts made", "Make posts", "campaigns", "awaiting_approval"], ["Posted", "Post", "campaigns", "ready"], ["Learning", "Learn", "campaigns", "posted"]];
    const now = done.indexOf(false);
    $("#path").innerHTML = names.map(([yes, todo, t, f], i) => `<li class="${done[i] ? "done" : i === now ? "now" : ""}"><button data-go="${t}"${f ? ` data-f="${f}"` : ""}><i>${done[i] ? "" : i + 1}</i><span>${done[i] ? yes : todo}</span></button></li>`).join("");
  }
  function setTab(t) {
    tab = t;
    $("#bview").dataset.tab = t;
    $$("#tabs button").forEach((b) => { b.setAttribute("aria-selected", b.dataset.tab === t); b.tabIndex = b.dataset.tab === t ? 0 : -1; });
    $("#tabs [aria-selected=true]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    $("#pane").innerHTML = PANES[t]();
  }
  $("#tabs").addEventListener("click", (e) => { const b = e.target.closest("[data-tab]"); if (b) setTab(b.dataset.tab); });
  $("#tabs").addEventListener("keydown", (e) => {
    if (!/Arrow(Left|Right)/.test(e.key)) return;
    const all = $$("#tabs button"), i = all.findIndex((b) => b.dataset.tab === tab), n = all[(i + (e.key === "ArrowRight" ? 1 : -1) + all.length) % all.length];
    setTab(n.dataset.tab); n.focus();
  });

  /* ------------------------------------------------------------------ the one thing to do next */
  function next() {
    const c = current.card, ps = current.posts, b = current.brand;
    const wait = ps.filter((p) => p.status === "awaiting_approval"), ready = ps.filter((p) => p.status === "ready"), blind = ps.filter((p) => p.status === "posted" && !(p.metrics || {}).views);
    if (wait.length) return { t: `${plural(wait.length, "campaign")} ${wait.length === 1 ? "needs" : "need"} your OK`, p: `“${wait[0].title}” was made for you. Look at it, then approve or reject it.`, act: "Review it", go: "campaigns", f: "awaiting_approval" };
    if (!c.studied && !c.campaigns) return { t: `Let us study ${b.brand}`, p: "We read your details and website, then work out your buyers, your competitors and what to say. About a minute.", act: "Study this brand", cmd: "REFRESH" };
    if (blind.length) return { t: "Tell us how it did", p: `You posted “${blind[0].title}”. Add its views, likes and shares, and the next campaign learns from it.`, act: "Add results", go: "campaigns", f: "posted" };
    if (ready.length) return { t: `“${ready[0].title}” is ready to post`, p: "Open it, change anything you like, download it and post it. Then mark it as posted here.", act: "Open in the Edit Room", href: `edit.html?run=${ready[0].run_id}`, go2: true };
    return { t: "Make the next campaign", p: "One click. We find the idea, write it and design it.", act: "Make a campaign", cmd: "POST" };
  }

  /* ------------------------------------------------------------------ the growth flow: one line, each step feeding the next */
  const DAY = (d) => new Date(d + "T00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
  const KIND = { product: "Product", meme: "Relatable", tips: "How-to", story: "Story", offer: "Offer", festive: "Moment" };
  const ST = { planned: "Planned", making: "Being made", awaiting: "Needs your OK", approved: "Approved", posted: "Posted", rejected: "Rejected" };
  function flowItem(x) {
    const act = { planned: `<button class="btn sm" data-cmd="MAKE ${x.id}" ${busy ? "disabled" : ""}>Make it now</button>`, making: `<span class="dim">Our team is on it…</span>`,
      awaiting: `<button class="btn main sm" data-st="ready" data-id="${x.post_id}">Approve</button><button class="btn sm" data-st="rejected" data-id="${x.post_id}">Reject</button><a class="btn sm ghost" href="edit.html?run=${x.run_id}">Open</a>`,
      approved: `<a class="btn sm" href="edit.html?run=${x.run_id}">Open</a><button class="btn sm ghost" data-st="posted" data-id="${x.post_id}">I posted it</button>`,
      posted: x.score != null ? `<span class="score">Scored ${x.score}</span>` : `<button class="btn sm" data-go="campaigns" data-f="posted">Add results</button>`,
      rejected: `<button class="btn sm" data-cmd="MAKE ${x.id}" ${busy ? "disabled" : ""}>Make it again</button>` }[x.status] || "";
    return `<li class="fi st-${x.status}">${x.thumb ? `<img src="${esc(x.thumb)}" alt="">` : `<span class="ph">${esc(KIND[x.type] || x.type)}</span>`}
      <div><small>${DAY(x.date)} · ${esc(KIND[x.type] || x.type)}${x.pillar ? ` · ${esc(x.pillar)}` : ""}</small><b>${esc(x.title || x.idea)}</b>${x.title ? `<span>${esc(x.idea)}</span>` : x.why ? `<span>${esc(x.why)}</span>` : ""}</div>
      <div class="fa"><i class="chip">${ST[x.status] || x.status}</i>${act}</div></li>`;
  }
  function growth() {
    const b = current.brand, id = b.identity || {}, br = b.brain || {}, f = b.flow || {}, it = f.items || [], L = current.learnings || {};
    if (!it.length) return `<section class="growstart"><span>Start here</span><h2>Grow ${esc(b.brand)}, one connected month at a time</h2>
      <ol><li><b>We read your brand identity</b> your colours, typeface, logo and style, from your website and logo</li><li><b>We understand your buyers</b> what they need and how they talk</li>
      <li><b>We plan the next 30 days</b> every post with its day and its reason</li><li><b>We make each post</b> in your own look, a few days before its day</li><li><b>You approve</b> nothing goes out without your OK</li><li><b>Results come back</b> and the next month is planned from what worked</li></ol>
      <button class="btn main" data-cmd="GROW" ${busy ? "disabled" : ""}>Start growing ${esc(b.brand)}</button><p class="dim">About 5 minutes for the first post. You can leave this page open and look around.</p></section>`;
    const n = (s) => it.filter((x) => x.status === s).length, next = it.find((x) => x.status === "awaiting");
    const font = (id.type || {}).head;
    return `${next ? `<section class="nextbox"><span>Waiting for you</span><h2>${esc(next.title || next.idea)}</h2><p>For ${DAY(next.date)}. Look at it, then approve or reject. Approved posts go out on their day.</p><div class="row">${flowItem(next).match(/<div class="fa">([\s\S]*)<\/div><\/li>$/)[1]}</div></section>` : ""}
      <ol class="flowv">
        <li class="done"><h3>1. Your brand identity</h3>${id.colors ? `<div class="ident"><div class="sw">${id.colors.map((c) => `<i style="background:${c}" title="${c}"></i>`).join("")}</div>
          <div class="tf" style="font-family:'${esc(font || "inherit")}'">Aa <span>${esc(font || "")}${(id.type || {}).matched === "same" ? "" : `, closest to ${esc((id.type || {}).from || "")}`}</span></div>${current.card.logo ? `<img class="lg" src="${esc(current.card.logo)}" alt="Logo">` : ""}</div>
          <p class="dim">${esc((id.found || []).join(" · "))}${(id.personality || []).length ? ` · Feels ${esc(id.personality.join(", "))}` : ""}</p>` : `<p class="dim">Not read yet.</p>`}</li>
        <li class="${br.positioning ? "done" : ""}"><h3>2. What we understood</h3>${br.positioning ? `<p>${esc(br.positioning)}</p><p class="dim">Talks about ${esc((br.pillars || []).join(" · "))}${br.voice ? ` · sounds ${esc(br.voice)}` : ""}</p>` : `<p class="dim">Not yet.</p>`}<button class="lnk" data-go="brand">See everything we know</button></li>
        <li class="done"><h3>3. This month's plan <small>${it.length} posts · ${n("posted")} posted · ${n("approved")} approved · ${n("awaiting")} waiting · ${n("planned")} to make</small></h3>
          <ul class="fl">${it.map(flowItem).join("")}</ul><button class="lnk" data-cmd="PLAN" ${busy ? "disabled" : ""}>Plan the month again</button></li>
        <li class="${L.measured ? "done" : ""}"><h3>4. What we're learning</h3>${L.measured ? `<p>${L.measured} posts measured, average score ${L.avg}.${(L.works || []).length ? ` Works best: ${esc(L.works.slice(0, 3).map((w) => w.value).join(", "))}.` : ""}</p>` : `<p class="dim">After your posts go out, add their numbers (or connect Instagram) and next month is planned from what worked.</p>`}
          ${f.learned_from && f.learned_from !== "nothing measured yet" ? `<p class="dim">This month was planned from: ${esc(f.learned_from)}</p>` : ""}${(() => { const posted = (current.posts || []).filter((p) => p.status === "posted"), blind = posted.filter((p) => !(p.metrics || {}).views); if (blind.length) return `<button class="btn main sm" data-go="campaigns" data-f="posted">Add Results</button>`; if (!posted.length) return `<a class="btn main sm" href="studio.html?brand=${encodeURIComponent(b.id)}">Create your first campaign</a>`; return ""; })()}</li>
      </ol>
      <section class="sheet autobox"><label class="auto"><input type="checkbox" id="autoToggle" ${b.autopilot ? "checked" : ""}><span class="sw"></span><span><b>${b.autopilot ? "The flow moves by itself" : "The flow is paused"}</b><small>${b.autopilot ? "Each post is made a few days before its day and waits for your OK. Nothing is posted without it." : "Posts are made only when you press Make it now."}</small></span></label></section>`;
  }

  const PANES = {
    home() {
      return intro("Monthly plan", "Start once and Brand HQ runs the month: it plans each post, makes it ahead of its day, waits for your OK, posts it and learns what works.") + growth();
      const { card: c, learnings: L, brand: b, stale } = current, n = next(), guide = mem.get("guide") !== "off";
      const last = current.posts[0];
      return `${stale ? `<div class="tip">You changed this brand's details after we studied it. <button data-cmd="REFRESH">Study it again</button></div>` : ""}
      <section class="nextbox"><span>What to do next</span><h2>${esc(n.t)}</h2><p>${esc(n.p)}</p>
        ${n.href ? `<a class="btn main" href="${n.href}">${n.act}</a><button class="btn ghost" data-go="campaigns" data-f="ready">See all ${plural(c.ready, "ready campaign")}</button>` : n.cmd ? `<button class="btn main" data-cmd="${n.cmd}">${n.act}</button>` : `<button class="btn main" data-go="${n.go}" data-f="${n.f}">${n.act}</button>`}
      </section>
      <section class="makebox"><h3>Make a campaign</h3><p>You get one idea, a video ad, posts and captions in a few minutes. Nothing is posted until you say so.</p>
        <form id="askForm"><input id="askText" maxlength="300" value="${esc(draftAsk)}" placeholder="Anything special? Leave empty and we decide" aria-label="Anything special for this campaign?"><button class="btn main" ${busy ? "disabled" : ""}>Make it</button></form>
        <div class="sug">${["For an upcoming festival", "Something funny people will share", b.offer ? `About our offer: ${b.offer}` : "Show the product clearly"].map((x) => `<button type="button" data-sug="${esc(x)}">${esc(x)}</button>`).join("")}</div></section>
      <section class="stats">
        <button data-go="campaigns" data-f="all"><b>${c.campaigns}</b><span>made</span></button>
        <button data-go="campaigns" data-f="awaiting_approval"><b>${c.waiting}</b><span>need your OK</span></button>
        <button data-go="campaigns" data-f="ready"><b>${c.ready}</b><span>ready to post</span></button>
        <button data-go="campaigns" data-f="posted"><b>${c.posted}</b><span>posted</span></button>
        <button data-go="results"><b>${L.measured ? L.avg : "–"}</b><span>average score</span></button>
      </section>
      ${last ? `<section class="lastbox"><div class="sec-t"><h3>Latest campaign</h3><button class="lnk" data-go="campaigns" data-f="all">See all</button></div><div class="cards">${campCard(last)}</div></section>` : ""}
      <section class="guide ${guide ? "" : "shut"}"><button class="guide-t" id="guideT" aria-expanded="${guide}"><h3>How Brand HQ works</h3><span>${guide ? "Hide" : "Show"}</span></button>
        <div class="guide-in">${[["campaigns", "Campaigns", "Everything made for this brand, from here or Create. Approve, edit, download, mark as posted."],
          ["results", "Results", "Type in how a post did. We show which feelings and themes work, and use that next time."],
          ["brand", "Brand & audience", "What we know about the brand and its buyers. If something's wrong, edit the details."],
          ["market", "Market", "Dates coming up, what people are searching, and news about competitors."],
          ["auto", "Autopilot", "Makes a few drafts a week by itself. It never posts without your OK."]].map(([k, t, p]) => `<button data-go="${k}"><b>${t}</b><span>${p}</span></button>`).join("")}</div></section>`;
    },

    campaigns() {
      const ps = current.posts, n = (s) => ps.filter((p) => p.status === s).length;
      const fs = [["all", "All", ps.length], ["awaiting_approval", "Needs your OK", n("awaiting_approval")], ["ready", "Ready to post", n("ready")], ["posted", "Posted", n("posted")], ["rejected", "Rejected", n("rejected")]].filter((f) => f[0] === "all" || f[2] || f[0] === filter);
      const shown = ps.filter((p) => filter === "all" || p.status === filter);
      return intro("Campaigns", "Every campaign made for this brand, here or in Create. Open one to change anything, then post it.", `<button class="btn main" data-go="home">Make a campaign</button>`) +
        `<div class="filters">${fs.map(([k, t, c]) => `<button data-f2="${k}" aria-pressed="${filter === k}">${t} <i>${c}</i></button>`).join("")}</div>
        ${shown.length ? `<div class="cards">${shown.map(campCard).join("")}</div>` : `<p class="none">${ps.length ? "Nothing here right now." : "No campaigns yet. Make the first one from Home."}</p>`}`;
    },

    results() {
      const L = current.learnings || {}, rows = [...(L.works || []), ...(L.doesnt || [])].filter((r) => r.value);
      const due = current.posts.filter((p) => p.status === "posted" && !(p.metrics || {}).views);
      return intro("Results", "See what works for this brand. Add the numbers from Instagram after you post, and every new campaign uses them.", L.measured ? `<button class="btn" data-cmd="REPORT">Write me a report</button>` : "") +
        (due.length ? `<div class="tip">${plural(due.length, "posted campaign")} ${due.length === 1 ? "has" : "have"} no results yet. <button data-go="campaigns" data-f="posted">Add results</button></div>` : "") +
        (!L.measured ? `<div class="howto3"><div><i>1</i><b>Post a campaign</b><span>Download it from Campaigns and put it on Instagram.</span></div><div><i>2</i><b>Wait a day or two</b><span>Let people see it.</span></div><div><i>3</i><b>Add the numbers</b><span>Views, likes, shares, saves. Then what works shows up here.</span></div></div>`
          : `<section class="stats three"><div><b>${L.measured}</b><span>${L.measured === 1 ? "campaign" : "campaigns"} measured</span></div><div><b>${L.avg}</b><span>average score</span></div>${L.best_post ? `<div><b class="txt">${esc(L.best_post.title)}</b><span>best so far, scored ${L.best_post.score}</span></div>` : ""}</section>
          <p class="explain"><b>What the score means:</b> how much people reacted for every 100 views. A like counts 1, a comment 2, a share or save 3. Clicks and sales count most.</p>
          ${rows.length ? `<div class="lifts"><h3>What does better or worse than your average</h3>${rows.map((r) => {
            const d = Math.round((r.lift - 1) * 100);
            return `<div class="lift"><span><small>${ATTR[r.attribute] || esc(r.attribute)}</small>${esc(r.value)}</span><div class="bar"><i class="${d >= 0 ? "up" : "down"}" style="width:${Math.min(50, Math.abs(d))}%"></i></div><b>${d >= 0 ? "+" : ""}${d}%</b></div>`; }).join("")}</div>` : '<p class="none">Add results for two or three more campaigns to see patterns.</p>'}`);
    },

    brand() {
      const b = current.brand, br = b.brain || {}, cu = b.culture || {}, ap = br.audience_psychology || {}, u = b.understood || {};
      const row = (k, v) => v && (!Array.isArray(v) || v.length) ? `<div><dt>${k}</dt><dd>${Array.isArray(v) ? `<ul>${v.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : esc(v)}</dd></div>` : "";
      const details = `<section class="sheet"><div class="sec-t"><h3>Your details</h3><button class="lnk" data-edit>Edit</button></div><dl>
        ${row("What you sell", b.product)}${row("Why people choose it", b.truth)}${row("Who it's for", b.audience)}${row("Price", b.price)}${row("Offer", b.offer)}${row("Proof", b.proof)}
        ${row("Language", b.language)}${row("Goal", GOALS[b.objective] && GOALS[b.objective][0].toUpperCase() + GOALS[b.objective].slice(1))}${row("Never say", b.never)}${row("Website", b.website)}</dl></section>`;
      const studied = !!br.positioning;
      const study = studied ? `
        <section class="sheet"><h3>The brand</h3><dl>${row("In one line", br.positioning)}${row("What to talk about", br.pillars)}${row("How it should sound", br.voice)}${row("Never do", br.never)}
          ${(br.competitors || []).length ? `<div><dt>Competitors, and what they miss</dt><dd><ul>${br.competitors.map((c) => `<li><b>${esc(c.name)}</b> ${esc(c.weakness || "")}</li>`).join("")}</ul></dd></div>` : ""}</dl></section>
        <section class="sheet"><h3>The buyers</h3><dl>${row("Their day", ap.daily_reality)}${row("What they need", ap.needs)}${row("What worries them", ap.fears)}${row("What they want to be", ap.aspirations)}${row("What makes them buy", ap.triggers)}</dl></section>
        <section class="sheet"><h3>How they live and talk</h3><dl>${row("What they're proud of", cu.identity)}${row("How they talk", (cu.language || {}).style)}${row("What they share", cu.memes)}${row("Where they scroll", (cu.behaviour || {}).platforms)}${row("Best time to post", (cu.behaviour || {}).best_times)}${row("What would feel fake to them", cu.native_test)}</dl></section>`
        : `<section class="sheet study"><h3>Not studied yet</h3><p>We work out who buys ${esc(b.brand)}, what they care about, who you compete with and how you should sound. It takes about a minute.</p><button class="btn main" data-cmd="REFRESH" ${busy ? "disabled" : ""}>Study this brand</button></section>
           ${u.buyer || u.why_buy ? `<section class="sheet"><h3>From your last brief</h3><dl>${row("Who buys", u.buyer)}${row("Why they buy", u.why_buy)}${row("Facts we may use", u.facts)}${row("Tone", u.tone)}${row("Avoid", u.avoid)}</dl></section>` : ""}`;
      return intro("Brand &amp; audience", "What we know, and what every campaign is built on. Your own details always win.", studied ? `<button class="btn" data-cmd="REFRESH" ${busy ? "disabled" : ""}>Study again</button>` : "") +
        (current.stale ? `<div class="tip">You changed the details after this was written. <button data-cmd="REFRESH">Study it again</button></div>` : "") +
        `<div class="sheets">${details}${study}</div>${studied ? `<p class="explain">The study is written by AI from your details${br.website_read ? " and website" : ""}, ${when(br.updated)}. Check it before you rely on it, especially the competitors.</p>` : ""}`;
    },

    market() {
      const it = current.brand.intel || {}, cu = current.brand.culture || {};
      const angle = (n) => ((cu.moments || []).find((m) => (m.name || "").toLowerCase() === n.toLowerCase()) || {}).angle;
      const studied = current.card.studied;
      return intro("Market", "What's coming up and what's being talked about, so you post at the right time.", studied ? `<button class="btn" data-cmd="WATCH" ${busy ? "disabled" : ""}>Check again</button>` : "") +
        (!it.updated ? `<div class="tip">Nothing checked yet. <button data-cmd="${studied ? "WATCH" : "REFRESH"}">${studied ? "Check the market" : "Study this brand first"}</button></div>` :
        `<div class="sheets mk">
        <section class="sheet"><h3>Dates coming up</h3><p class="s-sub">Good reasons to post. Click one to make a campaign for it.</p><ul class="dates">${(it.moments || []).map((m) => {
          const days = m.date ? Math.ceil((new Date(m.date) - new Date().setHours(0, 0, 0, 0)) / 864e5) : m.days_away;
          return days < 0 ? "" : `<li><button data-make="For ${esc(m.name)}"><b>${esc(m.name)}</b><span>${days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`}</span>${angle(m.name) ? `<em>${esc(angle(m.name))}</em>` : ""}</button></li>`; }).join("") || "<li class='dim'>No big dates soon.</li>"}</ul></section>
        <section class="sheet"><h3>Trending in India</h3><p class="s-sub">Confirmed in more than one place. Only use what truly fits.</p><ul class="plain">${(it.trends || []).slice(0, 8).map((t) => `<li>${esc(t.term)} <small>${esc({ rising: "going up", peak: "at its top", fading: "going down", new: "new", steady: "" }[t.lifecycle] || t.lifecycle || "")}</small></li>`).join("") || "<li class='dim'>Couldn't read the trends last time.</li>"}</ul><a class="lnk" href="trends.html">See all trends</a></section>
        <section class="sheet"><h3>Competitors in the news</h3><p class="s-sub">From the last 7 days.</p><ul class="plain">${(it.competitor_news || []).slice(0, 6).map((n) => `<li><a href="${NK.safeUrl(n.url)}" target="_blank" rel="noopener">${esc(n.title)}</a> <small>${esc(n.competitor)}</small></li>`).join("") || "<li class='dim'>Nothing this week.</li>"}</ul></section></div>
        <p class="explain">Last checked ${when(it.updated)}.</p>`);
    },

    auto() {
      const b = current.brand, a = current.autopilot || {}, pub = a.publishing || {}, mine = (a.log || []).filter((l) => l.includes(`${b.brand}:`));
      return intro("Autopilot", "Makes campaign drafts for this brand by itself, while the app is running.") +
        `<section class="sheet autobox"><label class="auto"><input type="checkbox" id="autoToggle" ${b.autopilot ? "checked" : ""}><span class="sw"></span><span><b>${b.autopilot ? "Autopilot is on" : "Autopilot is off"}</b><small>${b.autopilot ? "New drafts appear in Campaigns under “Needs your OK”." : "Campaigns are made only when you ask."}</small></span></label>
          <label class="cad">Drafts a week <select id="cadence" ${b.autopilot ? "" : "disabled"}>${[1, 2, 3, 4, 5, 7].map((n) => `<option ${n === (b.cadence || 3) ? "selected" : ""}>${n}</option>`).join("")}</select></label></section>
        <div class="dodont"><div><h3>It does</h3><ul><li>Check dates and market news twice a day</li><li>Make drafts, up to your weekly number</li><li>Stop at 2 drafts waiting, until you decide</li></ul></div>
          <div><h3>It never does</h3><ul><li>Post anything without your OK</li><li>Spend money</li><li>Run when the app is closed</li></ul></div></div>
        <p class="explain">Making drafts takes up part of the team's day. If you run several brands, keep it on for one or two.</p>
        <p class="explain">${pub.instagram ? "Instagram is connected: approved posts can be published for you." : `Instagram isn't connected, so you download and post yourself. <a href="calendar.html">See posting accounts</a>`}</p>
        ${mine.length ? `<section class="sheet"><h3>What it did</h3><ul class="log">${mine.slice(0, 8).map((l) => `<li>${esc(l)}</li>`).join("")}</ul></section>` : ""}`;
    },

    history() {
      const all = current.history || [];
      const GROUP = {
        campaigns: new Set(["campaign_created", "campaign_revised", "campaign_published", "reel_rendered", "ai_videos_generated"]),
        brand: new Set(["brand_created", "brand_updated", "brand_studied", "market_refreshed"]),
        results: new Set(["status_changed", "metrics_logged"]),
      };
      const BADGE = {
        brand_created: "Created",
        brand_updated: "Profile edit",
        brand_studied: "Brand study",
        market_refreshed: "Market radar",
        campaign_created: "Campaign",
        campaign_revised: "Revision",
        campaign_published: "Published",
        reel_rendered: "Reel MP4",
        ai_videos_generated: "AI Video",
        status_changed: "Status",
        metrics_logged: "Results",
      };
      const fs = [
        ["all", "All", all.length],
        ["campaigns", "Campaigns & Reels", all.filter((x) => GROUP.campaigns.has(x.kind)).length],
        ["brand", "Brand & Study", all.filter((x) => GROUP.brand.has(x.kind)).length],
        ["results", "Results & Status", all.filter((x) => GROUP.results.has(x.kind)).length],
      ].filter((f) => f[0] === "all" || f[2] || f[0] === histFilter);
      const shown = all.filter((x) => histFilter === "all" || (GROUP[histFilter] && GROUP[histFilter].has(x.kind)));
      const fmtClock = (ts) => ts ? new Date(ts * 1000).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : "";
      const valStr = (v) => Array.isArray(v) ? v.join(", ") : String(v || "—");
      return intro("Brand history", "Every brief update, study, campaign, reel, revision and Instagram result saved for this brand.") +
        `<div class="filters">${fs.map(([k, t, c]) => `<button data-hf="${k}" aria-pressed="${histFilter === k}">${t} <i>${c}</i></button>`).join("")}</div>` +
        (shown.length ? `<ol class="hist-list">${shown.map((h) => {
          const m = h.meta || {};
          const changes = Array.isArray(m.changes) ? m.changes : [];
          const links = [
            m.run_id ? `<a class="btn sm" href="edit.html?run=${esc(m.run_id)}">Open in Edit Room</a>` : "",
            m.run_id ? `<a class="btn sm ghost" href="pitch.html?run=${esc(m.run_id)}">Presentation</a>` : "",
            m.reel ? `<a class="btn sm ghost" href="${esc(m.reel)}" download>Reel MP4</a>` : "",
            m.package ? `<a class="btn sm ghost" href="${esc(m.package)}" download>Download ZIP</a>` : "",
          ].filter(Boolean).join("");
          return `<li class="hist-item kind-${esc(h.kind)}">
            <div class="hist-top"><span class="hist-badge">${esc(BADGE[h.kind] || h.kind)}</span><time class="hist-time">${esc(when(h.ts))} · ${esc(fmtClock(h.ts))}</time></div>
            <h4>${esc(h.title)}</h4>
            ${h.detail ? `<p class="hist-detail">${esc(h.detail)}</p>` : ""}
            ${changes.length ? `<ul class="hist-diff">${changes.map((c) => `<li><b>${esc(c.label)}:</b> <span class="dim">${esc(valStr(c.before))}</span> → <span>${esc(valStr(c.after))}</span></li>`).join("")}</ul>` : ""}
            ${links ? `<div class="hist-links">${links}</div>` : ""}
          </li>`;
        }).join("")}</ol>` : `<p class="none">No history recorded yet for this filter.</p>`);
    },
  };

  function campCard(p) {
    const m = p.metrics || {}, a = p.assets || {}, img = a.poster || ((a.posts || [])[0] || {}).url;
    const from = p.source === "studio" ? "Made in Create" : p.status === "awaiting_approval" ? "Made by Autopilot" : "Made in Brand HQ";
    const main = { awaiting_approval: `<button class="btn main sm" data-st="ready" data-id="${p.id}">Approve</button><button class="btn sm" data-st="rejected" data-id="${p.id}">Reject</button>`,
      ready: `<a class="btn main sm" href="edit.html?run=${p.run_id}">Open</a><button class="btn sm" data-st="posted" data-id="${p.id}">I posted it</button>`,
      posted: `<button class="btn main sm" data-log="${p.id}">${m.views ? "Update results" : "Add results"}</button>`,
      rejected: `<button class="btn sm" data-st="ready" data-id="${p.id}">Bring it back</button>` }[p.status] || "";
    const why = (p.plan || {}).why || (p.opportunity || {}).why_now || "";
    return `<article class="camp" data-id="${p.id}">
      <a class="pic2" href="edit.html?run=${p.run_id}" aria-label="Open ${esc(p.title)}">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : `<span>${esc((p.title || "?")[0])}</span>`}</a>
      <div class="cbody"><span class="status ${esc(p.status)}">${STATUS[p.status] || esc(p.status)}</span>
        <h4>${esc(p.title)}</h4><p class="cline">${esc(p.line || "")}</p>
        <p class="cmeta">${from} ${when(p.created)}${(p.opportunity || {}).type && WHY[p.opportunity.type] ? ` · ${WHY[p.opportunity.type]}` : ""}${p.qa && p.qa.score ? ` · quality ${p.qa.score}/100` : ""}</p>
        ${m.views ? `<p class="cnum"><b>${m.views.toLocaleString("en-IN")}</b> views <b>${m.likes || 0}</b> likes <b>${m.shares || 0}</b> shares <b>${m.saves || 0}</b> saves${p.score != null ? ` · score <b>${p.score}</b>` : ""}</p>` : ""}
        <div class="cacts">${main}<details class="dd"><summary class="btn sm ghost">More</summary><div>${p.status !== "ready" ? `<a href="edit.html?run=${p.run_id}">Open in the Edit Room</a>` : ""}<a href="pitch.html?run=${p.run_id}">Client presentation</a>${a.package ? `<a href="${esc(a.package)}" download>Download everything</a>` : ""}${p.status === "ready" ? `<button data-st="rejected" data-id="${p.id}">Reject</button>` : ""}${p.status === "posted" ? `<button data-st="ready" data-id="${p.id}">I haven't posted it</button>` : `<button data-log="${p.id}">Add results</button>`}</div></details></div>
        ${why ? `<details class="whyd"><summary>Why this idea</summary><p>${esc(why)}</p></details>` : ""}</div>
      <form class="mform" data-form="${p.id}"><p>Copy these from the post's Insights on Instagram. Leave out what you don't know.</p>${[["views", "Views"], ["likes", "Likes"], ["comments", "Comments"], ["shares", "Shares"], ["saves", "Saves"], ["clicks", "Link clicks"], ["sales", "Sales"]].map(([k, t]) => `<label>${t}<input type="number" inputmode="numeric" min="0" name="${k}" value="${m[k] || ""}" ${k === "views" ? "required" : ""}></label>`).join("")}<button type="submit" class="btn main">Save results</button></form>
    </article>`;
  }

  /* ------------------------------------------------------------------ doing things */
  async function runCommand(text) {
    if (!current || busy) return;
    busy = true;
    const word = text.split(" ")[0];
    try {
      const { job_id, command } = await api(`/api/brands/${current.brand.id}/command`, { method: "POST", body: JSON.stringify({ text }) });
      startRun(command, text);
      listen(job_id);
      setTab(tab);
    } catch (err) { busy = false; say(err.message || `Couldn't start ${word.toLowerCase()}. Please try again.`); }
  }
  let t0 = 0, clock = null, kind = "";
  function startRun(command, text = "") {
    kind = command;
    const extra = text.replace(/^POST\s*/i, "");
    const T = { POST: ["Making a campaign", extra ? `“${extra}”. A few minutes; you can look around, just keep this page open.` : "A few minutes. You can look around, just keep this page open."],
      REFRESH: [`Studying ${current.brand.brand}`, "About a minute."], GROW: [`Starting ${current.brand.brand}'s growth`, "Identity, understanding, the month's plan, then the first post. About 5 minutes."],
      PLAN: ["Planning the month", "About half a minute."], MAKE: ["Making the planned post", "A few minutes. Keep this page open."], WATCH: ["Checking the market", "About half a minute."], REPORT: ["Writing your report", "A few seconds."] }[command] || ["Working on it", ""];
    $("#run").hidden = false; $("#run").classList.remove("fin"); $("#runClose").hidden = true;
    $("#runTitle").textContent = T[0]; $("#runSub").textContent = T[1];
    $("#steps").innerHTML = command === "POST" ? STEPS.map((l, i) => `<li data-n="${i + 1}"><i></i><span>${l}</span><span class="note"></span></li>`).join("") : "";
    $("#runBody").innerHTML = "";
    t0 = Date.now();
    clearInterval(clock);
    clock = setInterval(() => { const s = Math.round((Date.now() - t0) / 1000); $("#runTime").textContent = s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`; }, 1000);
    $("#run").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "nearest" });
  }
  $("#runClose").addEventListener("click", () => ($("#run").hidden = true));
  function stepLi(d) {
    let li = $(`#steps li[data-n="${d.n}"]`);
    if (!li || d.n === 0) {
      li = $$("#steps li").find((x) => x.dataset.label === d.label);
      if (!li) { $("#steps").insertAdjacentHTML("beforeend", `<li data-n="${d.n}" data-label="${esc(d.label)}"><i></i><span>${esc(d.label)}</span><span class="note"></span></li>`); li = $("#steps").lastElementChild; }
    }
    return li;
  }
  let failed = false;
  const H = {
    step(d) {
      if (kind === "POST" && d.n === 0 && $(`#steps li[data-n="1"]`) && !$$("#steps li").find((x) => x.dataset.label === d.label)) $("#runSub").textContent = "First we study the brand, then we make the campaign.";
      const li = stepLi(d);
      li.classList.toggle("run", d.state === "run");
      li.classList.toggle("done", d.state === "done");
      if (d.note && d.n !== 3 && d.n !== 7) li.querySelector(".note").textContent = d.note;
    },
    opportunities(d) {
      const o = d.opportunities[d.pick];
      $("#runBody").innerHTML = `<div class="decision"><b>The idea:</b> ${esc(o.title)}<br><b>Why now:</b> ${esc(d.why || o.why_now || "")}${d.post_time ? `<br><b>Best time to post:</b> ${esc(d.post_time)}` : ""}</div>`;
    },
    campaign(p) {
      const a = p.assets || {};
      $("#runBody").insertAdjacentHTML("beforeend", `<div class="result"><div id="runPhone"></div><div><h3>${esc(p.title)}</h3><span class="line">${esc(p.line)}</span>
        <div class="thumbs4">${(a.posts || []).map((x) => `<img src="${esc(x.url)}" alt="">`).join("")}</div>
        <p class="dim rcap">${esc(p.caption)}</p>
        <div class="deliver"><a class="btn main" href="edit.html?run=${p.run_id}">Open in the Edit Room</a>${a.package ? `<a class="btn" href="${esc(a.package)}" download>Download everything</a>` : ""}</div></div></div>`);
      if (a.reel) NK.phone($("#runPhone"), { brand: current.brand.brand, caption: p.caption }).setVideo(a.reel, a.poster);
    },
    report(r) {
      const ul = (t, xs) => (xs || []).length ? `<h4>${t}</h4><ul>${xs.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : "";
      $("#runBody").insertAdjacentHTML("beforeend", r.headline ? `<div class="decision rep"><b>${esc(r.headline)}</b>${ul("Working", r.working)}${ul("Not working", r.not_working)}${ul("Do next", r.next_moves)}</div>` : `<div class="oops">We couldn't write the report just now. Please try again later.</div>`);
    },
    plan() {}, identity() {}, item() {}, brain() {}, culture() {}, intel() {},
    error(d) { failed = true; $("#runBody").insertAdjacentHTML("beforeend", `<div class="oops">${esc(d.msg)}</div>`); finish(); },
    async done() { finish(); },
  };
  async function finish() {
    if (!busy) return;
    busy = false;
    clearInterval(clock);
    $$("#steps li.run").forEach((li) => li.classList.remove("run"));
    $("#runTitle").textContent = failed ? "That didn't work" : { POST: "Your campaign is ready", REFRESH: `${current.brand.brand} is studied`, WATCH: "Market checked", REPORT: "Your report" }[kind] || "Done";
    $("#runSub").textContent = ""; $("#runClose").hidden = false; $("#run").classList.toggle("fin", !failed);
    if (!failed && ["GROW", "PLAN", "MAKE"].includes(kind)) { $("#run").hidden = kind !== "GROW" && kind !== "MAKE"; tab = "home"; }
    else if (!failed && kind !== "POST" && kind !== "REPORT") { $("#run").hidden = true; tab = kind === "WATCH" ? "home" : "brand"; say($("#runTitle").textContent); }
    failed = false;
    await loadBrands(current.brand.id);
  }
  function listen(jobId) {
    const es = new EventSource(`/api/jobs/${jobId}/events`);
    let seen = -1;
    Object.keys(H).forEach((type) => es.addEventListener(type, (e) => {
      if (!e.data || +e.lastEventId <= seen) return;  // a dropped connection also fires "error", without data
      seen = +e.lastEventId;
      try { H[type](JSON.parse(e.data)); } catch (err) { console.error(type, err); }
    }));
    es.addEventListener("end", () => { es.close(); finish(); });
  }

  let sayH;
  function say(msg) {
    let t = $("#hqToast"); if (!t) { t = document.createElement("div"); t.id = "hqToast"; t.setAttribute("role", "status"); document.body.appendChild(t); }
    t.textContent = msg; t.classList.add("on"); clearTimeout(sayH); sayH = setTimeout(() => t.classList.remove("on"), 3200);
  }

  document.addEventListener("click", async (e) => {
    const at = (s) => e.target.closest(s);
    let x;
    $$(".dd[open]").forEach((d) => { if (!d.contains(e.target)) d.open = false; });
    if ((x = at("[data-cmd]"))) return runCommand(x.dataset.cmd);
    if ((x = at("[data-make]"))) { draftAsk = x.dataset.make; setTab("home"); $("#askText").focus(); return; }
    if ((x = at("[data-sug]"))) { $("#askText").value = draftAsk = x.dataset.sug; $("#askText").focus(); return; }
    if ((x = at("[data-go]"))) { if (x.dataset.f) filter = x.dataset.f; return setTab(x.dataset.go); }
    if ((x = at("[data-f2]"))) { filter = x.dataset.f2; return setTab("campaigns"); }
    if ((x = at("[data-hf]"))) { histFilter = x.dataset.hf; return setTab("history"); }
    if ((x = at("[data-edit]") || at("#editBtn"))) return openForm(current.brand);
    if (at("#guideT")) { mem.set("guide", mem.get("guide") === "off" ? "on" : "off"); return setTab("home"); }
    if ((x = at("[data-log]"))) { const f = $(`form[data-form="${x.dataset.log}"]`); f.classList.toggle("on"); if (f.classList.contains("on")) $("input", f).focus(); const d = x.closest(".dd"); if (d) d.open = false; return; }
    if ((x = at("[data-st]"))) {
      x.disabled = true;
      try {
        await api(`/api/brands/${current.brand.id}/posts/${x.dataset.id}/status`, { method: "POST", body: JSON.stringify({ status: x.dataset.st }) });
        say({ ready: "Moved to Ready to post", posted: "Marked as posted. Add its results in a day or two", rejected: "Rejected. You can bring it back any time" }[x.dataset.st]);
        await loadBrands(current.brand.id);
      } catch (err) {
        x.disabled = false;
        say(err.message || "Couldn't update status. Please try again.");
      }
    }
  });
  document.addEventListener("input", (e) => { if (e.target.id === "askText") draftAsk = e.target.value; });
  document.addEventListener("submit", async (e) => {
    if (e.target.id === "askForm") { e.preventDefault(); const t = $("#askText").value.trim(); draftAsk = ""; return runCommand(("POST " + t).trim()); }
    const f = e.target.closest("form[data-form]");
    if (!f) return;
    e.preventDefault();
    const btn = f.querySelector("button[type=submit]"), was = btn ? btn.textContent : "";
    if (btn) { btn.disabled = true; btn.textContent = "Saving…"; }
    const body = Object.fromEntries($$("input", f).map((i) => [i.name, +i.value || 0]));
    try {
      await api(`/api/brands/${current.brand.id}/posts/${f.dataset.form}/metrics`, { method: "POST", body: JSON.stringify(body) });
      say("Results saved. The next campaign will use them");
      await loadBrands(current.brand.id);
    } catch (err) {
      if (btn) { btn.disabled = false; btn.textContent = was; }
      say(err.message || "Couldn't save results. Please try again.");
    }
  });
  document.addEventListener("change", async (e) => {
    if (e.target.id === "autoToggle" || e.target.id === "cadence") {
      const el = e.target, isToggle = el.id === "autoToggle";
      el.disabled = true;
      try {
        await api(`/api/brands/${current.brand.id}`, { method: "PATCH", body: JSON.stringify(isToggle ? { autopilot: el.checked } : { cadence: +el.value }) });
        await loadBrands(current.brand.id);
      } catch (err) {
        if (isToggle) el.checked = !el.checked;
        el.disabled = false;
        say(err.message || "Couldn't update setting. Please try again.");
      }
    }
  });

  /* ------------------------------------------------------------------ remove */
  const ask = $("#ask");
  let lastFocus = null;
  $("#removeBtn").addEventListener("click", () => {
    if (busy) return say("Let this finish first.");
    lastFocus = document.activeElement;
    $("#askT").textContent = `Remove ${current.brand.brand}?`;
    $("#askP").textContent = "It leaves Brand HQ with its results and settings. Its campaigns stay in the studio, and the brand comes back if you brief it again.";
    $("#askYes").textContent = "Remove brand";
    $("#askYes").disabled = false;
    ask.classList.add("on"); $("#askNo").focus();
  });
  $("#askNo").addEventListener("click", close);
  $("#askYes").addEventListener("click", async () => {
    const n = current.brand.brand;
    $("#askYes").disabled = true; $("#askYes").textContent = "Removing…";
    try {
      await api(`/api/brands/${current.brand.id}`, { method: "DELETE" });
      close(); current = null; tab = "home";
      await loadBrands(); say(`${n} removed`);
    } catch (err) {
      $("#askYes").disabled = false; $("#askYes").textContent = "Remove brand";
      say(err.message || "Couldn't remove brand. Please try again.");
    }
  });

  /* ------------------------------------------------------------------ add / edit */
  const ids = { logo_id: "", product_id: "" };
  let editing = null;
  const on = (g, vals) => $$(`${g} button`).forEach((b) => b.classList.toggle("on", vals.includes(b.dataset.v)));
  function openForm(b) {
    lastFocus = document.activeElement;
    editing = b || null;
    $("#brandForm").reset(); $("#formErr").hidden = true;
    const v = b || { tone: ["relatable"], content_types: ["product", "meme", "tips"], styles: ["bold", "editorial"], language: "English", objective: "awareness" };
    for (const [id, k] of [["fBrand", "brand"], ["fProduct", "product"], ["fTruth", "truth"], ["fAudience", "audience"], ["fRegion", "region"], ["fPrice", "price"], ["fOffer", "offer"], ["fProof", "proof"], ["fWebsite", "website"]]) $("#" + id).value = v[k] || "";
    $("#fLanguage").value = v.language || "English"; $("#fObjective").value = v.objective || "awareness";
    on("#fTone", v.tone && v.tone.length ? v.tone : ["relatable"]); on("#fTypes", v.content_types || []); on("#fStyles", v.styles || []);
    ids.logo_id = v.logo_id || ""; ids.product_id = v.product_id || "";
    $$("#brandForm .drop").forEach((d) => { d.querySelector("img")?.remove(); const id = ids[`${d.querySelector("input").dataset.kind}_id`]; d.classList.toggle("has", !!id); if (id) { const im = new Image(); im.src = `/uploads/${id}.png`; d.appendChild(im); } });
    $("#fBrand").disabled = !!b;
    $("#moreBox").open = !!b;
    $("#modalT").textContent = b ? `Edit ${b.brand}` : "Add a brand";
    $("#modalSub").textContent = b ? "Every new campaign uses these answers." : "Four answers are enough. Brands you brief in Create come here by themselves.";
    $("#brandGo").textContent = b ? "Save changes" : "Add and study this brand"; $("#brandGo").disabled = false;
    $("#modal").classList.add("on"); $("#modal .modal-card").scrollTop = 0; $(b ? "#fProduct" : "#fBrand").focus();
  }
  const close = () => {
    const hadOpen = $("#modal").classList.contains("on") || ask.classList.contains("on");
    $("#modal").classList.remove("on");
    ask.classList.remove("on");
    if (hadOpen && lastFocus && lastFocus.focus) { lastFocus.focus(); lastFocus = null; }
  };
  $("#newBrandBtn").addEventListener("click", () => (busy ? say("Let this finish first.") : openForm()));
  $("#emptyNew").addEventListener("click", () => openForm());
  $("#modalClose").addEventListener("click", close);
  [$("#modal"), ask].forEach((m) => m.addEventListener("mousedown", (e) => { if (e.target === m) close(); }));
  addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  ["#fTone", "#fTypes", "#fStyles"].forEach((g) => $$(`${g} button`).forEach((b) => b.addEventListener("click", () => {
    b.classList.toggle("on");
    const sel = $$(`${g} .on`), max = g === "#fTypes" ? 4 : g === "#fStyles" ? 3 : 9;
    if (!sel.length) b.classList.add("on");
    if (sel.length > max) sel.find((x) => x !== b).classList.remove("on");
  })));
  $$("#brandForm .drop").forEach((drop) => {
    const input = drop.querySelector("input"), k = input.dataset.kind;
    input.addEventListener("change", async () => {
      const file = input.files[0]; if (!file) return;
      const fd = new FormData(); fd.append("file", file);
      const r = await fetch(`/api/upload/${k}`, { method: "POST", body: fd });
      if (!r.ok) return say("That image could not be uploaded.");
      ids[`${k}_id`] = (await r.json()).id;
      drop.classList.add("has"); drop.querySelector("img")?.remove();
      const im = new Image(); im.src = URL.createObjectURL(file); drop.appendChild(im);
    });
  });
  $("#brandForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("#brandGo").disabled = true; $("#formErr").hidden = true;
    const t = (id) => $("#" + id).value.trim(), keep = {};
    if (editing) ["photo_mode", "color", "humour", "premium", "always", "never", "inspiration"].forEach((k) => { if (editing[k] != null) keep[k] = editing[k]; });
    const body = { ...keep, brand: editing ? editing.brand : t("fBrand"), product: t("fProduct"), truth: t("fTruth"), audience: t("fAudience") || "young Indians", region: t("fRegion") || "Pan-India, urban",
      objective: $("#fObjective").value, language: $("#fLanguage").value, tone: $$("#fTone .on").map((b) => b.dataset.v), website: t("fWebsite"), ...ids,
      product_ids: editing && editing.product_id === ids.product_id && (editing.product_ids || []).length ? editing.product_ids : ids.product_id ? [ids.product_id] : [],
      proof: t("fProof"), price: t("fPrice"), offer: t("fOffer"), content_types: $$("#fTypes .on").map((b) => b.dataset.v), styles: $$("#fStyles .on").map((b) => b.dataset.v) };
    try {
      if (editing) {
        await api(`/api/brands/${editing.id}`, { method: "PATCH", body: JSON.stringify({ details: body }) });
        close(); say("Saved"); return loadBrands(editing.id);
      }
      const { brand, job_id } = await api("/api/brands", { method: "POST", body: JSON.stringify(body) });
      close();
      await loadBrands(brand.id);
      busy = true; startRun("REFRESH"); listen(job_id);
    } catch (err) { $("#formErr").textContent = err.message || "Couldn't save. Please check the answers and try again."; $("#formErr").hidden = false; $("#brandGo").disabled = false; }
  });

  loadBrands().catch(() => { $("#emptyHq").hidden = false; });
})();
