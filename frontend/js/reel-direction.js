(() => {
  const styles = fetch("/reel-styles.json").then(r => r.json()).catch(() => ({}));
  const fields = {
    seconds: ["Target length", {0:"Natural",10:"10 seconds",15:"15 seconds",20:"20 seconds",30:"30 seconds"}],
    camera: ["Camera", {push:"Slow push", glide:"Side glide", hand:"Handheld", snap:"Snap zoom", still:"Locked off"}],
    pace: ["Pace", {story:"Slow",cinematic:"Balanced",punchy:"Fast"}],
    grade: ["Colour grade", {filmic:"Film",clean:"Natural",warm:"Warm",moody:"Moody",mono:"Monochrome",vintage:"Vintage",pastel:"Pastel",teal:"Cool shadows"}],
    music: ["Music", {dramatic:"Dramatic",warm:"Warm",upbeat:"Upbeat",playful:"Playful",none:"No music"}],
    voice: ["Narration", {none:"No voice-over"}],
    type: ["Typography", {brand:"Brand",serif:"Serif",bold:"Bold",quiet:"Minimal",spoken:"Spoken captions",none:"No scene text"}],
    focus: ["Focus", {product:"Product",people:"People"}],
    cut: ["Transitions", {cut:"Hard cuts",fade:"Dissolve",wipe:"Wipe",whip:"Whip",slide:"Push",zoom:"Zoom"}]
  };
  function menu(key, title, options, current) {
    const label = document.createElement("label");
    label.textContent = title;
    const select = document.createElement("select");
    select.dataset.option = key;
    if (key !== "seconds") select.add(new Option("Auto", "auto"));
    for (const [id, name] of Object.entries(options)) select.add(new Option(name,id));
    if (current != null) select.value = current;
    if (!select.value) select.selectedIndex = 0;
    label.append(select);
    return label;
  }
  customElements.define("reel-direction", class extends HTMLElement {
    connectedCallback() {
      if (this.childElementCount) return;
      this.innerHTML = `<div class="rd-title">Direct your reel</div><div class="rd-main"></div>
        <p class="rd-hint" aria-live="polite"></p>
        <label>Describe your reel <small>Optional</small>
        <textarea rows="3" maxlength="500" placeholder="Open on steam rising from the cup. Glide past the beans, then hold on the pack in warm window light. No narration."></textarea></label>
        <details><summary>Camera, sound &amp; styling</summary><div class="rd-options"></div></details>
        <p>Uses stock clips, your assets and local effects. Longer narration can extend the target length.</p>`;
      this.addEventListener("input", () => this.hint());
      this.querySelector("textarea").dataset.option = "note";
      this.value = this.pending;
      styles.then(data => { const current = this.value; this.styles = data; this.value = current; });
    }
    hint() {
      this.querySelector(".rd-hint").textContent = this.styles?.[this.value.style]?.hint ||
        "Choose a film style or let your product and description guide the edit.";
    }
    set value(data) {
      this.pending = data || {};
      if (!this.childElementCount) return;
      const opt = this.pending;
      this.querySelector("textarea").value = opt.note || "";
      const names = Object.fromEntries(Object.entries(this.styles || {}).map(([k,v]) => [k,v.name]));
      const main = this.querySelector(".rd-main");
      main.replaceChildren(menu("style","Film style",names,opt.style));
      const more = this.querySelector(".rd-options");
      more.replaceChildren();
      for (const [key,[title,options]] of Object.entries(fields))
        (key === "seconds" ? main : more).append(menu(key,title,options,opt[key]));
      this.hint();
    }
    get value() {
      const out = {...this.pending};
      this.querySelectorAll("[data-option]").forEach(el => {
        const key = el.dataset.option;
        if (key === "style" && !this.styles && out.style) return;
        out[key] = key === "seconds" ? Number(el.value) : el.value;
      });
      return out;
    }
  });
  window.ReelDirection = {styles, menu, fields};
})();
