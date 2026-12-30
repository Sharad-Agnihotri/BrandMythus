/* Phone mockup: shows frames as they arrive, then plays the finished animatic. Generic Reel-style UI. */
(function () {
  const ICON = {
    heart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>',
    chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 5h16v11H8l-4 4z"/></svg>',
    send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 3 3 10l7 3 3 7z"/></svg>',
  };

  function phone(host, { brand = "brand", caption = "" } = {}) {
    const handle = "@" + (brand || "brand").toLowerCase().replace(/\W+/g, "");
    host.innerHTML = `
      <div class="phone"><div class="screen">
        <div class="rendering"><b>Rolling…</b><span class="mono">frames are coming in</span></div>
        <div class="shot"></div><div class="shot"></div>
        <div class="ui">
          <div class="side"><div>${ICON.heart}<br>12.4k</div><div>${ICON.chat}<br>812</div><div>${ICON.send}<br>3.1k</div></div>
          <div class="who"><b><i></i>${NK.esc(handle)} · <span style="opacity:.7;font-weight:400">Sponsored</span></b><span class="cap">${NK.esc(caption)}</span></div>
        </div>
      </div></div>`;
    const screen = host.querySelector(".screen");
    const shots = host.querySelectorAll(".shot");
    const rendering = host.querySelector(".rendering");
    let flip = 0, video = null, frames = [], timer = null;

    function showFrame(url) {
      frames.push(url);
      if (video) return;
      rendering.style.display = "none";
      const next = shots[flip % 2];
      next.style.backgroundImage = `url("${url}")`;
      next.classList.add("on");
      shots[(flip + 1) % 2].classList.remove("on");
      flip++;
      if (!timer && !NK.reduce) {
        // slow slideshow of the frames so far while the film renders
        timer = setInterval(() => {
          if (video || frames.length < 2) return;
          const s = shots[flip % 2];
          s.style.backgroundImage = `url("${frames[flip % frames.length]}")`;
          s.classList.add("on");
          shots[(flip + 1) % 2].classList.remove("on");
          flip++;
        }, 1400);
      }
    }

    function setVideo(url, poster) {
      clearInterval(timer);
      rendering.style.display = "none";
      video = document.createElement("video");
      Object.assign(video, { src: url, poster: poster || "", muted: true, loop: true, playsInline: true, autoplay: true, preload: "auto" });
      video.setAttribute("playsinline", "");
      screen.insertBefore(video, screen.querySelector(".ui"));
      shots.forEach((s) => s.classList.remove("on"));
      const btn = document.createElement("button");
      btn.className = "sound";
      btn.textContent = "🔇 tap for sound";
      btn.dataset.cursor = "Sound";
      btn.onclick = () => { video.muted = !video.muted; btn.textContent = video.muted ? "🔇 tap for sound" : "🔊 sound on"; if (video.paused) video.play(); };
      screen.appendChild(btn);
      video.play().catch(() => {});
      return video;
    }

    function status(text) { rendering.querySelector("span").textContent = text; }
    return { showFrame, setVideo, status, get video() { return video; } };
  }

  window.NK = Object.assign(window.NK || {}, { phone });
})();
