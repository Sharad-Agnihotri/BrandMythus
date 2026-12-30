/* Team page: client approvals, people who can log in (owner only), and saved brand kits. */
(() => {
  const { $, esc, api, toast, when } = NA;
  const ST = { waiting: ["Waiting for client", "wait"], approved: ["Approved", "ok"], changes_requested: ["Changes asked", "bad"], revising: ["Revising", "wait"] };
  const ROLE = { owner: "Owner", editor: "Editor", client: "Client" };
  let ME = null;

  async function approvals() {
    let list;
    try { list = await api("/api/approvals"); } catch (e) { $("#aps").innerHTML = `<p class="empty">${esc(e.message)}</p>`; return; }
    $("#aps").innerHTML = list.map((a) => {
      const [t, c] = ST[a.status] || [a.status, "off"];
      const link = `${location.origin}/approve.html?t=${encodeURIComponent(a.token)}`;
      return `<div class="aprow" data-t="${esc(a.token)}"><div><b>${esc(a.brand)} · ${esc(a.title)}</b>
          <span>${a.set === "posts" ? "Single posts" : "Carousel"} + reel · sent ${when(a.created, { day: "numeric", month: "short" })}${a.by ? ` by ${esc(a.by)}` : ""}</span>
          ${a.comments.length ? `<div class="comments">${a.comments.slice(-3).map((x) => `<p><b>${esc(x.by)} · ${x.action === "approve" ? "approved" : "asked for changes"}</b>${esc(x.text || "")}</p>`).join("")}</div>` : ""}</div>
        <div class="acts"><span class="pill ${c}">${t}</span>
          <button class="btn sm" data-copy="${esc(link)}">Copy link</button>
          <a class="btn sm ghost" href="edit.html?run=${encodeURIComponent(a.run_id)}">Edit Room</a>
          ${a.status === "changes_requested" ? `<button class="btn sm main" data-apply>Send changes to the creative director</button>` : ""}</div></div>`;
    }).join("") || `<p class="empty">No approval links yet.</p>`;
  }

  async function people() {
    if (!ME.user) { $("#setup").hidden = false; return; }
    if (ME.user.role !== "owner") { $("#teamSub").textContent = "Only the owner can add or remove people."; $("#people").innerHTML = ""; return; }
    const list = await api("/api/team/users");
    $("#people").innerHTML = list.map((u) => `<div class="person"><span class="av">${esc((u.name || u.email)[0])}</span>
      <div><b>${esc(u.name)}${u.id === ME.user.id ? " (you)" : ""}</b>${u.reset_asked ? '<span class="asked">Asked for a new password</span>' : ""}<span>${esc(u.email)} · ${ROLE[u.role]}${u.brands && u.brands.length ? ` · ${esc(u.brands.join(", "))}` : ""}</span></div>
      ${u.id === ME.user.id ? "" : `<button class="btn sm ${u.reset_asked ? "main" : "ghost"}" data-reset="${u.id}">New password link</button><button class="btn sm ghost danger" data-del="${u.id}">Remove</button>`}</div>`).join("");
    $("#addUser").hidden = false;
  }

  async function kits() {
    let list = [];
    try { list = await api("/api/brands"); } catch (e) {}
    $("#kits").innerHTML = list.slice(0, 8).map((k) => `<div class="kitrow"><span class="sw" style="${k.logo ? `background-image:url('${esc(k.logo)}');background-color:#fff;background-size:contain;background-repeat:no-repeat` : "background:#5B4636"}">${k.logo ? "" : esc(k.brand.trim()[0].toUpperCase())}</span>
      <div><b>${esc(k.brand)}</b><span>${esc(k.product || "")}</span></div>
      <a class="btn sm" href="hq.html?brand=${encodeURIComponent(k.brand)}">Open</a></div>`).join("") || `<p class="empty">No brands yet. <a href="studio.html">Brief the first one</a>.</p>`;
    if (list.length > 8) $("#kits").insertAdjacentHTML("beforeend", `<a class="btn sm ghost" href="hq.html">See all ${list.length}</a>`);
  }

  document.addEventListener("click", async (e) => {
    const cp = e.target.closest("[data-copy]");
    if (cp) {
      navigator.clipboard?.writeText(cp.dataset.copy).then(() => toast("Link copied"), () => toast("Couldn't copy — select and copy manually"))
        || toast("Couldn't copy — select and copy manually");
      return;
    }
    const ap = e.target.closest("[data-apply]");
    if (ap) {
      ap.disabled = true; ap.textContent = "Sending…";
      try { await api(`/api/approvals/${encodeURIComponent(ap.closest(".aprow").dataset.t)}/apply`, { method: "POST" }); toast("The creative director is on it - the revised campaign is ready in a few minutes", 4500); approvals(); }
      catch (err) { toast(err.message); ap.disabled = false; ap.textContent = "Send changes to the creative director"; }
      return;
    }
    const del = e.target.closest("[data-del]");
    if (del) {
      if (!(await BM.ask("Remove this person?", "They are logged out at once and can't log in again.", "Remove", { no: "Keep them" }))) return;
      del.disabled = true;
      try { await api(`/api/team/users/${del.dataset.del}`, { method: "DELETE" }); toast("Removed"); people(); }
      catch (err) { del.disabled = false; toast(err.message || "Couldn't remove person."); }
      return;
    }
    const rs = e.target.closest("[data-reset]");
    if (rs) {
      try {
        const { token } = await api(`/api/team/users/${rs.dataset.reset}/reset`, { method: "POST" });
        const link = `${location.origin}/login.html?reset=${encodeURIComponent(token)}`;
        NA.dialog(`<h2>New password <em>link</em></h2><p class="sub">Send this to them. It works once, for 24 hours, and ends their old logins when used.</p><input class="in" id="rsL" readonly value="${esc(link)}" aria-label="Reset link"><div class="acts"><button class="btn ghost" data-close>Done</button><button class="btn main" data-copy="${esc(link)}">Copy link</button></div>`);
        $("#rsL").select();
      } catch (err) { toast(err.message); }
    }
  });

  $("#uRole").onchange = (e) => { $("#uBrands").hidden = e.target.value !== "client"; };
  $("#addUser").onsubmit = async (e) => {
    e.preventDefault();
    const role = $("#uRole").value, brands = $("#uBrands").value.split(",").map((x) => x.trim()).filter(Boolean);
    if (role === "client" && !brands.length) { toast("Add the client's brand names so they only see their own work"); return; }
    const btn = $("#addUser button"), was = btn ? btn.textContent : "";
    if (btn) { btn.disabled = true; btn.textContent = "Adding…"; }
    try {
      await api("/api/team/users", { method: "POST", body: { name: $("#uName").value, email: $("#uEmail").value, password: $("#uPw").value, role, brands } });
      e.target.reset(); $("#uBrands").hidden = true; toast("Added - share the email and starting password with them"); people();
    } catch (err) { toast(err.message, 4000); }
    finally { if (btn) { btn.disabled = false; btn.textContent = was; } }
  };

  (async () => { ME = await NA.me(); approvals(); people(); kits(); })();
})();
