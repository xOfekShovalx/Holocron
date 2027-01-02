// Runs before the app (a plain script, not a module): if the app can't start, the loading line says why instead of
// staying on "Loading cards…", and offers a reload that skips the saved copy.
// It also notices a switch to a new version while the page is still loading, when the files can be from two versions: app.js then
// offers the update, and if the app can't start the page loads once more by itself.
(function () {
  var sw = navigator.serviceWorker, had = !!(sw && sw.controller);
  if (had) sw.addEventListener("controllerchange", function () { if (!window.__collectorStarted) window.__collectorSwitched = true; });
  function again() {
    try {
      if (!had || Date.now() - Number(sessionStorage.getItem("collector-again") || 0) < 60000) return false;
      sessionStorage.setItem("collector-again", String(Date.now()));
    } catch (e) { return false; }
    location.reload();
    return true;
  }
  function show(msg) {
    var el = document.getElementById("loading");
    if (!el || window.__collectorStarted || again()) return;
    var cover = document.getElementById("intro"); // the opening cover would hide the message
    if (cover) cover.remove();
    el.hidden = false;
    el.textContent = "The Collector couldn't start (" + msg + "). Close the tab and open the site again; if it stays like this, a fix is on the way.";
  }
  window.addEventListener("error", function (e) { show(e && e.message ? e.message : "a file didn't load"); });
  window.addEventListener("unhandledrejection", function (e) { show(e && e.reason && e.reason.message ? e.reason.message : "an error"); });
})();
