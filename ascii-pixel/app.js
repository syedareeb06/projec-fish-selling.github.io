/**
 * app.js — Interactive Studio + Recipient Viewer controller for ASCII Studio.
 */
(function () {
  "use strict";

  const Engine = window.AsciiEngine;
  const Codec = window.AsciiCodec;

  const $ = (id) => document.getElementById(id);

  // Elements
  const canvas = $("asciiCanvas");
  const canvasFrame = $("canvasFrame");
  const dropZone = $("dropZone");
  const fileInput = $("fileInput");
  const sourceVideo = $("sourceVideo");
  const sourceBadge = $("sourceBadge");
  const gridStats = $("gridStats");
  const btnVideoToggle = $("btnVideoToggle");
  const videoToggleIcon = $("videoToggleIcon");
  const videoToggleLabel = $("videoToggleLabel");

  // Controls
  const charsetChips = $("charsetChips");
  const customTextWrap = $("customTextWrap");
  const customTextInput = $("customTextInput");
  const colorModeRow = $("colorModeRow");
  const chkInvert = $("chkInvert");
  const chkGlow = $("chkGlow");
  const rngCols = $("rngCols");
  const rngBrightness = $("rngBrightness");
  const rngContrast = $("rngContrast");
  const rngGamma = $("rngGamma");
  const valCols = $("valCols");
  const valBrightness = $("valBrightness");
  const valContrast = $("valContrast");
  const valGamma = $("valGamma");
  const selReveal = $("selReveal");
  const inputNote = $("inputNote");
  const inputFrom = $("inputFrom");

  // Viewer elements
  const viewerBar = $("viewerBar");
  const viewerMessageOverlay = $("viewerMessageOverlay");
  const viewerNoteText = $("viewerNoteText");
  const viewerFromText = $("viewerFromText");

  // Modal elements
  const shareModal = $("shareModal");
  const shareUrlInput = $("shareUrlInput");
  const shareSizePill = $("shareSizePill");
  const chkCompactShare = $("chkCompactShare");
  const shareHint = $("shareHint");
  const btnNativeShare = $("btnNativeShare");
  const toastRegion = $("toastRegion");

  // Default state
  const DEFAULT_TUNE = {
    cols: 120,
    brightness: 0,
    contrast: 1.25,
    gamma: 1.0,
    invert: false,
    glow: true,
  };

  const state = {
    mode: "studio", // "studio" | "viewer"
    sourceType: "demo", // "demo" | "image" | "video"
    sourceEl: null,
    sourceW: 0,
    sourceH: 0,
    sourceLabel: "Demo Eye",
    videoUrl: null,
    videoRaf: null,
    revealRaf: null,
    currentFrame: null,
    latestShareUrl: "",
    settings: {
      charset: "classic",
      customText: "LOVE ",
      colorMode: "mono",
      cols: 120,
      brightness: 0,
      contrast: 1.25,
      gamma: 1.0,
      invert: false,
      glow: true,
      reveal: "scan",
      note: "",
      from: "",
    },
  };

  // ---------- Toast ----------

  function showToast(message, type = "") {
    const el = document.createElement("div");
    el.className = "toast" + (type ? " " + type : "");
    el.textContent = message;
    toastRegion.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transform = "translateY(-6px)";
      el.style.transition = "opacity 0.2s ease, transform 0.2s ease";
      setTimeout(() => el.remove(), 220);
    }, 2600);
  }

  // ---------- Animations ----------

  function stopReveal() {
    if (state.revealRaf) {
      cancelAnimationFrame(state.revealRaf);
      state.revealRaf = null;
    }
    canvas.classList.remove("anim-zoom");
  }

  function stopVideoLoop() {
    if (state.videoRaf) {
      cancelAnimationFrame(state.videoRaf);
      state.videoRaf = null;
    }
  }

  function getRenderOptions(extra = {}) {
    return {
      colorMode: state.settings.colorMode,
      glow: state.settings.glow,
      note: state.settings.note,
      from: state.settings.from,
      ...extra,
    };
  }

  function playReveal(frame) {
    if (!frame) return;
    stopReveal();

    const mode = state.settings.reveal || "none";
    const opts = getRenderOptions({ includeCaption: false });

    if (mode === "none" || state.sourceType === "video") {
      Engine.renderFrameToCanvas(canvas, frame, opts, 1, "none");
      return;
    }

    if (mode === "zoom") {
      Engine.renderFrameToCanvas(canvas, frame, opts, 1, "none");
      void canvas.offsetWidth; // trigger reflow
      canvas.classList.add("anim-zoom");
      return;
    }

    const duration = mode === "type" ? 1900 : 1200;
    const start = performance.now();

    function step(now) {
      const rawT = Math.min(1, (now - start) / duration);
      // Smooth cubic ease-out
      const t = 1 - Math.pow(1 - rawT, 2.3);
      Engine.renderFrameToCanvas(canvas, frame, opts, t, mode);
      if (rawT < 1) {
        state.revealRaf = requestAnimationFrame(step);
      } else {
        state.revealRaf = null;
      }
    }

    state.revealRaf = requestAnimationFrame(step);
  }

  function updateStats(frame) {
    if (!frame) {
      gridStats.textContent = "—";
      return;
    }
    gridStats.textContent = `${frame.cols} × ${frame.rows} chars`;
  }

  function updateViewerCaption() {
    const hasNote = Boolean(state.settings.note.trim() || state.settings.from.trim());
    if (state.mode === "viewer" && hasNote) {
      viewerNoteText.textContent = state.settings.note.trim();
      viewerFromText.textContent = state.settings.from.trim()
        ? `— ${state.settings.from.trim()}`
        : "";
      viewerNoteText.hidden = !state.settings.note.trim();
      viewerFromText.hidden = !state.settings.from.trim();
      viewerMessageOverlay.hidden = false;
    } else {
      viewerMessageOverlay.hidden = true;
    }
  }

  function applyPaletteFrameBg() {
    const palette = Engine.PALETTES[state.settings.colorMode] || Engine.PALETTES.mono;
    canvasFrame.style.background = palette.bg;
  }

  // ---------- Conversion ----------

  function computeAndRender(withReveal = false) {
    if (!state.sourceEl || !state.sourceW || !state.sourceH) return;
    applyPaletteFrameBg();

    const frame = Engine.convertSourceToAscii(
      state.sourceEl,
      state.sourceW,
      state.sourceH,
      state.settings
    );
    if (!frame) return;

    state.currentFrame = frame;
    updateStats(frame);

    if (withReveal) {
      playReveal(frame);
    } else {
      stopReveal();
      Engine.renderFrameToCanvas(canvas, frame, getRenderOptions(), 1, "none");
    }
  }

  let videoLastTime = 0;
  function startVideoLoop() {
    stopVideoLoop();
    const tick = (now) => {
      if (state.sourceType !== "video") return;
      if (!sourceVideo.paused && !sourceVideo.ended && sourceVideo.readyState >= 2) {
        if (now - videoLastTime >= 42) {
          videoLastTime = now;
          state.sourceW = sourceVideo.videoWidth;
          state.sourceH = sourceVideo.videoHeight;
          computeAndRender(false);
        }
      }
      state.videoRaf = requestAnimationFrame(tick);
    };
    state.videoRaf = requestAnimationFrame(tick);
  }

  function loadDemoEye() {
    stopVideoLoop();
    if (state.videoUrl) {
      URL.revokeObjectURL(state.videoUrl);
      state.videoUrl = null;
    }
    sourceVideo.pause();
    sourceVideo.removeAttribute("src");
    btnVideoToggle.hidden = true;

    const demoCanvas = Engine.createDemoEyeCanvas();
    state.sourceType = "demo";
    state.sourceEl = demoCanvas;
    state.sourceW = demoCanvas.width;
    state.sourceH = demoCanvas.height;
    state.sourceLabel = "Demo Eye";
    sourceBadge.textContent = "Demo Eye";

    computeAndRender(true);
  }

  function handleFile(file) {
    if (!file) return;
    const isVideo = file.type.startsWith("video/");
    const isImage = file.type.startsWith("image/");

    if (!isVideo && !isImage) {
      showToast("Please upload an image or video file.", "error");
      return;
    }

    stopVideoLoop();
    if (state.videoUrl) {
      URL.revokeObjectURL(state.videoUrl);
      state.videoUrl = null;
    }

    const label = file.name.length > 22 ? file.name.slice(0, 19) + "…" : file.name;
    state.sourceLabel = label;
    sourceBadge.textContent = label;

    if (isImage) {
      btnVideoToggle.hidden = true;
      sourceVideo.pause();
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        state.sourceType = "image";
        state.sourceEl = img;
        state.sourceW = img.naturalWidth || img.width;
        state.sourceH = img.naturalHeight || img.height;
        computeAndRender(true);
        showToast("Image converted to ASCII art!", "success");
        URL.revokeObjectURL(url);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        showToast("Could not read that image.", "error");
      };
      img.src = url;
    } else {
      const url = URL.createObjectURL(file);
      state.videoUrl = url;
      sourceVideo.src = url;
      sourceVideo.loop = true;
      sourceVideo.muted = true;
      sourceVideo.onloadeddata = () => {
        state.sourceType = "video";
        state.sourceEl = sourceVideo;
        state.sourceW = sourceVideo.videoWidth;
        state.sourceH = sourceVideo.videoHeight;
        btnVideoToggle.hidden = false;
        updateVideoToggleUI(true);
        sourceVideo.play().catch(() => {});
        startVideoLoop();
        showToast("Video playing in ASCII — pause anytime to copy or share!", "success");
      };
      sourceVideo.onerror = () => {
        showToast("Could not play that video format.", "error");
      };
    }
  }

  function updateVideoToggleUI(isPlaying) {
    videoToggleLabel.textContent = isPlaying ? "Pause" : "Play";
    videoToggleIcon.innerHTML = isPlaying
      ? '<rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>'
      : '<polygon points="6,4 20,12 6,20"/>';
  }

  // ---------- High-DPI Export Canvas Helper ----------

  function buildExportCanvas() {
    const frame = state.currentFrame;
    if (!frame) return null;
    const off = document.createElement("canvas");
    const fontScale = frame.cols <= 90 ? 18 : frame.cols <= 140 ? 14 : 11;
    Engine.renderFrameToCanvas(
      off,
      frame,
      getRenderOptions({ exportScale: fontScale, includeCaption: true }),
      1,
      "none"
    );
    return off;
  }

  async function copyImageToClipboard() {
    const off = buildExportCanvas();
    if (!off) return;

    try {
      const blob = await new Promise((resolve) => off.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("Blob failed");

      if (navigator.clipboard && window.ClipboardItem) {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        showToast("Image copied to clipboard! Paste it anywhere.", "success");
      } else {
        throw new Error("Clipboard image API unavailable");
      }
    } catch (_err) {
      // Graceful fallback: download PNG so the user still gets the image immediately
      downloadPng(off);
      showToast("Clipboard blocked — downloaded PNG instead!", "success");
    }
  }

  async function copyTextToClipboard() {
    const frame = state.currentFrame;
    if (!frame) return;
    const text = frame.lines.join("\n");
    try {
      await navigator.clipboard.writeText(text);
      showToast("ASCII text copied!", "success");
    } catch (_err) {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      showToast("ASCII text copied!", "success");
    }
  }

  function downloadPng(existingCanvas = null) {
    const off = existingCanvas || buildExportCanvas();
    if (!off) return;
    const link = document.createElement("a");
    link.download = `ascii-art-${Date.now()}.png`;
    link.href = off.toDataURL("image/png");
    link.click();
    if (!existingCanvas) showToast("High-res PNG saved!", "success");
  }

  function downloadHtmlCard() {
    const frame = state.currentFrame;
    if (!frame) return;
    const html = Engine.buildStandaloneCardHtml(frame, getRenderOptions());
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.download = `ascii-card-${Date.now()}.html`;
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("Standalone HTML card saved — share it anywhere!", "success");
  }

  // ---------- Share Link Generation ----------

  async function generateShareLink() {
    if (!state.currentFrame) return;

    const compact = chkCompactShare.checked;
    let frameToEncode = state.currentFrame;

    // For compact shareable links (safe for WhatsApp/Instagram), re-sample at balanced resolution
    if (compact && state.sourceEl && state.sourceW && state.sourceH) {
      const maxCols = state.settings.colorMode === "rgb" ? 68 : 96;
      if (state.settings.cols > maxCols) {
        frameToEncode = Engine.convertSourceToAscii(
          state.sourceEl,
          state.sourceW,
          state.sourceH,
          { ...state.settings, cols: maxCols }
        );
      }
    }

    shareSizePill.textContent = "Generating…";
    shareSizePill.className = "pill";

    const token = await Codec.encodePayload(frameToEncode, state.settings);
    const base = window.location.href.split("#")[0];
    const url = `${base}#s=${token}`;
    state.latestShareUrl = url;
    shareUrlInput.value = url;

    const kb = (url.length / 1024).toFixed(1);
    if (url.length <= 6500) {
      shareSizePill.textContent = `Ready · ${kb} KB (${frameToEncode.cols}×${frameToEncode.rows})`;
      shareSizePill.className = "pill";
      shareHint.innerHTML =
        'Compressed privately inside the link hash (<code>#s=...</code>). Works on GitHub Pages with zero server!';
    } else if (url.length <= 24000) {
      shareSizePill.textContent = `Medium · ${kb} KB (${frameToEncode.cols}×${frameToEncode.rows})`;
      shareSizePill.className = "pill warn";
      shareHint.innerHTML =
        'Works great in browsers &amp; Telegram. Tip: switch to <strong>Mono</strong> or enable <strong>Shorten link</strong> for shorter WhatsApp/IG links.';
    } else {
      shareSizePill.textContent = `Large · ${kb} KB`;
      shareSizePill.className = "pill warn";
      shareHint.innerHTML =
        'This link is quite long for some chat apps. Try <strong>Mono</strong>, enable <strong>Shorten link</strong>, or send the <strong>HTML Card</strong> file directly!';
    }

    btnNativeShare.hidden = !navigator.share;
  }

  async function openShareModal() {
    shareModal.hidden = false;
    await generateShareLink();
  }

  function closeShareModal() {
    shareModal.hidden = true;
  }

  async function copyShareUrl() {
    if (!state.latestShareUrl) return;
    try {
      await navigator.clipboard.writeText(state.latestShareUrl);
      showToast("Shareable link copied!", "success");
    } catch (_err) {
      shareUrlInput.select();
      document.execCommand("copy");
      showToast("Shareable link copied!", "success");
    }
  }

  // ---------- Recipient Viewer Mode ----------

  function enterViewerMode(decoded) {
    state.mode = "viewer";
    document.body.classList.remove("mode-studio");
    document.body.classList.add("mode-viewer");
    viewerBar.hidden = false;

    state.currentFrame = decoded.frame;
    state.settings.colorMode = decoded.options.colorMode || "mono";
    state.settings.glow = Boolean(decoded.options.glow);
    state.settings.reveal = decoded.options.reveal || "scan";
    state.settings.note = decoded.options.note || "";
    state.settings.from = decoded.options.from || "";

    applyPaletteFrameBg();
    updateViewerCaption();
    updateStats(decoded.frame);
    playReveal(decoded.frame);
  }

  function exitViewerMode() {
    state.mode = "studio";
    document.body.classList.remove("mode-viewer");
    document.body.classList.add("mode-studio");
    viewerBar.hidden = true;
    viewerMessageOverlay.hidden = true;

    if (window.location.hash) {
      history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    syncControlsToState();
    loadDemoEye();
  }

  function syncControlsToState() {
    rngCols.value = state.settings.cols;
    valCols.textContent = String(state.settings.cols);
    rngBrightness.value = state.settings.brightness;
    valBrightness.textContent = String(state.settings.brightness);
    rngContrast.value = state.settings.contrast;
    valContrast.textContent = Number(state.settings.contrast).toFixed(2);
    rngGamma.value = state.settings.gamma;
    valGamma.textContent = Number(state.settings.gamma).toFixed(2);
    chkInvert.checked = state.settings.invert;
    chkGlow.checked = state.settings.glow;
    selReveal.value = state.settings.reveal;
    inputNote.value = state.settings.note;
    inputFrom.value = state.settings.from;

    charsetChips.querySelectorAll(".chip").forEach((b) => {
      b.classList.toggle("active", b.dataset.charset === state.settings.charset);
    });
    colorModeRow.querySelectorAll(".swatch").forEach((b) => {
      b.classList.toggle("active", b.dataset.color === state.settings.colorMode);
    });
    customTextWrap.hidden = state.settings.charset !== "custom";
  }

  // ---------- Event Binding ----------

  function bindEvents() {
    // File upload
    fileInput.addEventListener("change", (e) => {
      if (e.target.files && e.target.files[0]) {
        handleFile(e.target.files[0]);
      }
      fileInput.value = "";
    });

    // Drag & drop
    let dragCounter = 0;
    dropZone.addEventListener("dragenter", (e) => {
      e.preventDefault();
      dragCounter++;
      dropZone.classList.add("is-dragover");
    });
    dropZone.addEventListener("dragover", (e) => {
      e.preventDefault();
    });
    dropZone.addEventListener("dragleave", () => {
      dragCounter--;
      if (dragCounter <= 0) {
        dragCounter = 0;
        dropZone.classList.remove("is-dragover");
      }
    });
    dropZone.addEventListener("drop", (e) => {
      e.preventDefault();
      dragCounter = 0;
      dropZone.classList.remove("is-dragover");
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
        handleFile(e.dataTransfer.files[0]);
      }
    });

    // Charset chips
    charsetChips.addEventListener("click", (e) => {
      const btn = e.target.closest(".chip");
      if (!btn) return;
      state.settings.charset = btn.dataset.charset;
      charsetChips.querySelectorAll(".chip").forEach((b) => b.classList.toggle("active", b === btn));
      customTextWrap.hidden = state.settings.charset !== "custom";
      computeAndRender(false);
    });

    customTextInput.addEventListener("input", () => {
      state.settings.customText = customTextInput.value;
      computeAndRender(false);
    });

    // Color mode swatches
    colorModeRow.addEventListener("click", (e) => {
      const btn = e.target.closest(".swatch");
      if (!btn) return;
      state.settings.colorMode = btn.dataset.color;
      colorModeRow.querySelectorAll(".swatch").forEach((b) => b.classList.toggle("active", b === btn));
      computeAndRender(false);
    });

    // Toggles & sliders
    chkInvert.addEventListener("change", () => {
      state.settings.invert = chkInvert.checked;
      computeAndRender(false);
    });

    chkGlow.addEventListener("change", () => {
      state.settings.glow = chkGlow.checked;
      computeAndRender(false);
    });

    rngCols.addEventListener("input", () => {
      state.settings.cols = Number(rngCols.value);
      valCols.textContent = rngCols.value;
      computeAndRender(false);
    });

    rngBrightness.addEventListener("input", () => {
      state.settings.brightness = Number(rngBrightness.value);
      valBrightness.textContent = rngBrightness.value;
      computeAndRender(false);
    });

    rngContrast.addEventListener("input", () => {
      state.settings.contrast = Number(rngContrast.value);
      valContrast.textContent = Number(rngContrast.value).toFixed(2);
      computeAndRender(false);
    });

    rngGamma.addEventListener("input", () => {
      state.settings.gamma = Number(rngGamma.value);
      valGamma.textContent = Number(rngGamma.value).toFixed(2);
      computeAndRender(false);
    });

    selReveal.addEventListener("change", () => {
      state.settings.reveal = selReveal.value;
      if (state.currentFrame) playReveal(state.currentFrame);
    });

    inputNote.addEventListener("input", () => {
      state.settings.note = inputNote.value;
    });

    inputFrom.addEventListener("input", () => {
      state.settings.from = inputFrom.value;
    });

    $("btnResetTune").addEventListener("click", () => {
      Object.assign(state.settings, DEFAULT_TUNE);
      syncControlsToState();
      computeAndRender(false);
      showToast("Fine tuning reset.");
    });

    // Topbar & Dock actions
    $("btnResetDemo").addEventListener("click", loadDemoEye);
    $("btnFullscreen").addEventListener("click", toggleFullscreen);
    $("btnReplayReveal").addEventListener("click", () => {
      if (state.currentFrame) playReveal(state.currentFrame);
    });
    btnVideoToggle.addEventListener("click", () => {
      if (sourceVideo.paused) {
        sourceVideo.play().catch(() => {});
        updateVideoToggleUI(true);
      } else {
        sourceVideo.pause();
        updateVideoToggleUI(false);
      }
    });

    // Copy / Download / Share
    $("btnCopyImage").addEventListener("click", copyImageToClipboard);
    $("btnCopyImageDock").addEventListener("click", copyImageToClipboard);
    $("btnCopyText").addEventListener("click", copyTextToClipboard);
    $("btnCopyTextDock").addEventListener("click", copyTextToClipboard);
    $("btnDownloadPng").addEventListener("click", () => downloadPng());
    $("btnDownloadHtml").addEventListener("click", downloadHtmlCard);

    $("btnShareTop").addEventListener("click", openShareModal);
    $("btnShareMain").addEventListener("click", openShareModal);
    $("btnCloseShare").addEventListener("click", closeShareModal);
    shareModal.addEventListener("click", (e) => {
      if (e.target === shareModal) closeShareModal();
    });
    chkCompactShare.addEventListener("change", generateShareLink);
    $("btnCopyShareUrl").addEventListener("click", copyShareUrl);
    $("btnOpenPreviewLink").addEventListener("click", () => {
      if (state.latestShareUrl) {
        window.open(state.latestShareUrl, "_blank", "noopener");
      }
    });
    $("btnDownloadCardModal").addEventListener("click", downloadHtmlCard);
    btnNativeShare.addEventListener("click", async () => {
      if (!navigator.share || !state.latestShareUrl) return;
      try {
        await navigator.share({
          title: state.settings.note || "ASCII Art For You",
          text: state.settings.note || "Open this link to see something made for you ✨",
          url: state.latestShareUrl,
        });
      } catch (_err) {
        // User cancelled share sheet
      }
    });

    // Viewer mode actions
    $("btnViewerReplay").addEventListener("click", () => {
      if (state.currentFrame) playReveal(state.currentFrame);
    });
    $("btnViewerCopy").addEventListener("click", copyImageToClipboard);
    $("btnViewerDownload").addEventListener("click", () => downloadPng());
    $("btnCreateOwn").addEventListener("click", exitViewerMode);

    // Keyboard shortcuts
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !shareModal.hidden) {
        closeShareModal();
      } else if (
        (e.key === "f" || e.key === "F") &&
        document.activeElement.tagName !== "INPUT" &&
        document.activeElement.tagName !== "TEXTAREA" &&
        shareModal.hidden
      ) {
        toggleFullscreen();
      }
    });

    // React to hash navigation (e.g. clicking a link on the same tab)
    window.addEventListener("hashchange", checkHashAndBoot);
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      canvasFrame.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  // ---------- Boot / Hydration ----------

  async function checkHashAndBoot() {
    const hash = window.location.hash || "";
    if (hash.startsWith("#s=")) {
      const token = hash.slice(3);
      try {
        const decoded = await Codec.decodePayload(token);
        if (decoded) {
          enterViewerMode(decoded);
          return;
        }
      } catch (err) {
        console.warn("Failed to decode share link:", err);
        showToast("This share link appears incomplete or corrupted.", "error");
      }
    }

    if (state.mode !== "studio") {
      exitViewerMode();
      return;
    }

    syncControlsToState();
    loadDemoEye();
  }

  bindEvents();
  checkHashAndBoot();
})();
