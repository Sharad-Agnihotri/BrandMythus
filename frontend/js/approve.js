/* Client review page: opened from a private link, no account needed. Shows the saved carousel (or single posts) drawn
   by the same renderer as the Edit Room, plus the reel, and records Approve / Ask for changes. */
(() => {
  const { $, esc, api, when } = NA;
  const T = new URLSearchParams(location.search).get("t") || "";
  const ST = { waiting: ["Waiting for you", "wait"], approved: ["Approved", "ok"], changes_requested: ["Changes asked", "bad"], revising: ["Being revised", "wait"] };
  let A = null;

  function status(a) { const [t, c] = ST[a.status] || [a.status, "off"]; $("#status").className = `pill ${c}`; $("#status").textContent = t; }
  function history(a) {
    $("#history").hidden = !a.comments.length;
    $("#comments").innerHTML = a.comments.map((x) => `<p><b>${esc(x.by)} · ${x.action === "approve" ? "approved" : "asked for changes"} · ${when(x.at, { day: "numeric", month: "short" })}</b>${esc(x.text || "")}</p>`).join("");
    if (a.status === "approved") $("#verdict").innerHTML = `<div class="done"><h2>Approved <em>✓</em></h2><p class="note">Thank you. The team has your go-ahead.</p></div>`;
  }

  async function slides(doc, set) {
    const items = doc[set] || doc.carousel || [];
    const draw = set === "carousel" && NKR.carousel ? NKR.carousel : NKR.slide;
    await Promise.all(Object.keys(NKR.FONTS).map(NKR.loadFonts).concat(NKR.loadWorld(doc)));
    await Promise.all((doc.library || []).filter((a) => !a.video).map((a) => NKR.image(a.url)).concat([NKR.image(doc.brand.logo)]));
    const [W, H] = NKR.ASPECTS[doc.look.aspect] || NKR.ASPECTS["4:5"];
    $("#slides").innerHTML = "";
    items.forEach((s, i) => {
      const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
      cv.setAttribute("aria-label", `${set === "posts" ? "Post" : "Slide"} ${i + 1}`);
      draw(cv.getContext("2d"), W, H, doc, s, i, items.length);
      $("#slides").appendChild(cv);
    });
    $("#setName").textContent = set === "posts" ? `${items.length} posts · swipe` : `Carousel · ${items.length} slides · swipe`;
  }

  async function load() {
    let r;
    try { r = await api(`/api/approvals/${encodeURIComponent(T)}`); }
    catch (e) { $("#head").innerHTML = `<h1>This link <em>doesn't work.</em></h1><p>It may be old or copied without its last letters. Ask the person who sent it for a fresh one.</p><div class="stop-acts"><button type="button" class="btn main" id="tryA">Try again</button><a class="btn" href="login.html?next=/portal.html">Log in to see your campaigns</a></div>`; $("#tryA").onclick = () => location.reload(); $("#status").hidden = true; return; }
    A = r.approval;
    document.title = `${r.brand} · Review · BrandMythus`;
    $("#head").innerHTML = `<h1>${esc(r.brand)}: <em>${esc(r.idea.name || A.title)}</em></h1>
      <p>${r.idea.line ? `“${esc(r.idea.line)}”. ` : ""}${esc(r.idea.summary || r.insight || "")}</p>`;
    status(A); history(A);
    $("#body").hidden = false;
    if (r.reel) { $("#reel").src = r.reel; if (r.poster) $("#reel").poster = r.poster; $("#reelBox").hidden = false; }
    if (r.doc) slides(r.doc, A.set || "carousel");
    else $("#setName").textContent = "The posts are still being prepared.";
  }

  async function decide(action) {
    const text = $("#note").value.trim();
    $("#err").textContent = "";
    $("#err").style.color = "";
    if (action === "changes" && !text) { $("#err").textContent = "Tell us what to change."; $("#note").focus(); return; }
    $("#ok").disabled = $("#changes").disabled = true;
    try {
      A = await api(`/api/approvals/${encodeURIComponent(T)}`, { method: "POST", body: { action, comment: text, name: $("#who").value.trim() } });
      status(A); history(A); $("#note").value = "";
      if (action === "changes") {
        $("#err").style.color = "#CFE0A8";
        $("#err").textContent = "Sent — the team will revise and send it back.";
        NA.toast("Change request sent");
      }
    } catch (e) { $("#err").textContent = e.message; }
    if ($("#ok")) $("#ok").disabled = $("#changes").disabled = false;
  }
  $("#ok").onclick = () => decide("approve");
  $("#changes").onclick = () => decide("changes");
  try { $("#who").value = localStorage.getItem("nk_reviewer") || ""; $("#who").onchange = (e) => localStorage.setItem("nk_reviewer", e.target.value); } catch (e) {}
  load();
})();
