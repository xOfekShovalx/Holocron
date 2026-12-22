// Runs as a plain script before the app's modules, so the opening video covers the page from the very first moment.
// Opening video: the binder unlocks and opens on every fresh start, then fades into the app. Tap or Esc skips it.
// It is silent (phones only start silent videos by themselves) and is left out with reduced motion, inside a frame,
// or when it can't start quickly (slow connection, offline, autoplay blocked).
(function intro() {
  if (window.top !== window.self || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const box = document.createElement("div");
  box.className = "intro";
  const v = document.createElement("video");
  v.muted = true; v.defaultMuted = true; v.playsInline = true; v.autoplay = true; v.preload = "auto";
  v.setAttribute("muted", ""); v.setAttribute("playsinline", ""); v.setAttribute("aria-hidden", "true");
  v.src = "media/intro-v4.mp4"; // a new name, so phones don't keep showing the old video from their cache
  const skip = document.createElement("button");
  skip.type = "button"; skip.className = "intro-skip"; skip.textContent = "Skip";
  box.append(v, skip);
  document.body.appendChild(box);
  let done = false;
  const onKey = (e) => { if (e.key === "Escape" || e.key === "Enter" || e.key === " ") end(); };
  const end = () => {
    if (done) return;
    done = true;
    box.classList.add("out");
    document.removeEventListener("keydown", onKey);
    setTimeout(() => { v.pause(); v.removeAttribute("src"); v.load(); box.remove(); }, 700);
  };
  document.addEventListener("keydown", onKey);
  box.addEventListener("click", end);
  v.addEventListener("timeupdate", () => { if (v.duration && v.currentTime >= v.duration - 0.4) end(); });
  v.addEventListener("ended", end);
  v.addEventListener("error", end);
  const p = v.play();
  if (p && p.catch) p.catch(end);
  setTimeout(() => { if (!v.currentTime) end(); }, 2500);
  setTimeout(end, 6000);
})();
