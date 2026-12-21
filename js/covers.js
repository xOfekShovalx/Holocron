// Binder cover colours: a fixed set of leather tones. Only these keys are kept in saved data,
// because the key becomes part of a class name.
export const COVERS = [["brown", "Brown"], ["tan", "Tan"], ["red", "Red"], ["navy", "Navy"], ["green", "Green"], ["purple", "Purple"], ["teal", "Teal"], ["black", "Black"]];
const KEYS = new Set(COVERS.map(([k]) => k));
export const coverOf = (b) => (KEYS.has(b?.colour) ? b.colour : "");
export const coverClass = (b) => (coverOf(b) ? ` cov-${coverOf(b)}` : "");
// keeps a valid colour on a binder that is being saved or loaded, and drops anything else
export const withCover = (b, src) => (coverOf(src) ? { ...b, colour: coverOf(src) } : b);
// the swatch picker shown in a dialog; act is the action that receives data-c ("" for the game's own colour)
export const coverPicker = (act, cur) => `<div class="covers">${[["", "Game colour"], ...COVERS].map(([k, n]) =>
  `<button class="cover-sw${k ? ` cov-${k}` : ""}${(cur || "") === k ? " on" : ""}" data-act="${act}" data-c="${k}" aria-pressed="${(cur || "") === k}">${n}</button>`).join("")}</div>`;
