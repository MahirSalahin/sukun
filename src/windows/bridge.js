// Sukun Native Windows Localhost Bridge (served at /sukun_win_bridge.js by Sukun.exe)
(function () {
  "use strict";
  var params = new URLSearchParams(window.location.search);
  var isAutoRotate = params.get("autorotate") === "1";
  var isKioskSaver = params.get("screensaver") === "1";

  if (isKioskSaver) {
    window.addEventListener("load", function () {
      var btn = document.getElementById("openSaverBtn");
      if (btn) btn.click();
      var anchor = null;
      function quitSaver() {
        try { fetch("/api/close-saver", { method: "POST" }); } catch (e) {}
        try { window.close(); } catch (e) {}
      }
      window.addEventListener("keydown", quitSaver);
      window.addEventListener("mousedown", quitSaver);
      window.addEventListener("mousemove", function (e) {
        if (!anchor) { anchor = { x: e.clientX, y: e.clientY }; return; }
        if (Math.hypot(e.clientX - anchor.x, e.clientY - anchor.y) > 10) quitSaver();
      });
    });
    return;
  }

  var syncTimer = null;
  var isCapturing = false;

  function computeScheduleFields(st) {
    var sched = st.schedule || "morning";
    var smode = 2, intSec = 3600, dH = 6, dM = 0;
    if (sched === "manual") { smode = 0; }
    else if (sched === "hourly") { smode = 1; intSec = 3600; }
    else if (sched === "four_hours") { smode = 1; intSec = 14400; }
    else if (sched === "custom") {
      smode = 1;
      var val = Math.max(1, Number(st.customIntervalVal) || 30);
      var u = st.customIntervalUnit || "min";
      var mult = (u === "sec") ? 1 : (u === "hr") ? 3600 : (u === "day") ? 86400 : 60;
      intSec = val * mult;
    } else {
      smode = 2;
      var parts = String(st.dailyTime || "06:00").split(":");
      dH = parseInt(parts[0], 10); if (isNaN(dH)) dH = 6;
      dM = parseInt(parts[1], 10); if (isNaN(dM)) dM = 0;
    }
    return [smode, intSec, dH, dM];
  }

  function pushSyncToWindows() {
    if (isCapturing) return;
    isCapturing = true;
    try {
      var raw = localStorage.getItem("sukun_mvp_state_v3");
      var st = raw ? JSON.parse(raw) : { previewSurface: "desktop", idleMinutes: 5, schedule: "morning", surfaces: { desktop: true, lockScreen: true, startup: true } };
      var mainCanvas = document.getElementById("mainCanvas");
      if (!mainCanvas) { isCapturing = false; return; }

      var origSurf = st.previewSurface || "desktop";
      var deskBtn = document.getElementById("surfDesktopBtn");
      var lockBtn = document.getElementById("surfLockBtn");

      if (origSurf !== "desktop" && deskBtn) deskBtn.click();
      var deskData = mainCanvas.toDataURL("image/png").split(",")[1] || "";
      if (lockBtn) lockBtn.click();
      var lockData = mainCanvas.toDataURL("image/png").split(",")[1] || "";
      if (origSurf === "desktop" && deskBtn) deskBtn.click();

      var surf = st.surfaces || { desktop: true, lockScreen: true, startup: true };
      var idleSec = Math.round((Number(st.idleMinutes) || 0) * 60);
      var sf = computeScheduleFields(st);
      var header = [surf.desktop ? 1 : 0, surf.lockScreen ? 1 : 0, surf.startup ? 1 : 0, idleSec, sf[0], sf[1], sf[2], sf[3]].join("|");
      fetch("/api/sync", { method: "POST", body: header + "\n" + deskData + "\n" + lockData }).catch(function () {});
    } catch (err) {}
    isCapturing = false;
  }

  function scheduleSync(delay) {
    if (isCapturing) return;
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(pushSyncToWindows, delay || 340);
  }

  function shouldIgnoreTarget(el) {
    if (!el) return true;
    var id = el.id || "";
    return (id === "surfDesktopBtn" || id === "surfLockBtn" || id === "osChromeToggle" || id === "ayahSearchInput" || id === "clearSearchBtn" || id === "exportPngBtn");
  }

  window.addEventListener("load", function () {
    if (isAutoRotate) {
      var runRotate = function () {
        var nb = document.getElementById("nextVerseBtn");
        if (nb) nb.click();
        setTimeout(function () {
          pushSyncToWindows();
          setTimeout(function () { try { window.close(); } catch (e) {} }, 900);
        }, 350);
      };
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(runRotate);
      else setTimeout(runRotate, 500);
      return;
    }

    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { scheduleSync(480); });
    else scheduleSync(700);

    document.body.addEventListener("click", function (e) { if (!shouldIgnoreTarget(e.target)) scheduleSync(300); });
    document.body.addEventListener("change", function (e) { if (!shouldIgnoreTarget(e.target)) scheduleSync(300); });
    document.body.addEventListener("input", function (e) {
      if (shouldIgnoreTarget(e.target)) return;
      if (e.target && (e.target.tagName === "TEXTAREA" || e.target.id === "customRefInput")) return;
      scheduleSync(380);
    });

    setInterval(function () {
      fetch("/api/poll").then(function (r) { return r.text(); }).then(function (cmd) {
        if (cmd === "NEXT") {
          var nb = document.getElementById("nextVerseBtn");
          if (nb) { nb.click(); scheduleSync(260); }
        } else if (cmd === "SAVER") {
          var sb = document.getElementById("openSaverBtn");
          if (sb) sb.click();
        }
      }).catch(function () {});
    }, 1500);
  });
})();
