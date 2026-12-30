/* Dedicated Creative Director Pitch page (agency.html) — solid editorial UI, no glassmorphism. */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const DRAFT_KEY = "bm_project_intake";
  const DIR_KEY = "bm_selected_direction";

  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    })[c]);

  let brief = null;
  try {
    brief = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null");
  } catch (_) { }

  if (!brief || !brief.brand || !brief.business || !brief.industry || !brief.primary_market) {
    window.location.replace("index.html");
    return;
  }

  const loadView = $("#pitchLoadingView");
  const resView = $("#pitchResultView");
  const errView = $("#pitchErrorView");
  const regenBtn = $("#btnRegenPitch");

  let currentPitch = null;
  let selectedId = "";
  let stepTimer = null;

  function startLoadingSteps() {
    $("#loadBrand").textContent = `${brief.brand} · Agency Desk`;
    const steps = [...$("#loadSteps").querySelectorAll(".pitch-step")];
    let idx = 0;
    steps.forEach((el, k) => {
      el.classList.toggle("is-active", k === 0);
      el.classList.remove("is-done");
    });
    clearInterval(stepTimer);
    stepTimer = setInterval(() => {
      if (idx < steps.length - 1) {
        steps[idx].classList.remove("is-active");
        steps[idx].classList.add("is-done");
        idx++;
        steps[idx].classList.add("is-active");
      }
    }, 1800);
  }

  function renderPitch(pitch) {
    currentPitch = pitch;
    selectedId = "";
    $("#pitchMeta").textContent = `${brief.industry} · ${brief.primary_market}`;
    $("#pitchBrand").textContent = brief.brand;
    $("#pitchVoice").textContent = pitch.diagnosis?.brand_voice || "Sharp, Human";
    $("#pitchStatus").textContent = "";
    $("#btnLockDir").disabled = true;

    const d = pitch.diagnosis || {};
    $("#pitchDiag").innerHTML = `
      <div class="diag-card"><span>Category Cliché</span><p>${esc(d.category_cliche)}</p></div>
      <div class="diag-card"><span>Cultural Tension</span><p>${esc(d.cultural_tension)}</p></div>
      <div class="diag-card"><span>Human Truth</span><p>${esc(d.human_truth)}</p></div>
    `;

    const territories = Array.isArray(pitch.territories) ? pitch.territories : [];
    $("#pitchGrid").innerHTML = territories
      .map(
        (t, i) => `
      <button type="button" class="terr-card" data-tid="${esc(t.id || i)}" aria-pressed="false">
        <div class="terr-top">
          <span class="terr-kind">${esc(t.kind)}</span>
          <span class="terr-check" aria-hidden="true">✓</span>
        </div>
        <h3 class="terr-title">${esc(t.title)}</h3>
        <p class="terr-idea">${esc(t.big_idea)}</p>
        <div class="terr-meta">
          <div><b>Hook:</b> ${esc(t.hook)}</div>
          <div><b>Execution:</b> ${esc(t.execution)}</div>
          <div><b>Why it travels:</b> ${esc(t.why_it_travels)}</div>
        </div>
      </button>`
      )
      .join("");

    loadView.hidden = true;
    errView.hidden = true;
    resView.hidden = false;
    regenBtn.hidden = false;
  }

  async function runPitch() {
    loadView.hidden = false;
    resView.hidden = true;
    errView.hidden = true;
    regenBtn.hidden = true;
    startLoadingSteps();

    try {
      const res = await fetch("/api/agency/pitch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(brief),
      });
      if (!res.ok) throw new Error(`Server returned ${res.status}`);
      const json = await res.json();
      clearInterval(stepTimer);
      renderPitch(json.pitch);
    } catch (err) {
      clearInterval(stepTimer);
      loadView.hidden = true;
      resView.hidden = true;
      errView.hidden = false;
      $("#pitchErrMsg").textContent = err?.message || "Could not reach the agency engine.";
    }
  }

  $("#pitchGrid").addEventListener("click", (e) => {
    const card = e.target.closest(".terr-card");
    if (!card) return;
    selectedId = card.dataset.tid || "";
    [...$("#pitchGrid").querySelectorAll(".terr-card")].forEach((c) => {
      const on = c === card;
      c.classList.toggle("is-selected", on);
      c.setAttribute("aria-pressed", String(on));
    });
    $("#btnLockDir").disabled = false;
    $("#pitchStatus").textContent = "";
  });

  regenBtn.addEventListener("click", runPitch);
  $("#btnRetryPitch").addEventListener("click", runPitch);

  $("#btnCopyPitch").addEventListener("click", async () => {
    if (!currentPitch) return;
    const d = currentPitch.diagnosis || {};
    const lines = [
      `${brief.brand} (${brief.industry} · ${brief.primary_market})`,
      `Voice: ${d.brand_voice || ""}`,
      `Cliché: ${d.category_cliche || ""}`,
      `Tension: ${d.cultural_tension || ""}`,
      `Truth: ${d.human_truth || ""}`,
      "",
      ...(currentPitch.territories || []).map(
        (t, idx) =>
          `${idx + 1}. [${t.kind}] ${t.title}\nBig Idea: ${t.big_idea}\nHook: ${t.hook}\nExecution: ${t.execution}\nWhy it travels: ${t.why_it_travels}`
      ),
    ].join("\n\n");
    try {
      await navigator.clipboard.writeText(lines);
      $("#pitchStatus").textContent = "Pitch copied to clipboard.";
    } catch (_) {
      $("#pitchStatus").textContent = "Copy unavailable in this browser.";
    }
  });

  $("#btnLockDir").addEventListener("click", () => {
    if (!currentPitch || !selectedId) return;
    const chosen = (currentPitch.territories || []).find((t, i) => String(t.id || i) === selectedId);
    if (!chosen) return;
    const payload = { brief, diagnosis: currentPitch.diagnosis, territory: chosen };
    try {
      localStorage.setItem(DIR_KEY, JSON.stringify(payload));
    } catch (_) { }
    $("#pitchStatus").textContent = `Locked: "${chosen.title}" — ready for Step 2.`;
  });

  runPitch();
})();
