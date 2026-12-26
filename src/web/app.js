(function () {
  "use strict";

  const BUNDLED_PHOTOS = window.SUKUN_BUNDLED_PHOTOS;
  const THEMES = window.SUKUN_THEMES;
  const GRADIENT_PRESETS = window.SUKUN_GRADIENT_PRESETS;
  const BUILTIN_VERSES = window.SUKUN_BUILTIN_VERSES;

  const STORAGE_KEY = "sukun_mvp_state_v3";

  const defaultState = {
    tab: "studio",
    rotationMode: "themes",
    selectedThemes: ["peace", "patience", "gratitude", "guidance"],
    rotationSet: ["rad_13_28", "sharh_94_5_6", "ibrahim_14_7"],
    visualMode: "photo",
    gradientPreset: "auto",
    customColorA: "#101a29",
    customColorB: "#2e4558",
    scriptMode: "both",
    fontScale: 100,
    idleMinutes: 5,
    schedule: "morning",
    customIntervalVal: 30,
    customIntervalUnit: "min",
    dailyTime: "06:00",
    surfaces: { desktop: true, lockScreen: true, startup: true },
    previewSurface: "desktop",
    showOsChrome: true,
    currentVerseId: "rad_13_28",
    favorites: ["rad_13_28", "sharh_94_5_6"],
    customVerses: [],
    verseEdits: {},
    deletedVerseIds: [],
    scrimBoost: 0,
    vaultFilter: "all",
    searchQuery: "",
    composerOpen: false,
    editingVerseId: null
  };

  function loadState() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return Object.assign({}, defaultState);
      const parsed = JSON.parse(raw);
      return Object.assign({}, defaultState, parsed, {
        surfaces: Object.assign({}, defaultState.surfaces, parsed.surfaces || {}),
        customVerses: Array.isArray(parsed.customVerses) ? parsed.customVerses : [],
        verseEdits: (parsed.verseEdits && typeof parsed.verseEdits === "object") ? parsed.verseEdits : {},
        deletedVerseIds: Array.isArray(parsed.deletedVerseIds) ? parsed.deletedVerseIds : [],
        rotationSet: Array.isArray(parsed.rotationSet) ? parsed.rotationSet : defaultState.rotationSet.slice(),
        editingVerseId: null
      });
    } catch (err) {
      return Object.assign({}, defaultState);
    }
  }

  function saveState() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {}
  }

  const state = loadState();
  const loadedImages = {};
  let lastActivityTs = Date.now();
  let lastRotationTs = Date.now();
  let lastDailyRotatedKey = "";
  let saverActive = false;
  let saverAnchorMouse = null;
  let moteAnimId = null;
  let toastTimer = null;
  let lastDeletedSnapshot = null;

  const grainCanvas = document.createElement("canvas");
  grainCanvas.width = 96;
  grainCanvas.height = 96;
  (function initGrain() {
    const gctx = grainCanvas.getContext("2d");
    const img = gctx.createImageData(96, 96);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.abs((Math.sin(i * 12.9898) * 43758.5453) % 1);
      const c = Math.floor(v * 255);
      img.data[i] = c;
      img.data[i + 1] = c;
      img.data[i + 2] = c;
      img.data[i + 3] = 10;
    }
    gctx.putImageData(img, 0, 0);
  })();

  const lumBuffer = document.createElement("canvas");
  lumBuffer.width = 320;
  lumBuffer.height = 180;

  function getAllVerses() {
    const deleted = state.deletedVerseIds || [];
    const edits = state.verseEdits || {};
    const builtins = BUILTIN_VERSES
      .filter(function (v) { return deleted.indexOf(v.id) === -1; })
      .map(function (v) {
        return edits[v.id] ? Object.assign({}, v, edits[v.id]) : v;
      });
    return state.customVerses.concat(builtins);
  }

  function getCurrentVerse() {
    const all = getAllVerses();
    return all.find(function (v) { return v.id === state.currentVerseId; }) || all[0];
  }

  function getTheme(id) {
    return THEMES.find(function (t) { return t.id === id; }) || THEMES[0];
  }

  function hexToRgba(hex, alpha) {
    const clean = String(hex || "#101a29").replace("#", "");
    const num = parseInt(clean.length === 3
      ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]
      : clean, 16) || 0x101a29;
    const r = (num >> 16) & 255;
    const g = (num >> 8) & 255;
    const b = num & 255;
    return "rgba(" + r + ", " + g + ", " + b + ", " + alpha + ")";
  }

  function resolveActiveGradientPalette(themeObj) {
    const preset = state.gradientPreset || "auto";
    if (preset === "auto") return themeObj;
    if (preset === "custom") {
      const cA = state.customColorA || "#101a29";
      const cB = state.customColorB || "#2e4558";
      return {
        gradient: [cA, cB, cB, cA],
        orbA: hexToRgba(cB, 0.34),
        orbB: "rgba(214, 187, 134, 0.15)"
      };
    }
    return GRADIENT_PRESETS[preset] || themeObj;
  }

  function showToast(msg, showUndo) {
    const el = document.getElementById("toastEl");
    const msgEl = document.getElementById("toastMsgText");
    const undoBtn = document.getElementById("toastUndoBtn");
    if (!el || !msgEl) return;
    msgEl.textContent = msg;
    if (undoBtn) undoBtn.classList.toggle("hidden-el", !showUndo);
    el.classList.add("visible");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.remove("visible");
    }, showUndo ? 5000 : 2400);
  }

  function preloadPhotos(done) {
    const keys = Object.keys(BUNDLED_PHOTOS);
    let left = keys.length;
    keys.forEach(function (k) {
      const img = new Image();
      img.onload = img.onerror = function () {
        if (img.complete && img.naturalWidth > 0) loadedImages[k] = img;
        left -= 1;
        if (left <= 0) done();
      };
      img.src = BUNDLED_PHOTOS[k];
    });
  }

  function drawBackdrop(ctx, w, h, themeObj, mode) {
    if (mode === "photo" && loadedImages[themeObj.id]) {
      const img = loadedImages[themeObj.id];
      const ir = img.width / img.height;
      const cr = w / h;
      let dw = w, dh = h, ox = 0, oy = 0;
      if (ir > cr) {
        dw = h * ir;
        ox = (w - dw) * 0.5;
      } else {
        dh = w / ir;
        oy = (h - dh) * 0.5;
      }
      ctx.drawImage(img, ox, oy, dw, dh);
    } else {
      const pal = resolveActiveGradientPalette(themeObj);
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, pal.gradient[0]);
      g.addColorStop(0.38, pal.gradient[1]);
      g.addColorStop(0.72, pal.gradient[2]);
      g.addColorStop(1, pal.gradient[3]);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);

      const o1 = ctx.createRadialGradient(w * 0.25, h * 0.28, 10, w * 0.25, h * 0.28, w * 0.52);
      o1.addColorStop(0, pal.orbA);
      o1.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = o1;
      ctx.fillRect(0, 0, w, h);

      const o2 = ctx.createRadialGradient(w * 0.78, h * 0.72, 10, w * 0.78, h * 0.72, w * 0.48);
      o2.addColorStop(0, pal.orbB);
      o2.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = o2;
      ctx.fillRect(0, 0, w, h);
    }
  }

  function sampleLuminance(themeObj, mode, surfaceType) {
    const lctx = lumBuffer.getContext("2d", { willReadFrequently: true });
    drawBackdrop(lctx, 320, 180, themeObj, mode);
    const y0 = surfaceType === "lockscreen" ? 88 : 42;
    try {
      const d = lctx.getImageData(56, y0, 208, 76).data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) {
        sum += (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
      }
      return sum / (d.length / 4);
    } catch (e) {
      return 0.24;
    }
  }

  function wrapLines(ctx, text, maxWidth) {
    if (!text) return [];
    const words = text.split(/\s+/).filter(Boolean);
    const lines = [];
    let cur = "";
    for (let i = 0; i < words.length; i++) {
      const cand = cur ? cur + " " + words[i] : words[i];
      if (ctx.measureText(cand).width > maxWidth && cur) {
        lines.push(cur);
        cur = words[i];
      } else {
        cur = cand;
      }
    }
    if (cur) lines.push(cur);
    return lines;
  }

  function drawMark3Emblem(ctx, centerX, topY, scale) {
    const s = 1.15 * scale;
    const ox = centerX - 18 * s;
    const oy = topY;
    ctx.save();
    ctx.strokeStyle = "rgba(214, 187, 134, 0.85)";
    ctx.lineWidth = 2.3 * s;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(ox + 18 * s, oy + 11.8 * s, 3.4 * s, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(ox + 3.8 * s, oy + 23.2 * s);
    ctx.bezierCurveTo(ox + 7.0 * s, oy + 23.2 * s, ox + 8.4 * s, oy + 18.8 * s, ox + 11.6 * s, oy + 18.8 * s);
    ctx.bezierCurveTo(ox + 14.8 * s, oy + 18.8 * s, ox + 15.4 * s, oy + 23.2 * s, ox + 18.0 * s, oy + 23.2 * s);
    ctx.bezierCurveTo(ox + 20.6 * s, oy + 23.2 * s, ox + 21.2 * s, oy + 18.8 * s, ox + 24.4 * s, oy + 18.8 * s);
    ctx.bezierCurveTo(ox + 27.6 * s, oy + 18.8 * s, ox + 29.0 * s, oy + 23.2 * s, ox + 32.2 * s, oy + 23.2 * s);
    ctx.stroke();
    ctx.restore();
  }

  function compositeCanvas(canvas, surfaceType) {
    const ctx = canvas.getContext("2d");
    const w = canvas.width;
    const h = canvas.height;
    const scale = w / 1920;
    const fontMult = Math.max(0.7, Math.min(1.4, (Number(state.fontScale) || 100) / 100));
    const verse = getCurrentVerse();
    const themeObj = getTheme(verse.theme);

    ctx.clearRect(0, 0, w, h);
    drawBackdrop(ctx, w, h, themeObj, state.visualMode);

    const meanLum = sampleLuminance(themeObj, state.visualMode, surfaceType);
    const boost = (Number(state.scrimBoost) || 0) / 100;
    const scrimAlpha = Math.max(0.42, Math.min(0.90, 0.54 + meanLum * 0.44 + boost));
    const centerY = surfaceType === "lockscreen" ? h * 0.65 : h * 0.475;

    const rad = ctx.createRadialGradient(w * 0.5, centerY, h * 0.04, w * 0.5, centerY, w * 0.56);
    rad.addColorStop(0, "rgba(7, 9, 13, " + scrimAlpha.toFixed(3) + ")");
    rad.addColorStop(0.62, "rgba(7, 9, 13, " + (scrimAlpha * 0.68).toFixed(3) + ")");
    rad.addColorStop(1, "rgba(5, 7, 10, " + Math.min(0.78, scrimAlpha * 0.85).toFixed(3) + ")");
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, w, h);

    const pat = ctx.createPattern(grainCanvas, "repeat");
    if (pat) {
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, w, h);
    }

    const maxW = w * 0.72;
    const hasAr = Boolean(verse.arabic && verse.arabic.trim());
    const hasEn = Boolean(verse.english && verse.english.trim());
    const showAr = hasAr && (state.scriptMode === "both" || state.scriptMode === "arabic" || !hasEn);
    const showEn = hasEn && (state.scriptMode === "both" || state.scriptMode === "english" || !hasAr);

    const longVerse = (verse.english || "").length > 135 || (verse.arabic || "").length > 120;
    const baseAr = surfaceType === "lockscreen" ? (longVerse ? 42 : 48) : (longVerse ? 48 : 56);
    const baseEn = surfaceType === "lockscreen" ? (longVerse ? 23 : 26) : (longVerse ? 26 : 30);
    const arSize = Math.round(baseAr * scale * fontMult);
    const enSize = Math.round(baseEn * scale * fontMult);
    const refSize = Math.max(10, Math.round(14.5 * scale * Math.sqrt(fontMult)));

    let arLines = [];
    let enLines = [];
    if (showAr) {
      ctx.font = "400 " + arSize + "px 'IndoPakQuran', 'Noto Naskh Arabic', serif";
      arLines = wrapLines(ctx, verse.arabic, maxW);
    }
    if (showEn) {
      ctx.font = "italic 400 " + enSize + "px Georgia, Cambria, 'Palatino Linotype', serif";
      enLines = wrapLines(ctx, "“" + verse.english + "”", maxW * 0.94);
    }

    const arLineH = arSize * 1.72;
    const enLineH = enSize * 1.56;
    const emblemH = 38 * scale;
    const midGap = (showAr && showEn) ? 22 * scale : 0;
    const refGap = 24 * scale;

    const totalH = emblemH + 16 * scale + (arLines.length * arLineH) + midGap + (enLines.length * enLineH) + refGap + refSize;
    let y = centerY - totalH * 0.5;

    drawMark3Emblem(ctx, w * 0.5, y, scale);
    y += emblemH + 16 * scale;

    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "top";

    if (showAr) {
      ctx.save();
      ctx.direction = "rtl";
      ctx.font = "400 " + arSize + "px 'IndoPakQuran', 'Noto Naskh Arabic', serif";
      ctx.fillStyle = "#FAF7F0";
      ctx.shadowColor = "rgba(0, 0, 0, 0.62)";
      ctx.shadowBlur = 20 * scale;
      ctx.shadowOffsetY = 3 * scale;
      for (let i = 0; i < arLines.length; i++) {
        ctx.fillText(arLines[i], w * 0.5, y);
        y += arLineH;
      }
      ctx.restore();
      y += midGap;
    }

    if (showEn) {
      ctx.save();
      ctx.direction = "ltr";
      ctx.font = "italic 400 " + enSize + "px Georgia, Cambria, 'Palatino Linotype', serif";
      ctx.fillStyle = "rgba(244, 241, 234, 0.94)";
      ctx.shadowColor = "rgba(0, 0, 0, 0.58)";
      ctx.shadowBlur = 16 * scale;
      ctx.shadowOffsetY = 2 * scale;
      for (let j = 0; j < enLines.length; j++) {
        ctx.fillText(enLines[j], w * 0.5, y);
        y += enLineH;
      }
      ctx.restore();
    }

    y += refGap * 0.7;
    ctx.direction = "ltr";
    ctx.font = "600 " + refSize + "px 'Segoe UI Variable', 'Segoe UI', system-ui, sans-serif";
    ctx.fillStyle = "rgba(214, 187, 134, 0.92)";
    const refLabel = verse.ayah ? (verse.surah + "  ·  " + verse.ayah) : verse.surah;
    ctx.fillText(refLabel.toUpperCase(), w * 0.5, y);
    ctx.restore();
  }

  function getRotationPool() {
    const all = getAllVerses();
    if (state.rotationMode === "set") {
      const setPool = all.filter(function (v) {
        return state.rotationSet.indexOf(v.id) !== -1;
      });
      if (setPool.length > 0) return setPool;
    }
    return all.filter(function (v) {
      return state.selectedThemes.indexOf(v.theme) !== -1;
    });
  }

  function rotateNextVerse() {
    const pool = getRotationPool();
    if (!pool.length) return;
    const idx = pool.findIndex(function (v) { return v.id === state.currentVerseId; });
    state.currentVerseId = pool[(idx + 1) % pool.length].id;
    lastRotationTs = Date.now();
  }

  function renderAll() {
    const fontMult = Math.max(0.7, Math.min(1.4, (Number(state.fontScale) || 100) / 100));
    document.documentElement.style.setProperty("--ss-scale", String(fontMult));

    const canvas = document.getElementById("mainCanvas");
    compositeCanvas(canvas, state.previewSurface);

    const verse = getCurrentVerse();
    const themeObj = getTheme(verse.theme);
    const refText = verse.ayah ? (verse.surah + " · " + verse.ayah) : verse.surah;

    document.getElementById("captionSurahText").textContent = refText;
    document.getElementById("captionThemeText").textContent = "· " + themeObj.name;

    const isSaved = state.favorites.indexOf(verse.id) !== -1;
    const favBtn = document.getElementById("stageFavBtn");
    favBtn.textContent = isSaved ? "★ Saved" : "☆ Save";
    favBtn.classList.toggle("saved", isSaved);

    const inRot = state.rotationSet.indexOf(verse.id) !== -1;
    const rotBtn = document.getElementById("stageRotBtn");
    rotBtn.textContent = inRot ? "↻ In Set" : "↻ Rotate";
    rotBtn.classList.toggle("saved", inRot);

    // OS Chrome Layer
    const deskLayer = document.getElementById("desktopChrome");
    const lockLayer = document.getElementById("lockChrome");
    if (!state.showOsChrome) {
      deskLayer.classList.add("hidden");
      lockLayer.classList.add("hidden");
    } else if (state.previewSurface === "lockscreen") {
      deskLayer.classList.add("hidden");
      lockLayer.classList.remove("hidden");
    } else {
      deskLayer.classList.remove("hidden");
      lockLayer.classList.add("hidden");
    }

    document.getElementById("surfDesktopBtn").classList.toggle("active", state.previewSurface === "desktop");
    document.getElementById("surfLockBtn").classList.toggle("active", state.previewSurface === "lockscreen");
    document.getElementById("osChromeToggle").checked = !!state.showOsChrome;

    // Nav Tabs
    document.getElementById("navStudioBtn").classList.toggle("active", state.tab === "studio");
    document.getElementById("navAyatBtn").classList.toggle("active", state.tab === "ayat");
    document.getElementById("navSetupBtn").classList.toggle("active", state.tab === "setup");

    document.getElementById("panelStudio").classList.toggle("hidden-el", state.tab !== "studio");
    document.getElementById("panelAyat").classList.toggle("hidden-el", state.tab !== "ayat");
    document.getElementById("panelSetup").classList.toggle("hidden-el", state.tab !== "setup");

    // Rotation Mode Switch (Themes vs Selected Set)
    const setLen = state.rotationSet.length;
    document.getElementById("rotModeSetBtn").textContent = "Selected (" + setLen + ")";
    document.querySelectorAll("[data-rmode]").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-rmode") === state.rotationMode);
    });
    document.getElementById("themesGrid").classList.toggle("hidden-el", state.rotationMode === "set");
    const sumBox = document.getElementById("rotSetSummaryBox");
    sumBox.classList.toggle("hidden-el", state.rotationMode !== "set");
    document.getElementById("rotSetSummaryLabel").textContent =
      setLen === 0 ? "No ayat selected yet" : (setLen + " ayat in rotation");

    // Backdrop & Gradient Swatch Bar
    document.querySelectorAll("[data-vmode]").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-vmode") === state.visualMode);
    });
    document.getElementById("gradColorBar").classList.toggle("hidden-el", state.visualMode !== "gradient");
    document.querySelectorAll("[data-gpreset]").forEach(function (sw) {
      sw.classList.toggle("active", sw.getAttribute("data-gpreset") === state.gradientPreset);
    });
    document.getElementById("gradCustomColorA").value = state.customColorA || "#101a29";
    document.getElementById("gradCustomColorB").value = state.customColorB || "#2e4558";

    // Script, Font Size & Dimming
    document.querySelectorAll("[data-smode]").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-smode") === state.scriptMode);
    });
    document.getElementById("fontScaleSlider").value = String(state.fontScale || 100);
    document.getElementById("fontScaleReadout").textContent = (state.fontScale || 100) + "%";
    document.getElementById("scrimSlider").value = String(state.scrimBoost);

    // Customizable Frequency Controls
    document.querySelectorAll(".schedule-sel").forEach(function (s) { s.value = state.schedule; });
    document.querySelectorAll(".freq-val-input").forEach(function (inp) { inp.value = String(state.customIntervalVal || 30); });
    document.querySelectorAll(".freq-unit-sel").forEach(function (sel) { sel.value = state.customIntervalUnit || "min"; });
    document.querySelectorAll(".daily-time-input").forEach(function (inp) { inp.value = state.dailyTime || "06:00"; });

    const isCustomFreq = state.schedule === "custom";
    const isDailyFreq = state.schedule === "morning";
    document.getElementById("studioCustomIntervalRow").classList.toggle("hidden-el", !isCustomFreq);
    document.getElementById("setupCustomIntervalRow").classList.toggle("hidden-el", !isCustomFreq);
    document.getElementById("studioDailyTimeRow").classList.toggle("hidden-el", !isDailyFreq);
    document.getElementById("setupDailyTimeRow").classList.toggle("hidden-el", !isDailyFreq);

    document.querySelectorAll(".idle-sel").forEach(function (s) { s.value = String(state.idleMinutes); });

    document.getElementById("chkDesktopSync").checked = !!state.surfaces.desktop;
    document.getElementById("chkLockSync").checked = !!state.surfaces.lockScreen;
    document.getElementById("chkStartupSync").checked = !!state.surfaces.startup;

    renderThemePills();
    renderAyatPanel();
    syncScreenSaverDOM();
  }

  function renderThemePills() {
    const grid = document.getElementById("themesGrid");
    grid.innerHTML = "";
    THEMES.forEach(function (t) {
      const active = state.selectedThemes.indexOf(t.id) !== -1;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "theme-pill" + (active ? " active" : "");
      btn.innerHTML = "<span>" + t.name + "</span><span class=\"theme-dot\"></span>";
      btn.addEventListener("click", function () {
        const idx = state.selectedThemes.indexOf(t.id);
        if (idx !== -1) {
          if (state.selectedThemes.length <= 1) {
            showToast("Keep at least one theme selected.");
            return;
          }
          state.selectedThemes.splice(idx, 1);
          if (getCurrentVerse().theme === t.id) rotateNextVerse();
        } else {
          state.selectedThemes.push(t.id);
          const firstMatch = getAllVerses().find(function (v) { return v.theme === t.id; });
          if (firstMatch) state.currentVerseId = firstMatch.id;
        }
        saveState();
        renderAll();
      });
      grid.appendChild(btn);
    });
  }

  function toggleRotationSetItem(id) {
    const idx = state.rotationSet.indexOf(id);
    if (idx !== -1) {
      state.rotationSet.splice(idx, 1);
    } else {
      state.rotationSet.push(id);
    }
    saveState();
    renderAll();
  }

  function renderAyatPanel() {
    const all = getAllVerses();
    document.getElementById("ayatCountLabel").textContent = all.length + " Ayat";
    document.getElementById("customAyahComposer").classList.toggle("hidden-el", !state.composerOpen);
    document.getElementById("saveCustomAyahBtn").textContent = state.editingVerseId ? "Save Changes" : "Add & Apply";

    const searchIn = document.getElementById("ayahSearchInput");
    if (searchIn.value !== state.searchQuery) {
      searchIn.value = state.searchQuery;
    }
    document.getElementById("clearSearchBtn").classList.toggle("hidden-el", !state.searchQuery);

    const filterContainer = document.getElementById("vaultFilters");
    const chips = [
      { id: "all", label: "All" },
      { id: "rotation", label: "Rotation (" + state.rotationSet.length + ")" },
      { id: "saved", label: "Saved" }
    ];
    if (state.customVerses.length > 0) {
      chips.push({ id: "custom", label: "Yours (" + state.customVerses.length + ")" });
    }
    THEMES.forEach(function (t) { chips.push({ id: t.id, label: t.name }); });

    filterContainer.innerHTML = "";
    chips.forEach(function (c) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "f-chip" + (state.vaultFilter === c.id ? " active" : "");
      b.textContent = c.label;
      b.addEventListener("click", function () {
        state.vaultFilter = c.id;
        saveState();
        renderAyatPanel();
      });
      filterContainer.appendChild(b);
    });

    document.getElementById("clearRotSetBtn").classList.toggle(
      "hidden-el",
      !(state.vaultFilter === "rotation" && state.rotationSet.length > 0)
    );

    const q = (state.searchQuery || "").trim().toLowerCase();

    const filtered = all.filter(function (v) {
      if (state.vaultFilter === "rotation" && state.rotationSet.indexOf(v.id) === -1) return false;
      if (state.vaultFilter === "saved" && state.favorites.indexOf(v.id) === -1) return false;
      if (state.vaultFilter === "custom" && !v.custom) return false;
      if (
        state.vaultFilter !== "all" &&
        state.vaultFilter !== "rotation" &&
        state.vaultFilter !== "saved" &&
        state.vaultFilter !== "custom" &&
        v.theme !== state.vaultFilter
      ) {
        return false;
      }
      if (!q) return true;
      const hay = [v.surah, v.ayah, v.english, v.arabic, v.theme].join(" ").toLowerCase();
      return hay.indexOf(q) !== -1;
    });

    const list = document.getElementById("ayatList");
    list.innerHTML = "";
    if (!filtered.length) {
      const empty = document.createElement("div");
      empty.style.fontSize = "12.5px";
      empty.style.color = "var(--text-soft)";
      empty.style.padding = "10px 2px";
      empty.textContent = q
        ? "No ayat matching “" + state.searchQuery + "”."
        : (state.vaultFilter === "rotation"
            ? "Rotation set is empty — tap ↻ on any ayah to add it."
            : "No ayat in this filter yet.");
      list.appendChild(empty);
      return;
    }

    filtered.forEach(function (v) {
      const card = document.createElement("div");
      const isCur = v.id === state.currentVerseId;
      const isFav = state.favorites.indexOf(v.id) !== -1;
      const inRot = state.rotationSet.indexOf(v.id) !== -1;
      const refLabel = v.ayah ? (v.surah + " · " + v.ayah) : v.surah;
      card.className = "ayah-card" + (isCur ? " active" : "");

      const editSvg = "<svg width=\"12\" height=\"12\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M12 20h9\"></path><path d=\"M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z\"></path></svg>";
      const trashSvg = "<svg width=\"12\" height=\"12\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><polyline points=\"3 6 5 6 21 6\"></polyline><path d=\"M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2\"></path></svg>";

      const headRight =
        "<div class=\"ayah-card-actions\">" +
          "<button type=\"button\" class=\"mini-icon-btn\" data-edit=\"" + v.id + "\" title=\"Edit ayah\">" + editSvg + "</button>" +
          "<button type=\"button\" class=\"mini-icon-btn danger-hover\" data-del=\"" + v.id + "\" title=\"Delete ayah\">" + trashSvg + "</button>" +
          "<button type=\"button\" class=\"mini-icon-btn" + (inRot ? " in-rot" : "") + "\" data-rot=\"" + v.id + "\" title=\"Toggle in rotation set\">" + (inRot ? "↻ Set" : "↻") + "</button>" +
          "<button type=\"button\" class=\"mini-icon-btn" + (isFav ? " saved" : "") + "\" data-fav=\"" + v.id + "\" title=\"Save\">" + (isFav ? "★" : "☆") + "</button>" +
        "</div>";

      card.innerHTML =
        "<div class=\"ayah-head\">" +
          "<span>" + escapeHtml(refLabel) + " · " + getTheme(v.theme).name + "</span>" +
          headRight +
        "</div>" +
        (v.arabic ? "<div class=\"ayah-ar\">" + escapeHtml(v.arabic) + "</div>" : "") +
        (v.english ? "<div class=\"ayah-en\">“" + escapeHtml(v.english) + "”</div>" : "");

      card.addEventListener("click", function (ev) {
        const editBtn = ev.target.closest("[data-edit]");
        if (editBtn) {
          ev.stopPropagation();
          startEditAyah(v.id);
          return;
        }
        const delBtn = ev.target.closest("[data-del]");
        if (delBtn) {
          ev.stopPropagation();
          deleteAyah(v.id);
          return;
        }
        const rotBtn = ev.target.closest("[data-rot]");
        if (rotBtn) {
          ev.stopPropagation();
          toggleRotationSetItem(v.id);
          return;
        }
        const favBtn = ev.target.closest("[data-fav]");
        if (favBtn) {
          ev.stopPropagation();
          toggleFavorite(v.id);
          return;
        }
        state.currentVerseId = v.id;
        if (state.rotationMode === "themes" && state.selectedThemes.indexOf(v.theme) === -1) {
          state.selectedThemes.push(v.theme);
        }
        saveState();
        renderAll();
      });

      list.appendChild(card);
    });
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function resetComposerForm() {
    state.editingVerseId = null;
    document.getElementById("customRefInput").value = "";
    document.getElementById("customThemeSelect").value = "peace";
    document.getElementById("customArabicInput").value = "";
    document.getElementById("customEnglishInput").value = "";
  }

  function startEditAyah(id) {
    const target = getAllVerses().find(function (v) { return v.id === id; });
    if (!target) return;
    state.editingVerseId = target.id;
    state.composerOpen = true;
    document.getElementById("customRefInput").value = target.ayah ? (target.surah + " · " + target.ayah) : target.surah;
    document.getElementById("customThemeSelect").value = target.theme || "peace";
    document.getElementById("customArabicInput").value = target.arabic || "";
    document.getElementById("customEnglishInput").value = target.english || "";
    saveState();
    renderAyatPanel();
    const comp = document.getElementById("customAyahComposer");
    if (comp && comp.scrollIntoView) {
      comp.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    document.getElementById("customEnglishInput").focus();
  }

  function saveComposerAyah() {
    const rawRef = document.getElementById("customRefInput").value.trim();
    const theme = document.getElementById("customThemeSelect").value || "peace";
    const arabic = document.getElementById("customArabicInput").value.trim();
    const english = document.getElementById("customEnglishInput").value.trim();

    if (!arabic && !english) {
      showToast("Enter Arabic text or an English translation.");
      return;
    }

    let surah = "Custom Ayah";
    let ayah = "";
    if (rawRef) {
      if (rawRef.indexOf("·") !== -1) {
        const parts = rawRef.split("·");
        surah = parts[0].trim() || "Quran";
        ayah = parts.slice(1).join("·").trim();
      } else {
        surah = rawRef;
      }
    }

    if (state.editingVerseId) {
      const editId = state.editingVerseId;
      const customIdx = state.customVerses.findIndex(function (v) { return v.id === editId; });
      if (customIdx !== -1) {
        state.customVerses[customIdx] = Object.assign({}, state.customVerses[customIdx], {
          theme: theme, surah: surah, ayah: ayah, arabic: arabic, english: english
        });
      } else {
        if (!state.verseEdits) state.verseEdits = {};
        state.verseEdits[editId] = {
          theme: theme, surah: surah, ayah: ayah, arabic: arabic, english: english
        };
      }
      state.currentVerseId = editId;
      state.composerOpen = false;
      resetComposerForm();
      saveState();
      renderAll();
      showToast("Updated ayah.");
      return;
    }

    const newVerse = {
      id: "custom_" + Date.now(),
      theme: theme,
      surah: surah,
      ayah: ayah,
      arabic: arabic,
      english: english,
      custom: true
    };

    state.customVerses.unshift(newVerse);
    state.rotationSet.push(newVerse.id);
    state.currentVerseId = newVerse.id;
    if (state.selectedThemes.indexOf(theme) === -1) {
      state.selectedThemes.push(theme);
    }
    state.composerOpen = false;
    resetComposerForm();

    saveState();
    renderAll();
    showToast("Added custom ayah and synced across screens.");
  }

  function deleteAyah(id) {
    const all = getAllVerses();
    if (all.length <= 1) {
      showToast("Keep at least one ayah in your collection.");
      return;
    }
    const target = all.find(function (v) { return v.id === id; });
    if (!target) return;

    lastDeletedSnapshot = {
      verse: Object.assign({}, target),
      wasCustom: !!target.custom,
      customIndex: state.customVerses.findIndex(function (v) { return v.id === id; }),
      wasFav: state.favorites.indexOf(id) !== -1,
      wasRot: state.rotationSet.indexOf(id) !== -1,
      wasCurrent: state.currentVerseId === id
    };

    if (target.custom) {
      state.customVerses = state.customVerses.filter(function (v) { return v.id !== id; });
    } else {
      if (state.deletedVerseIds.indexOf(id) === -1) {
        state.deletedVerseIds.push(id);
      }
    }

    state.favorites = state.favorites.filter(function (fid) { return fid !== id; });
    state.rotationSet = state.rotationSet.filter(function (rid) { return rid !== id; });

    if (state.editingVerseId === id) {
      state.composerOpen = false;
      resetComposerForm();
    }

    const remaining = getAllVerses();
    if (state.currentVerseId === id && remaining.length > 0) {
      state.currentVerseId = remaining[0].id;
    }
    if (state.vaultFilter === "custom" && state.customVerses.length === 0) {
      state.vaultFilter = "all";
    }

    saveState();
    renderAll();
    showToast("Ayah deleted.", true);
  }

  function undoLastDelete() {
    if (!lastDeletedSnapshot) return;
    const snap = lastDeletedSnapshot;
    lastDeletedSnapshot = null;

    if (snap.wasCustom) {
      const pos = snap.customIndex >= 0 ? snap.customIndex : 0;
      state.customVerses.splice(pos, 0, snap.verse);
    } else {
      state.deletedVerseIds = state.deletedVerseIds.filter(function (id) { return id !== snap.verse.id; });
    }

    if (snap.wasFav && state.favorites.indexOf(snap.verse.id) === -1) {
      state.favorites.push(snap.verse.id);
    }
    if (snap.wasRot && state.rotationSet.indexOf(snap.verse.id) === -1) {
      state.rotationSet.push(snap.verse.id);
    }
    if (snap.wasCurrent) {
      state.currentVerseId = snap.verse.id;
    }

    saveState();
    renderAll();
    showToast("Restored ayah.");
  }

  function toggleFavorite(id) {
    const idx = state.favorites.indexOf(id);
    if (idx !== -1) state.favorites.splice(idx, 1);
    else state.favorites.push(id);
    saveState();
    renderAll();
  }

  function syncScreenSaverDOM() {
    const verse = getCurrentVerse();
    const themeObj = getTheme(verse.theme);
    const bg = document.getElementById("ssBg");
    if (state.visualMode === "photo" && BUNDLED_PHOTOS[themeObj.id]) {
      bg.style.backgroundImage = "url('" + BUNDLED_PHOTOS[themeObj.id] + "')";
    } else {
      const pal = resolveActiveGradientPalette(themeObj);
      bg.style.backgroundImage =
        "radial-gradient(circle at 25% 28%, " + pal.orbA + ", transparent 50%), " +
        "radial-gradient(circle at 75% 72%, " + pal.orbB + ", transparent 50%), " +
        "linear-gradient(135deg, " + pal.gradient.join(", ") + ")";
    }

    const hasAr = Boolean(verse.arabic && verse.arabic.trim());
    const hasEn = Boolean(verse.english && verse.english.trim());
    const showAr = hasAr && (state.scriptMode === "both" || state.scriptMode === "arabic" || !hasEn);
    const showEn = hasEn && (state.scriptMode === "both" || state.scriptMode === "english" || !hasAr);

    const ssAr = document.getElementById("ssArabic");
    const ssEn = document.getElementById("ssEnglish");
    ssAr.textContent = verse.arabic || "";
    ssEn.textContent = verse.english ? ("“" + verse.english + "”") : "";
    ssAr.classList.toggle("hidden-el", !showAr);
    ssEn.classList.toggle("hidden-el", !showEn);
    document.getElementById("ssRef").textContent = verse.ayah ? (verse.surah + "  ·  " + verse.ayah) : verse.surah;
  }

  function startSaverMotes() {
    const c = document.getElementById("ssMotesCanvas");
    const pctx = c.getContext("2d");
    c.width = window.innerWidth || 1280;
    c.height = window.innerHeight || 720;

    const motes = [];
    for (let i = 0; i < 24; i++) {
      motes.push({
        x: Math.random() * c.width,
        y: Math.random() * c.height,
        r: 1.0 + Math.random() * 2.0,
        vy: -0.14 - Math.random() * 0.2,
        vx: (Math.random() - 0.5) * 0.15,
        p: Math.random() * Math.PI * 2
      });
    }

    if (moteAnimId) cancelAnimationFrame(moteAnimId);
    function frame() {
      if (!saverActive) return;
      pctx.clearRect(0, 0, c.width, c.height);
      for (let i = 0; i < motes.length; i++) {
        const m = motes[i];
        m.x += m.vx;
        m.y += m.vy;
        m.p += 0.014;
        if (m.y < -8) m.y = c.height + 8;
        if (m.x < -8) m.x = c.width + 8;
        if (m.x > c.width + 8) m.x = -8;
        const a = 0.11 + (Math.sin(m.p) + 1) * 0.15;
        pctx.beginPath();
        pctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
        pctx.fillStyle = "rgba(226, 204, 159, " + a.toFixed(3) + ")";
        pctx.fill();
      }
      moteAnimId = requestAnimationFrame(frame);
    }
    moteAnimId = requestAnimationFrame(frame);
  }

  function openScreenSaver(fromClick) {
    if (saverActive) return;
    saverActive = true;
    saverAnchorMouse = null;
    syncScreenSaverDOM();
    document.getElementById("screensaverOverlay").classList.add("active");
    startSaverMotes();
    if (fromClick && document.documentElement.requestFullscreen) {
      try { document.documentElement.requestFullscreen().catch(function () {}); } catch (e) {}
    }
  }

  function closeScreenSaver() {
    if (!saverActive) return;
    saverActive = false;
    lastActivityTs = Date.now();
    if (moteAnimId) {
      cancelAnimationFrame(moteAnimId);
      moteAnimId = null;
    }
    document.getElementById("screensaverOverlay").classList.remove("active");
    if (document.fullscreenElement && document.exitFullscreen) {
      try { document.exitFullscreen().catch(function () {}); } catch (e) {}
    }
  }

  function exportCurrentSurfacePng() {
    const out = document.createElement("canvas");
    out.width = 1920;
    out.height = 1080;
    compositeCanvas(out, state.previewSurface);
    const v = getCurrentVerse();
    const a = document.createElement("a");
    a.download = "sukun_" + state.previewSurface + "_" + v.id + ".png";
    a.href = out.toDataURL("image/png");
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    showToast("Saved 1920×1080 PNG.");
  }

  function getActiveIntervalMs() {
    if (state.schedule === "hourly") return 3600 * 1000;
    if (state.schedule === "four_hours") return 4 * 3600 * 1000;
    if (state.schedule === "custom") {
      const val = Math.max(1, Number(state.customIntervalVal) || 30);
      const unit = state.customIntervalUnit || "min";
      const mult = unit === "sec" ? 1000 : unit === "hr" ? 3600000 : unit === "day" ? 86400000 : 60000;
      return val * mult;
    }
    return 0;
  }

  function tickClockAndIdle() {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    const hhmm = hh + ":" + mm;
    document.getElementById("lockTimeText").textContent = hhmm;
    document.getElementById("lockDateText").textContent = now.toLocaleDateString("en-US", {
      weekday: "long", month: "long", day: "numeric"
    });
    document.getElementById("trayTimeText").textContent = now.toLocaleTimeString("en-US", {
      hour: "numeric", minute: "2-digit"
    });

    // Live Scheduled Rotation Check (Interval or Daily Time)
    const intervalMs = getActiveIntervalMs();
    if (intervalMs > 0 && (Date.now() - lastRotationTs >= intervalMs)) {
      rotateNextVerse();
      saveState();
      renderAll();
    } else if (state.schedule === "morning") {
      const dayKey = now.getFullYear() + "-" + (now.getMonth() + 1) + "-" + now.getDate() + " " + (state.dailyTime || "06:00");
      if (hhmm === (state.dailyTime || "06:00") && lastDailyRotatedKey !== dayKey) {
        lastDailyRotatedKey = dayKey;
        rotateNextVerse();
        saveState();
        renderAll();
      }
    }

    const mins = Number(state.idleMinutes);
    if (mins > 0 && !saverActive && (Date.now() - lastActivityTs >= mins * 60 * 1000)) {
      openScreenSaver(false);
    }
  }

  function bindUI() {
    document.getElementById("navStudioBtn").addEventListener("click", function () {
      state.tab = "studio"; saveState(); renderAll();
    });
    document.getElementById("navAyatBtn").addEventListener("click", function () {
      state.tab = "ayat"; saveState(); renderAll();
    });
    document.getElementById("navSetupBtn").addEventListener("click", function () {
      state.tab = "setup"; saveState(); renderAll();
    });

    document.getElementById("nextVerseBtn").addEventListener("click", function () {
      rotateNextVerse(); saveState(); renderAll();
    });

    document.getElementById("openSaverBtn").addEventListener("click", function (ev) {
      ev.stopPropagation();
      setTimeout(function () { openScreenSaver(true); }, 40);
    });

    document.getElementById("surfDesktopBtn").addEventListener("click", function () {
      state.previewSurface = "desktop"; saveState(); renderAll();
    });
    document.getElementById("surfLockBtn").addEventListener("click", function () {
      state.previewSurface = "lockscreen"; saveState(); renderAll();
    });

    document.getElementById("osChromeToggle").addEventListener("change", function (ev) {
      state.showOsChrome = ev.target.checked; saveState(); renderAll();
    });

    document.getElementById("exportPngBtn").addEventListener("click", exportCurrentSurfacePng);

    document.getElementById("stageFavBtn").addEventListener("click", function () {
      toggleFavorite(getCurrentVerse().id);
    });

    document.getElementById("stageRotBtn").addEventListener("click", function () {
      toggleRotationSetItem(getCurrentVerse().id);
    });

    // Rotation Mode (Themes vs Selected Set)
    document.querySelectorAll("[data-rmode]").forEach(function (b) {
      b.addEventListener("click", function () {
        const mode = b.getAttribute("data-rmode");
        state.rotationMode = mode;
        if (mode === "set" && state.rotationSet.length > 0 && state.rotationSet.indexOf(state.currentVerseId) === -1) {
          state.currentVerseId = state.rotationSet[0];
        }
        saveState();
        renderAll();
      });
    });

    document.getElementById("editRotSetBtn").addEventListener("click", function () {
      state.tab = "ayat";
      state.vaultFilter = state.rotationSet.length > 0 ? "rotation" : "all";
      saveState();
      renderAll();
    });

    document.getElementById("clearRotSetBtn").addEventListener("click", function () {
      state.rotationSet = [];
      state.vaultFilter = "all";
      saveState();
      renderAll();
      showToast("Cleared rotation set.");
    });

    // Backdrop & Gradient Colors
    document.querySelectorAll("[data-vmode]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.visualMode = b.getAttribute("data-vmode"); saveState(); renderAll();
      });
    });

    document.querySelectorAll("[data-gpreset]").forEach(function (sw) {
      sw.addEventListener("click", function () {
        state.gradientPreset = sw.getAttribute("data-gpreset");
        saveState();
        renderAll();
      });
    });

    document.getElementById("gradCustomColorA").addEventListener("input", function (ev) {
      state.customColorA = ev.target.value;
      state.gradientPreset = "custom";
      saveState();
      renderAll();
    });

    document.getElementById("gradCustomColorB").addEventListener("input", function (ev) {
      state.customColorB = ev.target.value;
      state.gradientPreset = "custom";
      saveState();
      renderAll();
    });

    // Script, Font Size & Dimming
    document.querySelectorAll("[data-smode]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.scriptMode = b.getAttribute("data-smode"); saveState(); renderAll();
      });
    });

    document.getElementById("fontScaleSlider").addEventListener("input", function (ev) {
      state.fontScale = Number(ev.target.value) || 100;
      saveState();
      renderAll();
    });

    document.getElementById("scrimSlider").addEventListener("input", function (ev) {
      state.scrimBoost = Number(ev.target.value); saveState(); renderAll();
    });

    // Customizable Frequency & Idle
    document.querySelectorAll(".schedule-sel").forEach(function (sel) {
      sel.addEventListener("change", function (ev) {
        state.schedule = ev.target.value;
        lastRotationTs = Date.now();
        saveState();
        renderAll();
      });
    });

    document.querySelectorAll(".freq-val-input").forEach(function (inp) {
      inp.addEventListener("input", function (ev) {
        const v = Math.max(1, Math.min(999, Number(ev.target.value) || 1));
        state.customIntervalVal = v;
        lastRotationTs = Date.now();
        saveState();
        document.querySelectorAll(".freq-val-input").forEach(function (other) {
          if (other !== ev.target) other.value = String(v);
        });
      });
    });

    document.querySelectorAll(".freq-unit-sel").forEach(function (sel) {
      sel.addEventListener("change", function (ev) {
        state.customIntervalUnit = ev.target.value;
        lastRotationTs = Date.now();
        saveState();
        renderAll();
      });
    });

    document.querySelectorAll(".daily-time-input").forEach(function (inp) {
      inp.addEventListener("change", function (ev) {
        state.dailyTime = ev.target.value || "06:00";
        saveState();
        renderAll();
      });
    });

    document.querySelectorAll(".idle-sel").forEach(function (sel) {
      sel.addEventListener("change", function (ev) {
        state.idleMinutes = Number(ev.target.value);
        lastActivityTs = Date.now();
        saveState();
        renderAll();
        if (state.idleMinutes === 0.1667) {
          showToast("10s preview armed — keep mouse still.");
        }
      });
    });

    document.getElementById("chkDesktopSync").addEventListener("change", function (ev) {
      state.surfaces.desktop = ev.target.checked; saveState();
    });
    document.getElementById("chkLockSync").addEventListener("change", function (ev) {
      state.surfaces.lockScreen = ev.target.checked; saveState();
    });
    document.getElementById("chkStartupSync").addEventListener("change", function (ev) {
      state.surfaces.startup = ev.target.checked; saveState();
    });

    // Search Ayat Input & Clear
    document.getElementById("ayahSearchInput").addEventListener("input", function (ev) {
      state.searchQuery = ev.target.value;
      document.getElementById("clearSearchBtn").classList.toggle("hidden-el", !state.searchQuery);
      renderAyatPanel();
    });

    document.getElementById("clearSearchBtn").addEventListener("click", function () {
      state.searchQuery = "";
      document.getElementById("ayahSearchInput").value = "";
      renderAyatPanel();
    });

    // Custom / Edit Ayah Composer & Undo Toast
    document.getElementById("toggleComposerBtn").addEventListener("click", function () {
      if (state.composerOpen && state.editingVerseId) {
        resetComposerForm();
      } else {
        state.composerOpen = !state.composerOpen;
        if (state.composerOpen) resetComposerForm();
      }
      saveState();
      renderAyatPanel();
    });

    document.getElementById("cancelCustomAyahBtn").addEventListener("click", function () {
      state.composerOpen = false;
      resetComposerForm();
      saveState();
      renderAyatPanel();
    });

    document.getElementById("saveCustomAyahBtn").addEventListener("click", saveComposerAyah);
    document.getElementById("toastUndoBtn").addEventListener("click", undoLastDelete);

    // Instant Screen Saver Wake Dismissal
    window.addEventListener("mousemove", function (ev) {
      if (saverActive) {
        if (!saverAnchorMouse) {
          saverAnchorMouse = { x: ev.clientX, y: ev.clientY };
          return;
        }
        if (Math.hypot(ev.clientX - saverAnchorMouse.x, ev.clientY - saverAnchorMouse.y) > 10) {
          closeScreenSaver();
        }
      } else {
        lastActivityTs = Date.now();
      }
    });

    window.addEventListener("keydown", function (ev) {
      if (saverActive) {
        ev.preventDefault();
        closeScreenSaver();
      } else {
        lastActivityTs = Date.now();
      }
    });

    window.addEventListener("mousedown", function () {
      if (saverActive) closeScreenSaver();
      else lastActivityTs = Date.now();
    });

    window.addEventListener("touchstart", function () {
      if (saverActive) closeScreenSaver();
      else lastActivityTs = Date.now();
    }, { passive: true });
  }

  bindUI();
  preloadPhotos(function () {
    renderAll();
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () { renderAll(); });
    }
  });
  tickClockAndIdle();
  setInterval(tickClockAndIdle, 1000);
})();
