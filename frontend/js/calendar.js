/* Content calendar: the month at a glance, what's coming up, what went out and the numbers it earned. */
(() => {
  const { $, $$, esc, api, toast, dialog, close, when, n } = NA;
  const S = { items: [], conns: null, month: new Date(new Date().getFullYear(), new Date().getMonth(), 1) };
  const STATUS = { scheduled: ["Scheduled", "wait"], publishing: ["Posting…", "wait"], posted: ["Posted", "ok"], failed: ["Didn't post", "bad"],
    needs_connection: ["Not connected", "bad"], cancelled: ["Cancelled", "off"] };
  const pill = (st) => { const [t, c] = STATUS[st] || [st, "off"]; return `<span class="pill ${c}">${t}</span>`; };
  const isImg = (u) => /\.(png|jpe?g)$/i.test(u || "");
  const thumb = (it, cls) => { const img = (it.media || []).find(isImg); return img ? `<img class="${cls}" src="${esc(img)}" alt="" loading="lazy">` : `<div class="${cls}${cls === "vid" ? "" : " vid"}">Reel</div>`; };
  const KIND = { image: "Post", carousel: "Carousel", reel: "Reel" };

  async function load() {
    try {
      const r = await api("/api/schedule");
      S.all = r.items; S.conns = r.connections; mine();
      $("#log").textContent = r.log && r.log.length ? `Last check: ${r.log[0]}` : "";
    } catch (e) { $("#upcoming").innerHTML = `<p class="empty">${esc(e.message)}</p>`; return; }
    conns(); month(); lists();
  }

  // the brand being worked on, or everything
  function mine() {
    const b = BM.brand();
    S.items = b ? S.all.filter((it) => (it.brand || "").toLowerCase() === b.brand.toLowerCase()) : S.all;
    $("#calFor").textContent = b ? `Everything scheduled and posted for ${b.brand.replace(/\.$/, "")}.` : "Everything you scheduled, what went out, and the numbers it earned.";
  }
  BM.onBrand(() => { if (S.all) { mine(); month(); lists(); } });

  function conns() {
    const c = S.conns, card = (name, x, what) => `<div class="conn"><b>${name} <span class="pill ${x.ready ? "ok" : "off"}">${x.ready ? "Connected" : "Not connected"}</span></b>
      <p>${x.ready ? what : "Post by hand for now. The owner can connect it with the setup guide in the project's docs folder."}</p></div>`;
    $("#conns").innerHTML = card("Instagram", c.instagram, "Posts, carousels and reels go out on time; results come back hourly.")
      + card("Facebook", c.facebook, "Posts go to your Page.") + card("Ad account", c.meta_ads, "Promote any post as a paused ad you review before it runs.");
  }

  function month() {
    const m = S.month, y = m.getFullYear(), mo = m.getMonth();
    $("#month").textContent = m.toLocaleString([], { month: "long", year: "numeric" });
    const start = new Date(y, mo, 1 - ((new Date(y, mo, 1).getDay() + 6) % 7));  // weeks start on Monday
    const today = new Date().toDateString();
    let html = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => `<div class="dow">${d}</div>`).join("");
    for (let i = 0; i < 42; i++) {
      const d = new Date(start); d.setDate(start.getDate() + i);
      if (i >= 35 && d.getMonth() !== mo) break;
      const evs = S.items.filter((it) => new Date(it.when * 1000).toDateString() === d.toDateString());
      html += `<div class="day ${d.getMonth() !== mo ? "out" : ""} ${d.toDateString() === today ? "today" : ""}"><span class="d">${d.getDate()}</span>
        ${evs.map((it) => `<button class="ev ${it.status}" data-open="${it.id}">${thumb(it, "")}<span>${new Date(it.when * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · ${esc(it.brand || KIND[it.kind])}</span><i></i></button>`).join("")}</div>`;
    }
    $("#cal").innerHTML = html;
  }

  function row(it) {
    const m = it.metrics || {};
    const nums = m.views || m.likes ? `<div class="nums">${[["views", "views"], ["likes", "likes"], ["comments", "comments"], ["shares", "shares"], ["saves", "saves"]]
      .filter(([k]) => m[k] !== undefined).map(([k, l]) => `<div><b>${n(m[k])}</b><span>${l}</span></div>`).join("")}</div>` : "";
    const links = (it.results || []).filter((r) => r.permalink).map((r) => `<a href="${esc(r.permalink)}" target="_blank" rel="noopener">Open on ${esc(r.platform)}</a>`).join(" · ");
    const live = it.status === "posted", open = ["scheduled", "failed", "needs_connection"].includes(it.status);
    return `<div class="item" data-id="${it.id}">${thumb(it, "thumb")}
      <div><h3>${esc(it.title || KIND[it.kind])} ${pill(it.status)}</h3>
        <div class="meta">${KIND[it.kind]} · ${it.platforms.map((p) => p[0].toUpperCase() + p.slice(1)).join(" + ")} · ${when(it.published_at || it.when)}${it.score ? ` · predicted ${it.score}/100` : ""}${links ? ` · ${links}` : ""}</div>
        ${it.caption ? `<div class="cap">${esc(it.caption)}</div>` : ""}
        ${it.note && !live ? `<div class="warn">${esc(it.note)}</div>` : ""}
        ${it.ad ? `<div class="ad">Paused ad ready · ₹${esc(it.ad.daily_budget_inr || "")}/day · <a href="${esc(it.ad.review_url)}" target="_blank" rel="noopener">review and switch on in Ads Manager</a></div>` : ""}
        ${nums}</div>
      <div class="acts">
        ${open ? `<button class="btn sm main" data-act="now">Post now</button><button class="btn sm" data-act="time">Change time</button>` : ""}
        ${live || it.status === "posted" ? `<button class="btn sm" data-act="nums">${m.views ? "Update numbers" : "Add numbers"}</button>` : ""}
        ${it.kind !== "reel" && it.status !== "cancelled" ? `<button class="btn sm" data-act="promote">Promote</button>` : ""}
        ${it.run_id ? `<a class="btn sm ghost" href="edit.html?run=${encodeURIComponent(it.run_id)}">Edit Room</a>` : ""}
        ${open ? `<button class="btn sm ghost danger" data-act="cancel">Cancel</button>` : ""}
      </div></div>`;
  }

  function lists() {
    const now = Date.now() / 1000;
    const up = S.items.filter((it) => it.status !== "posted" && it.status !== "cancelled").sort((a, b) => a.when - b.when);
    const done = S.items.filter((it) => it.status === "posted").sort((a, b) => (b.published_at || b.when) - (a.published_at || a.when));
    $("#upcoming").innerHTML = up.map(row).join("") || `<p class="empty">Nothing scheduled yet. <a href="hq.html">Open a campaign in Brand HQ</a>, then choose <b>Post &amp; share</b>.</p>`;
    $("#posted").innerHTML = done.map(row).join("") || `<p class="empty">Nothing posted yet${up.some((it) => it.when < now) ? " - some posts are waiting for Instagram to be connected" : ""}.</p>`;
  }

  const find = (id) => S.items.find((x) => x.id === id);
  const replace = (it) => { S.all = S.all.map((x) => (x.id === it.id ? it : x)); mine(); month(); lists(); };
  const pad = (v) => String(v).padStart(2, "0");
  const local = (ts) => { const d = new Date(ts * 1000); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };

  document.addEventListener("click", async (e) => {
    const open = e.target.closest("[data-open]");
    if (open) { const el = document.querySelector(`.item[data-id="${open.dataset.open}"]`); if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); el.animate([{ background: "rgba(224,164,88,.12)" }, { background: "transparent" }], 1400); } return; }
    const b = e.target.closest("[data-act]"); if (!b) return;
    const it = find(b.closest(".item").dataset.id); if (!it) return;
    const act = b.dataset.act;
    if (act === "now") {
      b.disabled = true; b.textContent = "Posting…";
      try { const r = await api(`/api/schedule/${it.id}/publish`, { method: "POST" }); replace(r); toast(r.status === "posted" ? "Posted" : r.note || "Couldn't post", 4200); }
      catch (err) { toast(err.message, 4000); b.disabled = false; b.textContent = "Post now"; }
    }
    if (act === "cancel") {
      if (!(await BM.ask("Cancel this post?", "It won't go out. The design stays in the Edit Room.", "Cancel the post", { no: "Keep it" }))) return;
      b.disabled = true;
      try {
        await api(`/api/schedule/${it.id}`, { method: "DELETE" });
        replace({ ...it, status: "cancelled" });
        toast("Cancelled");
      } catch (err) {
        b.disabled = false;
        toast(err.message || "Couldn't cancel that post.");
      }
    }
    if (act === "time") {
      const box = dialog(`<h2>Change <em>time</em></h2><p class="sub">${esc(it.title)}</p><input class="in" type="datetime-local" id="dT" value="${local(it.when)}">
        <div class="acts"><button class="btn ghost" data-close>Cancel</button><button class="btn main" id="dGo">Save</button></div>`);
      $("#dGo", box).onclick = async () => {
        const t = new Date($("#dT", box).value).getTime() / 1000;
        if (!(t > Date.now() / 1000)) { toast("Pick a time in the future"); return; }
        try { replace(await api(`/api/schedule/${it.id}`, { method: "PATCH", body: { when: t, status: "scheduled" } })); close(); toast("Moved"); } catch (err) { toast(err.message); }
      };
    }
    if (act === "nums") {
      const m = it.metrics || {};
      const f = (k, l) => `<label class="lbl">${l}<input class="in" type="number" min="0" inputmode="numeric" id="m_${k}" value="${m[k] || ""}"></label>`;
      const box = dialog(`<h2>Real <em>numbers</em></h2><p class="sub">From Instagram Insights (or wherever it ran). These teach BrandMythus what works for ${esc(it.brand || "this brand")}.</p>
        <div class="form"><div class="row">${f("views", "Views / reach")}${f("likes", "Likes")}</div><div class="row">${f("comments", "Comments")}${f("shares", "Shares")}</div><div class="row">${f("saves", "Saves")}${f("clicks", "Link clicks")}</div></div>
        <div class="acts"><button class="btn ghost" data-close>Cancel</button><button class="btn main" id="dGo">Save numbers</button></div>`);
      $("#dGo", box).onclick = async () => {
        const body = {}; ["views", "likes", "comments", "shares", "saves", "clicks"].forEach((k) => { body[k] = +($(`#m_${k}`, box).value || 0); });
        if (!body.views) { toast("Add the views or reach first"); return; }
        try { replace(await api(`/api/schedule/${it.id}/metrics`, { method: "POST", body })); close(); toast("Saved - Brand HQ learns from it"); } catch (err) { toast(err.message); }
      };
    }
    if (act === "promote") {
      const ready = S.conns.meta_ads.ready;
      const box = dialog(`<h2>Promote as an <em>ad</em></h2>
        <p class="sub">We set up the whole campaign on Meta (Instagram + Facebook) and leave it <b>paused</b>. Nothing is spent until you review it and switch it on in Ads Manager.</p>
        ${ready ? "" : `<p class="warn">Your ad account isn't connected yet. The owner can connect it with the setup guide.</p>`}
        <div class="form">
          <label class="lbl">Goal<select id="pObj"><option value="awareness">Get seen by more people</option><option value="engagement">Likes, comments, shares</option><option value="traffic">Visits to my website</option><option value="sales">Sales</option></select></label>
          <div class="row"><label class="lbl">Daily budget (₹)<input class="in" type="number" min="100" step="50" id="pBud" value="500"></label>
            <label class="lbl">Ages<div style="display:flex;gap:6px"><input class="in" type="number" min="13" max="65" id="pA0" value="18"><input class="in" type="number" min="13" max="65" id="pA1" value="45"></div></label></div>
          <label class="lbl">Website link (for visits and sales)<input class="in" id="pLink" placeholder="https://"></label>
        </div>
        <div class="acts"><button class="btn ghost" data-close>Cancel</button><button class="btn main" id="dGo" ${ready ? "" : "disabled"}>Create paused ad</button></div>`);
      $("#dGo", box).onclick = async () => {
        const g = $("#dGo", box); g.disabled = true; g.textContent = "Setting up…";
        try {
          const r = await api(`/api/schedule/${it.id}/promote`, { method: "POST", body: { objective: $("#pObj", box).value, daily_budget_inr: +$("#pBud", box).value, link: $("#pLink", box).value.trim(), age_min: +$("#pA0", box).value, age_max: +$("#pA1", box).value } });
          replace({ ...it, ad: r }); close(); toast("Paused ad ready - review it in Ads Manager", 4200);
        } catch (err) { toast(err.message, 5000); g.disabled = false; g.textContent = "Create paused ad"; }
      };
    }
  });

  $("#prevM").onclick = () => { S.month.setMonth(S.month.getMonth() - 1); month(); };
  $("#nextM").onclick = () => { S.month.setMonth(S.month.getMonth() + 1); month(); };
  $("#todayM").onclick = () => { S.month = new Date(new Date().getFullYear(), new Date().getMonth(), 1); month(); };
  $("#pull").onclick = async (e) => {
    const b = e.target; b.disabled = true; b.textContent = "Checking…";
    try { const r = await api("/api/schedule/pull-results", { method: "POST" }); toast(r.updated ? `Updated ${r.updated} post${r.updated > 1 ? "s" : ""}` : S.conns.instagram.ready ? "No new numbers yet" : "Connect Instagram to pull numbers automatically"); await load(); }
    catch (err) { toast(err.message); }
    finally { b.disabled = false; b.textContent = "Refresh results"; }
  };

  NA.me();
  load();
  setInterval(() => { if (!document.hidden && (!document.getElementById("dlg") || document.getElementById("dlg").hidden)) load(); }, 60000);  // the publisher runs on the server; this just keeps the page current
})();
