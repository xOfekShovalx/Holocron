// Runs before the app (a plain script, not a module): if the app can't start, the loading line says why instead of
// staying on "Loading cards…", and offers a reload that skips the saved copy.
(function () {
  function show(msg) {
    var el = document.getElementById("loading");
    if (!el || window.__collectorStarted) return;
    var cover = document.getElementById("intro"); // the opening cover would hide the message
    if (cover) cover.remove();
    el.hidden = false;
    el.textContent = "The Collector couldn't start (" + msg + "). Close the tab and open the site again; if it stays like this, a fix is on the way.";
  }
  window.addEventListener("error", function (e) { show(e && e.message ? e.message : "a file didn't load"); });
  window.addEventListener("unhandledrejection", function (e) { show(e && e.reason && e.reason.message ? e.reason.message : "an error"); });
})();
