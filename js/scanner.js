// The card scanner (Star Wars first): the camera, a guide for one card or a 3 x 3 grid (a binder page, or cards laid out on a
// table), and a review list before anything is added. Cards are recognised on the device by their picture, against the
// fingerprints in data/swu-hashes.json (tools/build_hashes.py); nothing leaves the phone. scan-core.js has the maths.
import { Matcher, hashGray, grayOf, findCard, guideBoxes, confidence, W, H } from "./scan-core.js";

let matcherP = null;
/** The fingerprints, loaded once on first use. */
export function loadMatcher(fetchJson) {
  if (!matcherP) matcherP = fetchJson("data/swu-hashes.json").then((d) => new Matcher(d.entries)).catch((e) => { matcherP = null; throw e; });
  return matcherP;
}

/**
 * Recognises the card inside box (pixels of the source canvas): finds the card's edges, turns it upright and compares it.
 * Returns {best: [{ids, dist}], conf} or null for an empty box (grid mode).
 */
export function identify(src, box, matcher, { mustHaveCard = false, same } = {}) {
  // a little room around the guide, as cards are rarely laid exactly on it
  const mx = box.w * 0.08, my = box.h * 0.06;
  const bx = Math.max(0, Math.round(box.x - mx)), by = Math.max(0, Math.round(box.y - my));
  const bw = Math.min(src.width - bx, Math.round(box.w + 2 * mx)), bh = Math.min(src.height - by, Math.round(box.h + 2 * my));
  // find the card on a small copy
  const s = Math.min(1, 320 / Math.max(bw, bh)), sw = Math.max(8, Math.round(bw * s)), sh = Math.max(8, Math.round(bh * s));
  const small = document.createElement("canvas"); small.width = sw; small.height = sh;
  const sc = small.getContext("2d", { willReadFrequently: true });
  sc.drawImage(src, bx, by, bw, bh, 0, 0, sw, sh);
  const f = findCard(sc.getImageData(0, 0, sw, sh).data, sw, sh);
  if (!f && !mustHaveCard) return null; // an empty square of the grid
  // Where the card is: first the guide itself (people line the card up with it), then the edges found, if they have a
  // card's shape. A card is 63 x 88 mm (0.716); a box found sideways is a leader or base lying across.
  const bases = [], R = 0.716;
  { let w = box.w, h = box.h; if (w / h > R) w = h * R; else h = w / R; bases.push([box.x + (box.w - w) / 2, box.y + (box.h - h) / 2, w, h, false]); }
  if (f) {
    const fx = bx + f.x / s, fy = by + f.y / s, fw = f.w / s, fh = f.h / s, a = fw / fh;
    if (a > R * 0.85 && a < R * 1.15) bases.push([fx, fy, fw, fh, false]);
    else if (a > (1 / R) * 0.85 && a < (1 / R) * 1.15) bases.push([fx, fy, fw, fh, true]);
  }
  // the box is never exact: compare crops a little bigger, smaller and to each side; the closest picture wins
  const out = document.createElement("canvas"); out.width = W; out.height = H;
  const oc = out.getContext("2d", { willReadFrequently: true });
  oc.imageSmoothingEnabled = true; oc.imageSmoothingQuality = "high";
  const variants = [];
  for (const [cx, cy, cw, ch, land] of bases) {
    for (const k of [0.88, 0.94, 1, 1.06]) for (const dy of [-0.04, 0, 0.04]) for (const dx of [-0.04, 0, 0.04]) {
      const vw = cw * k, vh = ch * k, vx = cx + (cw - vw) / 2 + dx * cw, vy = cy + (ch - vh) / 2 + dy * ch;
      oc.setTransform(1, 0, 0, 1, 0, 0); oc.clearRect(0, 0, W, H);
      if (land) { oc.translate(W, 0); oc.rotate(Math.PI / 2); oc.drawImage(src, vx, vy, vw, vh, 0, 0, H, W); }
      else oc.drawImage(src, vx, vy, vw, vh, 0, 0, W, H);
      variants.push(hashGray(grayOf(oc.getImageData(0, 0, W, H).data)));
    }
  }
  const best = matcher.bestOf(variants, 4);
  return { best, conf: confidence(best, same) };
}

/** Which of a picture's cards to add: the foil one when Foil is on and there is one, else the plain one. Pure, for tests. */
export function pickId(ids, foil) {
  const f = ids.find((id) => /\dF$/.test(id)), plain = ids.find((id) => !/\dF$/.test(id));
  return (foil ? f || plain : plain || f) || ids[0];
}

