// The card scanner (Star Wars first): the camera, a guide for one card or a 3 x 3 grid (a binder page, or cards laid out on a
// table), and a review list before anything is added. Cards are recognised on the device by their picture, against the
// fingerprints in data/swu-hashes.json (tools/build_hashes.py); nothing leaves the phone. scan-core.js has the maths.
import { Matcher, hashGray, grayOf, findCard, findGrid, guideBoxes, confidence, W, H } from "./scan-core.js";

let matcherP = null;
/** Closest-picture distance (bits of 512) above which an unsure match counts as "no card here". */
export const NO_CARD = 160;
/** The fingerprints, loaded once on first use. */
export function loadMatcher(fetchJson) {
  if (!matcherP) matcherP = fetchJson("data/swu-hashes.json").then((d) => new Matcher(d.entries)).catch((e) => { matcherP = null; throw e; });
  return matcherP;
}

/**
 * Recognises the card inside box (pixels of the source canvas): finds the card's edges, turns it upright and compares it.
 * Returns {best: [{ids, dist}], conf} or null for an empty box (grid mode).
 */
export function identify(src, box, matcher, { mustHaveCard = false, same, light = false } = {}) {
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
    for (const k of light ? [0.94, 1.02] : [0.88, 0.94, 1, 1.06]) for (const dy of [-0.04, 0, 0.04]) for (const dx of [-0.04, 0, 0.04]) {
      const vw = cw * k, vh = ch * k, vx = cx + (cw - vw) / 2 + dx * cw, vy = cy + (ch - vh) / 2 + dy * ch;
      oc.setTransform(1, 0, 0, 1, 0, 0); oc.clearRect(0, 0, W, H);
      if (land) { oc.translate(W, 0); oc.rotate(Math.PI / 2); oc.drawImage(src, vx, vy, vw, vh, 0, 0, H, W); }
      else oc.drawImage(src, vx, vy, vw, vh, 0, 0, W, H);
      variants.push(hashGray(grayOf(oc.getImageData(0, 0, W, H).data)));
    }
  }
  const best = matcher.bestOf(variants, 4);
  const conf = confidence(best, same);
  // No card at all (a leg, a table): measured on simulated photos, a real card's closest picture differs in at most 150 of the
  // 512 bits, while photos without a card never came closer than 166, and were never sure of their answer.
  if (!best.length || (best[0].dist > NO_CARD && conf === "unsure")) return null;
  return { best, conf };
}

/** Which of a picture's cards to add: the foil one when Foil is on and there is one, else the plain one. Pure, for tests. */
/**
 * A photo of a 3 x 3 page (from the gallery, or the camera with no frames lined up): finds the 9 pockets, then each card in
 * them. Returns {box: the page found or null, grid: the 9 pockets, cells: 9 results (null for an empty pocket)}.
 * The page may be turned a little: the grid is looked for at -4, -2, 0, 2 and 4 degrees.
 */
