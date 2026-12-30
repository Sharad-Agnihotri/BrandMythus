/* Shared helpers for the work pages (calendar, team, login, client review, portal): API calls, escaping, dialogs and
   the signed-in user in the nav. No animation libraries here - these pages are tools, they should open instantly. */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  async function api(path, opts = {}) {
    const isForm = opts.body instanceof FormData;
    const r = await fetch(path, { ...opts, headers: opts.body && !isForm ? { "Content-Type": "application/json" } : {},
      body: opts.body && !isForm && typeof opts.body !== "string" ? JSON.stringify(opts.body) : opts.body });
    if (r.status === 401 && !path.startsWith("/api/auth") && !path.startsWith("/api/approvals/")) { location.href = `/login.html?next=${encodeURIComponent(location.pathname + location.search)}`; throw new Error("Please log in"); }
    if (!r.ok) { let m = "Something went wrong"; try { m = (await r.json()).detail || m; } catch (e) {} throw new Error(typeof m === "string" ? m : "Please check the form"); }
    return r.json();
  }

  function toast(msg, ms = 2800) {
    let t = $("#toast");
    if (!t) { t = document.createElement("div"); t.id = "toast"; t.className = "ap-toast"; t.setAttribute("role", "status"); document.body.appendChild(t); }
    t.textContent = msg; t.classList.add("show"); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), ms);
  }

  // one dialog per page; content is replaced each time
  function dialog(html) {
    let d = $("#dlg");
    if (!d) {
      d = document.createElement("div"); d.id = "dlg"; d.className = "dlg"; d.hidden = true;
      d.innerHTML = `<div class="ap-card" role="dialog" aria-modal="true"></div>`;
      d.addEventListener("click", (e) => { if (e.target === d || e.target.closest("[data-close]")) close(); });
      document.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
      document.body.appendChild(d);
    }
    d.firstElementChild.innerHTML = html; d.hidden = false;
    return d.firstElementChild;
  }
  function close() { const d = $("#dlg"); if (d) d.hidden = true; }

  const when = (ts, opts) => new Date(ts * 1000).toLocaleString([], opts || { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const n = (v) => (v >= 1e5 ? (v / 1e5).toFixed(1).replace(/\.0$/, "") + "L" : v >= 1000 ? (v / 1000).toFixed(1).replace(/\.0$/, "") + "K" : String(v || 0));

  // signed-in user: a small "name · Log out" in the nav when accounts are on
  async function me() {
    let r = { setup_needed: true, user: null };
    try { r = await api("/api/auth/me"); } catch (e) {}
    const slot = $("#who");
    if (slot && r.user) {
      slot.innerHTML = `<span>${esc(r.user.name)}</span><button type="button" id="logout">Log out</button>`;
      $("#logout").onclick = async () => { await api("/api/auth/logout", { method: "POST" }); location.href = "/login.html"; };
    }
    return r;
  }

  window.NA = { $, $$, esc, api, toast, dialog, close, when, n, me };
})();
