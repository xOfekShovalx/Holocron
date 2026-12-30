// Android's Back button (and back gestures): steps back inside the app, one layer at a time, and leaves it only from the first screen.
//
// Chrome skips history entries that a page added when the person hadn't tapped since the last Back
// (chromium: docs/history_manipulation_intervention.md). So nothing is ever added while handling Back: during a real tap the
// history is filled up to one entry per open layer, and each Back uses one of them up. Any number of Backs in a row then works,
// with or without taps in between (scrolling a deck is not a tap).

/** What Back closes next: "menu", "modal", "treeGame", "tree", "view", "tab" or "game"; null on the first screen. */
export function topLayer(S) {
  if (S.menu) return "menu";
  if (S.modal) return "modal";
  if (S.scanOpen) return "scanner";
  if (S.home === "tree") return S.tree?.g ? "treeGame" : "tree";
  if (S.home) return null;
  if (S.view) return "view";
  return S.tab !== "cards" ? "tab" : "game";
}
/** How many Backs it takes from here to the first screen. */
export function depth(S) {
  const over = (S.menu ? 1 : 0) + (S.modal ? 1 : 0) + (S.scanOpen ? 1 : 0);
  if (S.home) return over + (S.home === "tree" ? (S.tree?.g ? 2 : 1) : 0);
  return over + (S.view ? 1 : 0) + (S.tab !== "cards" ? 1 : 0) + 1;
}

/**
 * Keeps the browser's history in step with the app.
 * depth(): Backs needed to reach the first screen; close(): closes the top layer.
 * Call tap() on every real tap or key, changed() after anything opens or closes, and pop(state) on popstate.
 */
export function backSteps({ history, depth, close, now = Date.now }) {
  // a reload keeps the tab's history, so carry on from the entry the page is on
  let at = Number.isInteger(history.state?.app) ? history.state.app : 0;
  if (history.state?.app !== at) history.replaceState({ app: at }, "");
  let tapped = false; // a tap since the last Back: only then does the browser accept new entries
  let trimming = 0; // when our own history.go() started; its popstate is not a press of Back
  let queued = false;
  const busy = () => trimming && now() - trimming < 1000;

  function sync() {
    if (busy()) return;
    const want = depth();
    // back on the first screen with entries left over (closed with an on-screen button): drop them, so one Back leaves the app
    if (!want && at) { trimming = now(); tapped = false; history.go(-at); return; }
    if (tapped) while (at < want) history.pushState({ app: ++at }, "");
  }
  return {
    tap() { tapped = true; sync(); },
    /** Once per event, after it's finished: an action may close one thing and open another. */
    changed() { if (!queued) { queued = true; queueMicrotask(() => { queued = false; sync(); }); } },
    pop(state) {
      const from = at;
      at = Number.isInteger(state?.app) ? state.app : 0;
      if (busy()) { trimming = 0; sync(); return; }
      tapped = false;
      if (at >= from) { sync(); return; } // the Forward button
      if (!depth()) { history.go(at ? -at : -1); return; } // nothing left to close: leave
      for (let n = from - at; n > 0 && depth(); n--) close(); // two quick presses can arrive as one step of two
      sync();
    },
  };
}
