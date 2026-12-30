/* Trend radar cards, shared by the studio check screen and the Trending page.
   NKT.cards(box, result, {pickable, onPick, chosen}) draws what a brand can ride right now. */
(function () {
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  function card(t, i, o) {
    return `<div class="tcard ${o.chosen && o.chosen.term === t.term ? "on" : ""}" data-i="${i}">
      <div class="thead"><span class="term">${esc(t.term)}</span>${t.searches ? `<span class="vol">${esc(t.searches)}</span>` : ""}<span class="fit">${t.fit}% fit</span></div>
      ${t.what_it_is ? `<div class="what">${esc(t.what_it_is)}</div>` : ""}
      <div class="angle"><b>How to ride it:</b> ${esc(t.angle)}${t.format ? ` <span class="vol">· ${esc(t.format)}</span>` : ""}</div>
      ${t.sample ? `<div class="sample">“${esc(t.sample)}”</div>` : ""}
      ${t.risk ? `<div class="risk">Heads-up: ${esc(t.risk)}</div>` : ""}
      ${o.pickable ? `<button type="button" class="pick" aria-pressed="${!!(o.chosen && o.chosen.term === t.term)}">${o.chosen && o.chosen.term === t.term ? "✓ Riding this trend" : "Ride this trend"}</button>` : ""}
    </div>`;
  }
  function cards(box, res, o = {}) {
    const picks = (res && res.picks) || [];
    if (!picks.length && res && res.judged === false) {
      box.innerHTML = `<p class="tnote">Our planner is away right now, so we couldn't check which trends fit. Nothing is wrong with your brand - please try again a little later.</p>`;
      return;
    }
    if (!picks.length) {
      box.innerHTML = `<p class="tnote">Nothing trending right now fits naturally - and forcing a trend looks worse than skipping it. The campaign will stand on its own.</p>`;
      return;
    }
    const read = res.read ? ` · read ${res.read} stor${res.read > 1 ? "ies" : "y"} in full` : "";
    box.innerHTML = `<div class="tcards">${picks.map((t, i) => card(t, i, o)).join("")}</div>
      <p class="tskip">Checked ${res.board_size} live trends${read}. ${(res.skipped || []).length ? `Skipped ${res.skipped.length} that would feel forced.` : ""}</p>`;
    if (!o.pickable) return;
    box.onclick = (e) => {
      const c = e.target.closest(".tcard"); if (!c) return;
      const t = picks[+c.dataset.i];
      o.chosen = o.chosen && o.chosen.term === t.term ? null : t;
      cards(box, res, o);
      o.onPick && o.onPick(o.chosen);
    };
  }
  window.NKT = { cards, esc };
})();