export function scanPhoto(src, matcher, { same } = {}) {
  const s = Math.min(1, 240 / Math.max(src.width, src.height)), sw = Math.round(src.width * s), sh = Math.round(src.height * s);
  const small = document.createElement("canvas"); small.width = sw; small.height = sh;
  const sc = small.getContext("2d", { willReadFrequently: true });
  let found = null;
  for (const deg of [0, -2, 2, -4, 4]) {
    sc.setTransform(1, 0, 0, 1, 0, 0); sc.fillStyle = "#000"; sc.fillRect(0, 0, sw, sh);
    sc.translate(sw / 2, sh / 2); sc.rotate((deg * Math.PI) / 180); sc.translate(-sw / 2, -sh / 2); sc.drawImage(src, 0, 0, sw, sh);
    const f = findGrid(sc.getImageData(0, 0, sw, sh).data, sw, sh);
    if (f && (!found || f.score > found.score)) found = { ...f, deg };
  }
  if (!found) return { box: null, grid: null, cells: Array(9).fill(null) };
  // the photo turned the same way, at full size
  let img = src;
  if (found.deg) {
    img = document.createElement("canvas"); img.width = src.width; img.height = src.height;
    const c = img.getContext("2d"); c.fillStyle = "#000"; c.fillRect(0, 0, img.width, img.height);
    c.translate(img.width / 2, img.height / 2); c.rotate((found.deg * Math.PI) / 180); c.translate(-img.width / 2, -img.height / 2); c.drawImage(src, 0, 0);
  }
  let grid = found.cells.map((b) => ({ x: b.x / s, y: b.y / s, w: b.w / s, h: b.h / s }));
  // a page with an empty row or column can fit one pocket off: try the grid moved one pocket each way, keep what matches most
  const px = grid[1].x - grid[0].x, py = grid[3].y - grid[0].y;
  const one = document.createElement("canvas"); one.width = W; one.height = H;
  const oc = one.getContext("2d", { willReadFrequently: true });
  const quick = (b) => { oc.drawImage(img, b.x, b.y, b.w, b.h, 0, 0, W, H); return matcher.best(hashGray(grayOf(oc.getImageData(0, 0, W, H).data)), 1)[0]?.dist ?? 512; };
  let bestShift = null;
  for (const dy of [0, -1, 1]) for (const dx of [0, -1, 1]) {
    const g2 = grid.map((b) => ({ ...b, x: b.x + dx * px, y: b.y + dy * py }));
    const x0 = g2[0].x, y0 = g2[0].y, x1 = g2[8].x + g2[8].w, y1 = g2[8].y + g2[8].h;
    if (x0 < -px * 0.3 || y0 < -py * 0.3 || x1 > img.width + px * 0.3 || y1 > img.height + py * 0.3) continue;
    const score = g2.reduce((a, b) => a + Math.max(0, 170 - quick(b)), 0);
    if (!bestShift || score > bestShift.score) bestShift = { score, g2 };
  }
  if (bestShift) grid = bestShift.g2;
  const box = { x: grid[0].x, y: grid[0].y, w: grid[8].x + grid[8].w - grid[0].x, h: grid[8].y + grid[8].h - grid[0].y };
  // a photo taken at an angle bends the grid: a pocket that comes back empty or unsure is looked at again a little to each side
  const cells = grid.map((b) => {
    let r = identify(img, b, matcher, { same });
    if (r && r.conf !== "unsure") return r;
    for (const [dx, dy] of [[0, -0.1], [0, 0.1], [-0.1, 0], [0.1, 0], [-0.08, -0.08], [0.08, -0.08], [-0.08, 0.08], [0.08, 0.08]]) {
      const r2 = identify(img, { ...b, x: b.x + dx * b.w, y: b.y + dy * b.h }, matcher, { same, light: true });
      if (r2 && (!r || r2.best[0].dist < r.best[0].dist)) r = r2;
      if (r && r.conf === "good") break;
    }
    return r;
  });
  return { box, grid, deg: found.deg, cells };
}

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
    b.querySelector(".scan-count").textContent = n ? plural(n, "card") : root.classList.contains("nocam") ? "Tap Photos to pick pictures" : st.mode === "grid" ? "Lay up to 9 cards in the frames" : "Hold the card inside the frame";
    b.querySelector("[data-scan=done]").disabled = !n;
    root.querySelectorAll("[data-scan=mode]").forEach((el) => el.classList.toggle("on", el.dataset.v === st.mode));
    root.querySelector("[data-scan=foil]").classList.toggle("on", st.foil);
    const strip = root.querySelector(".scan-strip");
    strip.innerHTML = st.items.slice(-3).reverse().map((it) => { const c = S.db.byId.get(pickId(it.best[it.pick].ids, it.foil)); return `<div class="scan-thumb ${it.conf}">${c ? cardImg(c, { effects: false }) : ""}</div>`; }).join("");
  }

  async function capture() {
    const video = root.querySelector("video"); if (!video.videoWidth) return;
    const btn = root.querySelector("[data-scan=shoot]"); if (btn.disabled) return;
    const me = root; btn.disabled = true; me.classList.add("busy");
    const count = me.querySelector(".scan-count"); count.textContent = "Reading…";
    // a breath between pockets: the screen draws, and X, Back and the mode switch still answer while the cards are read
    const breathe = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    try {
      const matcher = await loadMatcher(fetchJson);
      // the frame, at most 1600 px on its long side: plenty for 9 cards, and phone cameras can give much more
      const k = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight));
      const c = document.createElement("canvas"); c.width = Math.round(video.videoWidth * k); c.height = Math.round(video.videoHeight * k);
      c.getContext("2d").drawImage(video, 0, 0, c.width, c.height);
      const st = state(), grid = st.mode === "grid";
      let found = 0, unsure = 0, results = [];
      for (const box of boxesOnVideo(video)) {
        await breathe(); if (root !== me) return; // closed meanwhile
        results.push(identify(c, { x: box.x * k, y: box.y * k, w: box.w * k, h: box.h * k }, matcher, { mustHaveCard: !grid, same: sameCard }));
      }
      // 3 x 3 with (almost) nothing in the frames: the page may not be lined up with them, so look for the page on its own
      const sure = (rs) => rs.filter((r) => r && r.conf !== "unsure").length;
      if (grid && results.filter(Boolean).length <= 2) {
        await breathe(); if (root !== me) return;
        const p = scanPhoto(c, matcher, { same: sameCard }).cells; if (sure(p) > sure(results)) results = p;
      }
      for (const r of results) {
        if (!r || !r.best.length) continue;
        st.items.push({ best: r.best, pick: 0, conf: r.conf, foil: st.foil });
        found++; if (r.conf === "unsure") unsure++;
      }
      navigator.vibrate?.(found ? 30 : [20, 60, 20]);
      toast(found ? `${plural(found, "card")} added to the list${unsure ? ` · ${unsure} to check` : ""}` : "No card found. Use a plain background and keep the cards inside the guide.");
      drawBar();
    } catch (e) {
      toast("Couldn't read the card list: " + e.message);
    } finally { btn.disabled = false; me.classList.remove("busy"); if (root === me) drawBar(); }
  }

  // no camera: the screen stays, for photos from the gallery
  function noCamera(text) {
    if (!root) return;
    const m = root.querySelector(".scan-msg"); m.textContent = text; m.hidden = false;
    root.querySelector("[data-scan=shoot]").disabled = true; root.classList.add("nocam"); drawBar();
  }

  // Photos from the gallery: in 3 x 3 mode each one is a binder page (the pockets are found on their own), in 1 card mode
  // each is one card. Big photos are shrunk to 1600 px first: plenty for 9 cards, and quick.
  async function fromPhotos(files) {
    const st = state(), grid = st.mode === "grid", btn = root?.querySelector("[data-scan=photos]");
    if (btn) btn.disabled = true;
    let found = 0, unsure = 0, empty = 0;
    try {
      const matcher = await loadMatcher(fetchJson);
      for (const [n, file] of files.entries()) {
        toast(files.length > 1 ? `Reading photo ${n + 1} of ${files.length}…` : "Reading the photo…");
        await new Promise((r) => setTimeout(r, 30)); // let the message show before the work starts
        let bmp;
        try { bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { empty++; continue; }
        const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height)), c = document.createElement("canvas");
        c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
        c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
        const results = grid ? scanPhoto(c, matcher, { same: sameCard }).cells : [identify(c, { x: 0, y: 0, w: c.width, h: c.height }, matcher, { mustHaveCard: true, same: sameCard })];
        let here = 0;
        for (const r of results) {
          if (!r || !r.best.length) continue;
          st.items.push({ best: r.best, pick: 0, conf: r.conf, foil: st.foil }); found++; here++; if (r.conf === "unsure") unsure++;
        }
        if (!here) empty++;
      }
      toast(found ? `${plural(found, "card")} added to the list${unsure ? ` · ${unsure} to check` : ""}${empty ? ` · no card found in ${plural(empty, "photo")}` : ""}`
        : grid ? "No cards found. Take the photo from straight above, with the whole page in it." : "No card found. Use 3 × 3 for photos of binder pages.");
      drawBar();
    } catch (e) {
      toast("Couldn't read the card list: " + e.message);
    } finally { if (btn) btn.disabled = false; }
  }

  function close() {
    stream?.getTracks().forEach((t) => t.stop()); stream = null;
    const was = !!root;
    root?.remove(); root = null;
    S.scanOpen = false; if (was) x.changed?.();
    removeEventListener("resize", drawGuides);
  }

  async function open() {
    loadMatcher(fetchJson).catch(() => {}); // start loading while the camera starts
    close();
    root = document.createElement("div");
    root.className = "scanner"; root.setAttribute("role", "dialog"); root.setAttribute("aria-label", "Card scanner");
    root.innerHTML = `<video playsinline muted autoplay></video><div class="scan-guides" aria-hidden="true"></div>
      <div class="scan-top">
        <button class="scan-ic" data-scan="close" aria-label="Close the scanner">×</button>
        <div class="seg"><button data-scan="mode" data-v="one">1 card</button><button data-scan="mode" data-v="grid">3×3</button></div>
        <button class="scan-pill" data-scan="foil">Foil</button>
        <button class="scan-pill" data-scan="photos" aria-label="Scan photos from the gallery">Photos</button>
        <input type="file" accept="image/*" multiple hidden data-scan-file>
      </div>
      <p class="scan-msg" hidden></p>
      <div class="scan-bar">
        <div class="scan-row"><span class="grow scan-left"><span class="scan-strip"></span><span class="scan-count"></span></span>
          <button class="scan-shoot" data-scan="shoot" aria-label="Scan"></button>
          <span class="grow scan-right"><button class="btn" data-scan="done">Review</button></span></div></div>`;
    document.body.appendChild(root);
    S.scanOpen = true; x.changed?.(); // Back closes the scanner first
    root.addEventListener("click", (e) => {
      const b = e.target.closest("[data-scan]"); if (!b) return;
      e.stopPropagation();
      const st = state(), k = b.dataset.scan;
      if (k === "close") close();
      else if (k === "mode") { st.mode = b.dataset.v; drawBar(); drawGuides(); }
      else if (k === "foil") { st.foil = !st.foil; drawBar(); }
      else if (k === "shoot") capture();
      else if (k === "photos") root.querySelector("[data-scan-file]").click();
      else if (k === "done") { close(); S.modal = { kind: "scanReview" }; renderModal(); }
    });
    root.querySelector("[data-scan-file]").addEventListener("change", (e) => { const f = [...e.target.files]; e.target.value = ""; if (f.length) fromPhotos(f); });
    addEventListener("resize", drawGuides);
    drawBar(); drawGuides();
    if (!navigator.mediaDevices?.getUserMedia) { noCamera("This browser can't use the camera here. You can still scan photos: tap Photos."); return; }
    try {
      // resizeMode "none": the camera's own frames, never cropped to the asked-for shape (Chrome crops a portrait camera to a square otherwise)
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, resizeMode: "none", width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      if (!root) { stream.getTracks().forEach((t) => t.stop()); return; }
      const v = root.querySelector("video"); v.srcObject = stream; await v.play().catch(() => {});
    } catch (e) {
      noCamera(e.name === "NotAllowedError" ? "Camera access was turned down. Allow the camera for this site in the browser's settings, or tap Photos to scan pictures you took." : "Couldn't start the camera (" + e.message + "). You can still tap Photos to scan pictures you took.");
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
