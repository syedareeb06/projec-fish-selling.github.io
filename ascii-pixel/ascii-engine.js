/**
 * ascii-engine.js — High-precision image/video to ASCII conversion engine,
 * procedural eye demo generator, high-DPI canvas renderer, and standalone HTML card exporter.
 *
 * Brightness-to-ASCII mapping directly inspired by tech_avishek_'s eye.py:
 *   ASCII_CHARS = " .:-=+*%@"
 *   index = Math.floor((brightness / 255) * (chars.length - 1))
 */
(function (global) {
  "use strict";

  const CHARSETS = {
    classic: " .:-=+*%@",
    detailed: " .'`^\",:;Il!i><~+_-?][}{1)(|\\/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$",
    digits: " .1234567890",
    blocks: " ░▒▓█",
    hearts: " .·♡♥❤",
  };

  const PALETTES = {
    mono: { fg: "#f5f5f7", glow: "rgba(255, 255, 255, 0.35)", bg: "#000000" },
    rgb: { fg: "#f5f5f7", glow: "rgba(255, 255, 255, 0.22)", bg: "#000000" },
    rose: { fg: "#ffb3c1", glow: "rgba(255, 117, 143, 0.42)", bg: "#040103" },
    cyan: { fg: "#bae6fd", glow: "rgba(56, 189, 248, 0.38)", bg: "#010407" },
    amber: { fg: "#fde68a", glow: "rgba(251, 191, 36, 0.38)", bg: "#050301" },
    matrix: { fg: "#6ee7b7", glow: "rgba(16, 185, 129, 0.42)", bg: "#010603" },
  };

  const MONO_FONT = '"JetBrains Mono", "Courier New", Consolas, monospace';

  // Offscreen sampling canvas reused across frames
  const sampleCanvas = document.createElement("canvas");
  const sampleCtx = sampleCanvas.getContext("2d", { willReadFrequently: true });

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function resolveCharset(settings) {
    if (settings.charset === "custom") {
      const cleaned = (settings.customText || "LOVE ").replace(/\r|\n/g, "");
      return cleaned.length > 0 ? cleaned : "LOVE ";
    }
    return CHARSETS[settings.charset] || CHARSETS.classic;
  }

  /**
   * Convert an image/video/canvas source into an ASCII frame object.
   * Aspect ratio correction (~0.52) accounts for monospace glyphs being ~2× taller than wide.
   */
  function convertSourceToAscii(source, srcWidth, srcHeight, settings) {
    if (!source || !srcWidth || !srcHeight) return null;

    const cols = clamp(Math.round(Number(settings.cols) || 120), 24, 240);
    const charAspect = 0.52;
    const rows = clamp(
      Math.round((srcHeight / srcWidth) * cols * charAspect),
      12,
      160
    );

    if (sampleCanvas.width !== cols || sampleCanvas.height !== rows) {
      sampleCanvas.width = cols;
      sampleCanvas.height = rows;
    }

    sampleCtx.clearRect(0, 0, cols, rows);
    sampleCtx.drawImage(source, 0, 0, cols, rows);
    const imgData = sampleCtx.getImageData(0, 0, cols, rows).data;

    const chars = resolveCharset(settings);
    const isCustom = settings.charset === "custom";
    const brightnessShift = Number(settings.brightness) || 0;
    const contrast = Number(settings.contrast) || 1;
    const gamma = Number(settings.gamma) || 1;
    const invert = Boolean(settings.invert);
    const wantRgb = settings.colorMode === "rgb";

    const lines = new Array(rows);
    const colors = wantRgb ? new Array(rows) : null;
    let customCursor = 0;

    for (let y = 0; y < rows; y++) {
      let line = "";
      const rowColors = wantRgb ? new Array(cols) : null;

      for (let x = 0; x < cols; x++) {
        const i = (y * cols + x) * 4;
        const r = imgData[i];
        const g = imgData[i + 1];
        const b = imgData[i + 2];

        // Perceptual luminance
        let lum = 0.299 * r + 0.587 * g + 0.114 * b;

        // Brightness & contrast
        lum = (lum - 128) * contrast + 128 + brightnessShift;
        lum = clamp(lum, 0, 255);

        // Gamma
        if (gamma !== 1) {
          lum = Math.pow(lum / 255, 1 / gamma) * 255;
        }

        if (invert) {
          lum = 255 - lum;
        }

        let ch;
        if (isCustom) {
          // Gate repeating custom text by brightness so silhouettes stay crisp
          if (lum < 32) {
            ch = " ";
          } else {
            ch = chars[customCursor % chars.length];
            customCursor++;
          }
        } else {
          const idx = Math.floor((lum / 255) * (chars.length - 1));
          ch = chars[clamp(idx, 0, chars.length - 1)];
        }

        line += ch;

        if (wantRgb) {
          // Slightly lift color luminance so colored glyphs pop on pure black
          const boost = lum < 24 ? 0 : Math.min(1.25, 0.72 + lum / 340);
          rowColors[x] = [
            clamp(Math.round(r * boost), 0, 255),
            clamp(Math.round(g * boost), 0, 255),
            clamp(Math.round(b * boost), 0, 255),
          ];
        }
      }

      lines[y] = line;
      if (wantRgb) colors[y] = rowColors;
    }

    return { cols, rows, lines, colors };
  }

  /**
   * Render an ASCII frame onto a target canvas with crisp DPR scaling,
   * optional phosphor glow, and optional reveal progress (0..1).
   */
  function renderFrameToCanvas(canvas, frame, options, revealProgress = 1, revealMode = "none") {
    if (!frame || !frame.lines || !frame.lines.length) return;

    const palette = PALETTES[options.colorMode] || PALETTES.mono;
    const cols = frame.cols;
    const rows = frame.rows;

    // Choose crisp base font size so exported PNGs look ultra-sharp
    const fontSize = options.exportScale
      ? options.exportScale
      : clamp(Math.floor(1180 / Math.max(cols * 0.62, 1)), 7, 16);
    const cellW = fontSize * 0.62;
    const cellH = fontSize * 1.18;
    const padX = Math.round(fontSize * 1.6);
    const padY = Math.round(fontSize * 1.5);
    const footerH =
      options.includeCaption && (options.note || options.from)
        ? Math.round(fontSize * 5.2)
        : 0;

    const targetW = Math.ceil(cols * cellW + padX * 2);
    const targetH = Math.ceil(rows * cellH + padY * 2 + footerH);

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext("2d");
    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, targetW, targetH);

    ctx.font = `600 ${fontSize}px ${MONO_FONT}`;
    ctx.textBaseline = "top";

    const useGlow = Boolean(options.glow);
    if (useGlow) {
      ctx.shadowColor = palette.glow;
      ctx.shadowBlur = Math.max(2, fontSize * 0.55);
    } else {
      ctx.shadowBlur = 0;
    }

    const isRgb = options.colorMode === "rgb" && frame.colors;
    const totalChars = rows * cols;
    const visibleRows =
      revealMode === "scan" ? Math.ceil(rows * revealProgress) : rows;
    const maxCharIdx =
      revealMode === "type" ? Math.floor(totalChars * revealProgress) : totalChars;

    if (!isRgb) {
      ctx.fillStyle = palette.fg;
      for (let r = 0; r < visibleRows; r++) {
        const line = frame.lines[r];
        const y = padY + r * cellH;
        if (revealMode === "type") {
          const rowStart = r * cols;
          if (rowStart >= maxCharIdx) break;
          const sliceLen = Math.min(line.length, maxCharIdx - rowStart);
          ctx.fillText(line.slice(0, sliceLen), padX, y);
        } else {
          ctx.fillText(line, padX, y);
        }
      }
      // Subtle scanline cursor during reveal
      if (revealMode === "scan" && revealProgress < 1) {
        const scanY = padY + visibleRows * cellH;
        const grad = ctx.createLinearGradient(0, scanY - cellH * 2, 0, scanY + 2);
        grad.addColorStop(0, "rgba(255,255,255,0)");
        grad.addColorStop(1, "rgba(255,255,255,0.45)");
        ctx.shadowBlur = 0;
        ctx.fillStyle = grad;
        ctx.fillRect(padX, Math.max(padY, scanY - cellH * 2), targetW - padX * 2, cellH * 2);
      }
    } else {
      for (let r = 0; r < visibleRows; r++) {
        const line = frame.lines[r];
        const rowColors = frame.colors[r];
        const y = padY + r * cellH;
        const rowStart = r * cols;
        if (revealMode === "type" && rowStart >= maxCharIdx) break;
        const colLimit =
          revealMode === "type"
            ? Math.min(line.length, maxCharIdx - rowStart)
            : line.length;

        for (let c = 0; c < colLimit; c++) {
          const ch = line[c];
          if (ch === " ") continue;
          const rgb = rowColors && rowColors[c] ? rowColors[c] : [245, 245, 247];
          ctx.fillStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
          if (useGlow) {
            ctx.shadowColor = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.45)`;
          }
          ctx.fillText(ch, padX + c * cellW, y);
        }
      }
    }

    // Optional caption footer (for PNG export / Copy Image)
    if (footerH > 0) {
      ctx.shadowBlur = 0;
      const centerX = targetW / 2;
      const lineY = padY + rows * cellH + Math.round(fontSize * 1.1);
      ctx.strokeStyle = "rgba(255,255,255,0.12)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padX, lineY);
      ctx.lineTo(targetW - padX, lineY);
      ctx.stroke();

      ctx.textAlign = "center";
      ctx.fillStyle = "rgba(244,244,246,0.92)";
      const noteSize = Math.max(14, Math.round(fontSize * 1.55));
      ctx.font = `500 ${noteSize}px "Inter", system-ui, sans-serif`;
      if (options.note) {
        ctx.fillText(options.note, centerX, lineY + Math.round(fontSize * 0.95), targetW - padX * 2);
      }
      if (options.from) {
        ctx.fillStyle = "rgba(180,180,196,0.8)";
        const fromSize = Math.max(11, Math.round(fontSize * 1.1));
        ctx.font = `500 ${fromSize}px ${MONO_FONT}`;
        ctx.fillText(
          `— ${options.from}`,
          centerX,
          lineY + Math.round(fontSize * (options.note ? 2.85 : 1.35))
        );
      }
      ctx.textAlign = "left";
    }
  }

  /**
   * Generate a crisp, high-contrast procedural human eye portrait canvas
   * so the app launches with the iconic eye-in-ASCII look from the reel!
   */
  function createDemoEyeCanvas() {
    const w = 960;
    const h = 540;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");

    // Deep dark vignette background
    ctx.fillStyle = "#08080a";
    ctx.fillRect(0, 0, w, h);

    // Subtle soft skin-tone lighting surrounding the eye
    const skinGrad = ctx.createRadialGradient(w * 0.52, h * 0.5, 90, w * 0.5, h * 0.52, 500);
    skinGrad.addColorStop(0, "#d8d0cc");
    skinGrad.addColorStop(0.42, "#8f8783");
    skinGrad.addColorStop(0.76, "#2c2827");
    skinGrad.addColorStop(1, "#050507");
    ctx.fillStyle = skinGrad;
    ctx.fillRect(0, 0, w, h);

    // Brow bone highlight
    const browLight = ctx.createRadialGradient(w * 0.5, h * 0.25, 20, w * 0.5, h * 0.26, 260);
    browLight.addColorStop(0, "rgba(255,248,242,0.55)");
    browLight.addColorStop(1, "rgba(255,248,242,0)");
    ctx.fillStyle = browLight;
    ctx.fillRect(0, 0, w, h);

    // Cheekbone / lower eyelid highlight
    const cheekLight = ctx.createRadialGradient(w * 0.52, h * 0.72, 10, w * 0.52, h * 0.76, 230);
    cheekLight.addColorStop(0, "rgba(250,242,236,0.42)");
    cheekLight.addColorStop(1, "rgba(250,242,236,0)");
    ctx.fillStyle = cheekLight;
    ctx.fillRect(0, 0, w, h);

    // Eyelid crease shadow
    ctx.save();
    ctx.strokeStyle = "rgba(18, 15, 16, 0.72)";
    ctx.lineWidth = 20;
    ctx.lineCap = "round";
    ctx.filter = "blur(10px)";
    ctx.beginPath();
    ctx.moveTo(w * 0.2, h * 0.42);
    ctx.bezierCurveTo(w * 0.36, h * 0.23, w * 0.66, h * 0.23, w * 0.83, h * 0.43);
    ctx.stroke();
    ctx.restore();

    // Eye socket outer soft shadow
    const cx = w * 0.5;
    const cy = h * 0.52;

    // Define almond eye clip path
    function traceEyePath(context) {
      context.beginPath();
      context.moveTo(w * 0.22, cy + 8);
      context.bezierCurveTo(w * 0.36, cy - 135, w * 0.67, cy - 128, w * 0.79, cy + 2);
      context.bezierCurveTo(w * 0.67, cy + 112, w * 0.36, cy + 118, w * 0.22, cy + 8);
      context.closePath();
    }

    // Sclera (bright white with soft edge shadows)
    ctx.save();
    traceEyePath(ctx);
    ctx.clip();

    const scleraGrad = ctx.createRadialGradient(cx + 12, cy + 6, 40, cx, cy, 290);
    scleraGrad.addColorStop(0, "#ffffff");
    scleraGrad.addColorStop(0.68, "#d7d4d2");
    scleraGrad.addColorStop(0.92, "#6c6767");
    scleraGrad.addColorStop(1, "#1e1b1b");
    ctx.fillStyle = scleraGrad;
    ctx.fillRect(w * 0.18, cy - 160, w * 0.66, 320);

    // Tear duct soft pink-gray shading on inner corner
    const duct = ctx.createRadialGradient(w * 0.24, cy + 8, 2, w * 0.24, cy + 8, 52);
    duct.addColorStop(0, "rgba(180,105,112,0.65)");
    duct.addColorStop(1, "rgba(180,105,112,0)");
    ctx.fillStyle = duct;
    ctx.fillRect(w * 0.18, cy - 50, 120, 120);

    // Iris
    const ix = cx + 6;
    const iy = cy - 4;
    const irisR = 112;

    const irisBase = ctx.createRadialGradient(ix, iy, irisR * 0.24, ix, iy, irisR);
    irisBase.addColorStop(0, "#0b0909");
    irisBase.addColorStop(0.42, "#59483b");
    irisBase.addColorStop(0.72, "#7e6854");
    irisBase.addColorStop(0.92, "#241d19");
    irisBase.addColorStop(1, "#090808");
    ctx.beginPath();
    ctx.arc(ix, iy, irisR, 0, Math.PI * 2);
    ctx.fillStyle = irisBase;
    ctx.fill();

    // Radial iris fibers (creates gorgeous ASCII texture!)
    ctx.save();
    ctx.translate(ix, iy);
    for (let a = 0; a < 96; a++) {
      const ang = (a / 96) * Math.PI * 2;
      const len = irisR * (0.68 + ((a * 37) % 100) / 360);
      const bright = a % 3 === 0 ? 225 : a % 2 === 0 ? 155 : 70;
      ctx.strokeStyle = `rgba(${bright},${Math.round(bright * 0.88)},${Math.round(bright * 0.72)},0.48)`;
      ctx.lineWidth = a % 5 === 0 ? 2.8 : 1.5;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * 38, Math.sin(ang) * 38);
      ctx.lineTo(Math.cos(ang) * len, Math.sin(ang) * len);
      ctx.stroke();
    }
    ctx.restore();

    // Limbal ring (crisp dark outer edge of iris)
    ctx.beginPath();
    ctx.arc(ix, iy, irisR, 0, Math.PI * 2);
    ctx.strokeStyle = "#080708";
    ctx.lineWidth = 10;
    ctx.stroke();

    // Deep pure black pupil
    ctx.beginPath();
    ctx.arc(ix, iy, 42, 0, Math.PI * 2);
    ctx.fillStyle = "#030304";
    ctx.fill();

    // Bright catchlight reflections (gives life to the eye!)
    ctx.beginPath();
    ctx.ellipse(ix - 34, iy - 34, 24, 16, -0.45, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255,255,255,0.98)";
    ctx.fill();

    ctx.beginPath();
    ctx.arc(ix + 34, iy + 28, 9, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.fill();

    // Soft upper eyelid shadow cast onto the sclera & iris
    const topShadow = ctx.createLinearGradient(0, cy - 110, 0, cy - 18);
    topShadow.addColorStop(0, "rgba(0,0,0,0.88)");
    topShadow.addColorStop(0.55, "rgba(0,0,0,0.42)");
    topShadow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = topShadow;
    ctx.fillRect(w * 0.18, cy - 140, w * 0.66, 150);

    ctx.restore();

    // Crisp dark upper lash line
    ctx.save();
    ctx.strokeStyle = "#060506";
    ctx.lineWidth = 15;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(w * 0.215, cy + 8);
    ctx.bezierCurveTo(w * 0.36, cy - 137, w * 0.67, cy - 130, w * 0.795, cy + 2);
    ctx.stroke();

    // Sweeping upper eyelashes
    const lashCount = 26;
    for (let i = 0; i < lashCount; i++) {
      const t = i / (lashCount - 1);
      // Cubic bezier position along upper lid
      const p0x = w * 0.24, p0y = cy - 4;
      const p1x = w * 0.36, p1y = cy - 132;
      const p2x = w * 0.66, p2y = cy - 125;
      const p3x = w * 0.785, p3y = cy - 2;
      const mt = 1 - t;
      const lx = mt * mt * mt * p0x + 3 * mt * mt * t * p1x + 3 * mt * t * t * p2x + t * t * t * p3x;
      const ly = mt * mt * mt * p0y + 3 * mt * mt * t * p1y + 3 * mt * t * t * p2y + t * t * t * p3y;

      const spread = (t - 0.32) * 1.45;
      const length = 42 + t * 44;
      const ex = lx + Math.sin(spread) * length;
      const ey = ly - Math.cos(spread * 0.55) * length * 0.92;
      const cpx = lx + Math.sin(spread) * length * 0.35;
      const cpy = ly - length * 0.38;

      ctx.strokeStyle = "#050405";
      ctx.lineWidth = 3.2 + t * 2.2;
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.quadraticCurveTo(cpx, cpy, ex, ey);
      ctx.stroke();
    }

    // Subtle lower lash line & tiny lashes
    ctx.strokeStyle = "rgba(18, 14, 15, 0.75)";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(w * 0.23, cy + 12);
    ctx.bezierCurveTo(w * 0.37, cy + 114, w * 0.67, cy + 110, w * 0.79, cy + 6);
    ctx.stroke();

    // Eyebrow arch (dark sweeping strokes above)
    ctx.strokeStyle = "rgba(14, 11, 12, 0.85)";
    for (let i = 0; i < 38; i++) {
      const t = i / 37;
      const bx = w * (0.14 + t * 0.73);
      const by = h * 0.165 - Math.sin(t * Math.PI * 0.92) * 34;
      ctx.lineWidth = 4 + (1 - Math.abs(t - 0.45)) * 5;
      ctx.beginPath();
      ctx.moveTo(bx, by + 18);
      ctx.quadraticCurveTo(bx + 12, by - 4, bx + 28, by - 12);
      ctx.stroke();
    }
    ctx.restore();

    return c;
  }

  /**
   * Generate a tiny standalone HTML greeting card file that can be downloaded
   * and opened anywhere — even offline or directly from WhatsApp/Telegram!
   */
  function buildStandaloneCardHtml(frame, options) {
    const palette = PALETTES[options.colorMode] || PALETTES.mono;
    const isRgb = options.colorMode === "rgb" && frame.colors;

    let artHtml = "";
    if (!isRgb) {
      artHtml = frame.lines
        .map((l) => l.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"))
        .join("\n");
    } else {
      artHtml = frame.lines
        .map((line, r) => {
          const rowColors = frame.colors[r] || [];
          let s = "";
          for (let c = 0; c < line.length; c++) {
            const ch = line[c];
            if (ch === " ") {
              s += " ";
              continue;
            }
            const esc = ch === "&" ? "&amp;" : ch === "<" ? "&lt;" : ch === ">" ? "&gt;" : ch;
            const rgb = rowColors[c] || [245, 245, 247];
            s += `<span style="color:rgb(${rgb[0]},${rgb[1]},${rgb[2]})">${esc}</span>`;
          }
          return s;
        })
        .join("\n");
    }

    const escText = (t) =>
      String(t || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

    const noteHtml = options.note
      ? `<p class="note">${escText(options.note)}</p>`
      : "";
    const fromHtml = options.from
      ? `<div class="from">— ${escText(options.from)}</div>`
      : "";

    const glowCss = options.glow ? `text-shadow: 0 0 8px ${palette.glow};` : "";

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${options.note ? escText(options.note.slice(0, 48)) : "ASCII Art For You"}</title>
<style>
  html, body { margin: 0; padding: 0; min-height: 100%; background: ${palette.bg}; color: ${palette.fg}; font-family: system-ui, -apple-system, sans-serif; display: grid; place-items: center; }
  .card { padding: 28px 20px; text-align: center; max-width: 100vw; box-sizing: border-box; }
  pre { margin: 0 auto; font-family: "Courier New", Consolas, monospace; font-weight: 700; font-size: clamp(3.5px, 1.05vw, 10.5px); line-height: 1.08; letter-spacing: 0.02em; display: inline-block; text-align: left; ${glowCss} animation: reveal 1.8s cubic-bezier(0.16, 1, 0.3, 1); }
  .note { margin: 22px auto 0; max-width: 640px; font-size: clamp(14px, 2vw, 18px); color: rgba(244,244,246,0.92); }
  .from { margin-top: 8px; font-family: "Courier New", monospace; font-size: 12px; color: rgba(190,190,205,0.75); }
  @keyframes reveal { from { opacity: 0; transform: scale(0.94); filter: brightness(0.3); } to { opacity: 1; transform: scale(1); filter: brightness(1); } }
</style>
</head>
<body>
  <div class="card">
    <pre>${artHtml}</pre>
    ${noteHtml}
    ${fromHtml}
  </div>
</body>
</html>`;
  }

  global.AsciiEngine = {
    CHARSETS,
    PALETTES,
    convertSourceToAscii,
    renderFrameToCanvas,
    createDemoEyeCanvas,
    buildStandaloneCardHtml,
  };
})(window);
