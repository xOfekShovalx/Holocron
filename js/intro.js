// The first moments of every start. The page opens on a cover (index.html, css/opening.css) that looks like the app's icon, so the
// phone's own start screen runs straight into it; this plain script, loaded before the app's modules, then plays the opening video
// on it and fades it into the home screen once that has its pictures and card counts. Nothing empty or black is ever uncovered.
// - The opening turned off ("Don't show again", or the gear menu; kept on this device): the cover waits only for the home screen.
// - The same with reduced motion, inside a frame, and after the app reloads itself in the background for a new version.
// - The video can't start quickly (slow connection, autoplay blocked): the cover goes as soon as the home screen is ready.
// Tap or Esc skips it. It is silent: phones only start silent videos by themselves.
(function intro() {
  const FADE_AT = 2.15; // seconds into the video: the zoom into the sparkling card, which the home screen takes over from
  const START_MS = 2500, READY_MS = 1500, TAP_MS = 800, QUIET_MS = 2500, LAST_MS = 7000;
  const box = document.getElementById("intro");
  if (!box) return;
  const read = (s, k) => { try { return window[s].getItem(k); } catch { return null; } }; // storage can be blocked
  const quiet = read("sessionStorage", "collector-quiet") === "1";
  try { sessionStorage.removeItem("collector-quiet"); } catch { /* blocked */ }
  const play = !quiet && read("localStorage", "collector-opening") !== "off" && window.top === window.self && !matchMedia("(prefers-reduced-motion: reduce)").matches;

  // home pictures fade in when loaded, also before the app itself has started
  document.addEventListener("load", (e) => { const p = e.target.parentElement; if (e.target.tagName === "IMG" && p && p.matches(".home-pic, .home-logo")) p.classList.add("ready"); }, true);

  let v = null, done = false;
  const onKey = (e) => { if (e.key === "Escape" || ((e.key === "Enter" || e.key === " ") && !e.target.closest?.("button"))) skip(); };
  /** Fades the cover away, whatever is under it. */
  function uncover() {
    if (done) return;
    done = true;
    box.classList.add("out");
    document.removeEventListener("keydown", onKey);
    setTimeout(() => { if (v) { v.pause(); v.removeAttribute("src"); v.load(); } box.remove(); }, 600);
  }
  // the home screen is ready when its pictures are drawn (or failed) and the app has put in the card counts
  const counted = new Promise((res) => window.addEventListener("collector-home", res, { once: true }));
  const parsed = new Promise((res) => (document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", res, { once: true }) : res()));
  const drawn = parsed.then(() => Promise.all([...document.querySelectorAll(".home-tile img")].map((i) => (i.decode ? i.decode().catch(() => {}) : 0))));
  const ready = Promise.all([counted, drawn]);
  /** Uncovers the home screen once it's ready, or after ms. */
  const finish = (ms) => { ready.then(uncover); setTimeout(uncover, ms); };

  /** A tap: at once if the home screen is ready, otherwise in a moment, so a tap doesn't uncover empty tiles either. */
  const skip = () => { box.classList.add("bye"); finish(TAP_MS); };

  document.addEventListener("keydown", onKey);
  setTimeout(uncover, LAST_MS);
  if (!play) { finish(QUIET_MS); return; }

  v = document.createElement("video");
  v.muted = true; v.defaultMuted = true; v.playsInline = true; v.autoplay = true; v.preload = "auto";
  v.setAttribute("muted", ""); v.setAttribute("playsinline", ""); v.setAttribute("aria-hidden", "true");
  v.src = "media/intro-v5.mp4"; // a new name for every new video: saved copies are kept by name (sw.js)
  const button = (cls, text, fn) => { const b = document.createElement("button"); b.type = "button"; b.className = cls; b.textContent = text; b.addEventListener("click", fn); box.append(b); };
  box.firstElementChild.append(v);
  button("intro-btn intro-never", "Don't show again", () => {
    try { localStorage.setItem("collector-opening", "off"); window.__openingOff = true; window.dispatchEvent(new Event("collector-opening-off")); } catch { /* blocked storage can't keep the choice */ }
  });
  button("intro-btn intro-skip", "Skip", () => {});
  box.addEventListener("click", skip); // both buttons too
  let ending = false;
  const end = (ms = READY_MS) => { if (!ending) { ending = true; finish(ms); } };
  const watch = () => { if (done || ending) return; if (v.currentTime >= FADE_AT) end(); else requestAnimationFrame(watch); };
  v.addEventListener("playing", () => { box.classList.add("on"); watch(); }, { once: true });
  v.addEventListener("ended", () => end());
  v.addEventListener("error", () => end());
  const p = v.play();
  if (p && p.catch) p.catch(() => end());
  setTimeout(() => { if (!v.currentTime) end(0); }, START_MS);
})();