/** Sets up the scanner on the page. x: { S, esc, toast, renderModal, fetchJson, cardImg, plural } */
export function install(x) {
  const { S, esc, toast, renderModal, fetchJson, cardImg, plural } = x;
  let stream = null, root = null;

  const state = () => S.scan || (S.scan = { mode: "one", foil: false, items: [] });
  // two answers are the same card when they share a name and a version type (foil twins have their own pictures)
  const fam = (id) => { const c = S.db.byId.get(id); return c ? c.identity + "|" + c.variant.replace(/\s*Foil/, "").trim() : id; };
  const sameCard = (a, b) => fam(a.ids[0]) === fam(b.ids[0]);

  // room kept clear of the frames for the top buttons and the shutter bar
  const insets = () => [root?.querySelector(".scan-top")?.offsetHeight || 0, root?.querySelector(".scan-bar")?.offsetHeight || 0];

  function boxesOnVideo(video) {
    // the guide boxes in the video's own pixels (the video fills the screen, cropped like object-fit: cover)
    const r = video.getBoundingClientRect(), vw = video.videoWidth, vh = video.videoHeight;
    const k = Math.max(r.width / vw, r.height / vh), ox = (r.width - vw * k) / 2, oy = (r.height - vh * k) / 2;
    return guideBoxes(state().mode, r.width, r.height, ...insets()).map((b) => ({ x: (b.x * r.width - ox) / k, y: (b.y * r.height - oy) / k, w: (b.w * r.width) / k, h: (b.h * r.height) / k }));
  }

  function drawGuides() {
    const g = root?.querySelector(".scan-guides"); if (!g) return;
    const r = g.getBoundingClientRect();
    g.innerHTML = guideBoxes(state().mode, r.width, r.height, ...insets()).map((b) => `<div class="scan-box" data-x="${b.x}" data-y="${b.y}" data-w="${b.w}" data-h="${b.h}"></div>`).join("");
    g.querySelectorAll(".scan-box").forEach((el) => {
      el.style.left = el.dataset.x * 100 + "%"; el.style.top = el.dataset.y * 100 + "%";
      el.style.width = el.dataset.w * 100 + "%"; el.style.height = el.dataset.h * 100 + "%";
    });
  }

  function drawBar() {
    const st = state(), b = root?.querySelector(".scan-bar"); if (!b) return;
    const n = st.items.length;
    b.querySelector(".scan-count").textContent = n ? plural(n, "card") : st.mode === "grid" ? "Lay up to 9 cards in the frames" : "Hold the card inside the frame";
    b.querySelector("[data-scan=done]").disabled = !n;
    root.querySelectorAll("[data-scan=mode]").forEach((el) => el.classList.toggle("on", el.dataset.v === st.mode));
    root.querySelector("[data-scan=foil]").classList.toggle("on", st.foil);
    const strip = root.querySelector(".scan-strip");
    strip.innerHTML = st.items.slice(-3).reverse().map((it) => { const c = S.db.byId.get(pickId(it.best[it.pick].ids, it.foil)); return `<div class="scan-thumb ${it.conf}">${c ? cardImg(c, { effects: false }) : ""}</div>`; }).join("");
  }

  async function capture() {
    const video = root.querySelector("video"); if (!video.videoWidth) return;
    const btn = root.querySelector("[data-scan=shoot]"); btn.disabled = true;
    try {
      const matcher = await loadMatcher(fetchJson);
      const c = document.createElement("canvas"); c.width = video.videoWidth; c.height = video.videoHeight;
      c.getContext("2d").drawImage(video, 0, 0);
      const st = state(), grid = st.mode === "grid";
      let found = 0, unsure = 0;
      for (const box of boxesOnVideo(video)) {
        const r = identify(c, box, matcher, { mustHaveCard: !grid, same: sameCard });
        if (!r || !r.best.length) continue;
        st.items.push({ best: r.best, pick: 0, conf: r.conf, foil: st.foil });
        found++; if (r.conf === "unsure") unsure++;
      }
      navigator.vibrate?.(found ? 30 : [20, 60, 20]);
      toast(found ? `${plural(found, "card")} added to the list${unsure ? ` · ${unsure} to check` : ""}` : "No card found. Use a plain background and keep the cards inside the guide.");
      drawBar();
    } catch (e) {
      toast("Couldn't read the card list: " + e.message);
    } finally { btn.disabled = false; }
  }

  function close() {
    stream?.getTracks().forEach((t) => t.stop()); stream = null;
    root?.remove(); root = null;
    removeEventListener("resize", drawGuides);
  }

  async function open() {
    if (!navigator.mediaDevices?.getUserMedia) { toast("This browser can't use the camera here."); return; }
    loadMatcher(fetchJson).catch(() => {}); // start loading while the camera starts
    close();
    root = document.createElement("div");
    root.className = "scanner"; root.setAttribute("role", "dialog"); root.setAttribute("aria-label", "Card scanner");
    root.innerHTML = `<video playsinline muted autoplay></video><div class="scan-guides" aria-hidden="true"></div>
      <div class="scan-top">
        <button class="scan-ic" data-scan="close" aria-label="Close the scanner">×</button>
        <div class="seg"><button data-scan="mode" data-v="one">1 card</button><button data-scan="mode" data-v="grid">3 × 3</button></div>
        <button class="scan-pill" data-scan="foil">Foil</button>
      </div>
      <div class="scan-bar">
        <div class="scan-row"><span class="grow scan-left"><span class="scan-strip"></span><span class="scan-count"></span></span>
          <button class="scan-shoot" data-scan="shoot" aria-label="Scan"></button>
          <span class="grow scan-right"><button class="btn" data-scan="done">Review</button></span></div></div>`;
    document.body.appendChild(root);
    root.addEventListener("click", (e) => {
      const b = e.target.closest("[data-scan]"); if (!b) return;
      e.stopPropagation();
      const st = state(), k = b.dataset.scan;
      if (k === "close") close();
      else if (k === "mode") { st.mode = b.dataset.v; drawBar(); drawGuides(); }
      else if (k === "foil") { st.foil = !st.foil; drawBar(); }
      else if (k === "shoot") capture();
      else if (k === "done") { close(); S.modal = { kind: "scanReview" }; renderModal(); }
    });
    addEventListener("resize", drawGuides);
    drawBar(); drawGuides();
    try {
      // resizeMode "none": the camera's own frames, never cropped to the asked-for shape (Chrome crops a portrait camera to a square otherwise)
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, resizeMode: "none", width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      if (!root) { stream.getTracks().forEach((t) => t.stop()); return; }
      const v = root.querySelector("video"); v.srcObject = stream; await v.play().catch(() => {});
    } catch (e) {
      close();
      toast(e.name === "NotAllowedError" ? "Camera access was turned down. Allow the camera for this site in the browser's settings to scan." : "Couldn't start the camera: " + e.message);
    }
  }

  // ---- review: every card found, with the next guesses, before anything is added
  function reviewModal() {
    const st = state(), items = st.items;
    const rows = items.map((it, i) => {
      const id = pickId(it.best[it.pick].ids, it.foil), c = S.db.byId.get(id);
      const label = { good: "", check: `<span class="warn small">check</span>`, unsure: `<span class="bad small">not sure</span>` }[it.conf] || "";
      return `<div class="drow scan-rev"><span class="w56">${c ? cardImg(c, { effects: false }) : ""}</span>
        <span class="nm grow"><b>${esc(c?.fullName || id)}</b><br><span class="set">${esc(c ? `${c.set} ${c.number} · ${c.variant}` : "")}</span> ${label}</span>
        <span class="scan-acts">${it.best.length > 1 ? `<button class="txt" data-act="scanNext" data-i="${i}">Other match</button>` : ""}
        <button class="txt" data-act="scanFoil" data-i="${i}">${it.foil ? "Not foil" : "Foil"}</button>
        <button class="icon" data-act="scanDel" data-i="${i}" aria-label="Remove">×</button></span></div>`;
    }).join("");
    return `<h2>Scanned cards</h2>
      <p class="muted">Check each card. "Other match" shows the next closest card; marked ones are worth a second look.</p>
      ${items.length ? rows : `<p class="muted">Nothing scanned yet.</p>`}
      <div class="actions"><button class="btn sec" data-act="scanMore">Scan more</button>${items.length ? `<button class="btn" data-act="scanAdd">Add ${plural(items.length, "card")}…</button>` : ""}</div>`;
  }

  const actions = {
    scanOpen: () => { S.modal = null; renderModal(); open(); },
    scanMore: () => { S.modal = null; renderModal(); open(); },
    scanNext: (el) => { const it = state().items[+el.dataset.i]; it.pick = (it.pick + 1) % it.best.length; renderModal(); },
    scanFoil: (el) => { const it = state().items[+el.dataset.i]; it.foil = !it.foil; renderModal(); },
    scanDel: (el) => { state().items.splice(+el.dataset.i, 1); renderModal(); },
    scanAdd: () => {
      // hand the list to the import screen, which picks the binder and adds them (keeping an earlier version first)
      const add = {};
      for (const it of state().items) { const id = pickId(it.best[it.pick].ids, it.foil); add[id] = (add[id] || 0) + 1; }
      const n = state().items.length;
      S.scan.items = [];
      S.modal = { kind: "csv", result: { lines: n, cards: n, add, unmatched: [] }, newName: "Scanned cards" };
      renderModal();
    },
  };
  return { open, close, actions, modals: { scanReview: reviewModal } };
}
