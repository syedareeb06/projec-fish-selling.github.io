/**
 * codec.js — Self-contained URL hash encoder / decoder for ASCII Studio.
 * Stores rendered ASCII lines, optional compact RGB colors (quantized to 12-bit hex),
 * visual styling, and an optional romantic dedication note right inside `#s=...`.
 * Zero backend required — works natively on GitHub Pages and offline!
 */
(function (global) {
  "use strict";

  const hasCompression =
    typeof CompressionStream !== "undefined" &&
    typeof DecompressionStream !== "undefined";

  function bytesToBase64Url(bytes) {
    let binary = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }

  function base64UrlToBytes(b64url) {
    let b64 = b64url.replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  async function deflateBytes(inputBytes) {
    const cs = new CompressionStream("deflate-raw");
    const writer = cs.writable.getWriter();
    writer.write(inputBytes);
    writer.close();
    const out = await new Response(cs.readable).arrayBuffer();
    return new Uint8Array(out);
  }

  async function inflateBytes(compressedBytes) {
    const ds = new DecompressionStream("deflate-raw");
    const writer = ds.writable.getWriter();
    writer.write(compressedBytes);
    writer.close();
    const out = await new Response(ds.readable).arrayBuffer();
    return new Uint8Array(out);
  }

  /**
   * Compact RGB packing: 12-bit color per non-space cell (4 bits R, G, B -> 2 bytes per cell?)
   * Better: 15-bit or 12-bit packed into a compact hex string (3 chars per non-space cell),
   * which deflate-raw compresses dramatically because adjacent pixels share similar colors!
   */
  function packColors12(lines, colors) {
    if (!colors || !colors.length) return "";
    let out = "";
    for (let r = 0; r < lines.length; r++) {
      const line = lines[r];
      const rowColors = colors[r];
      if (!rowColors) continue;
      for (let c = 0; c < line.length; c++) {
        if (line[c] === " ") continue;
        const rgb = rowColors[c];
        if (!rgb) {
          out += "fff";
          continue;
        }
        const rq = Math.min(15, Math.round(rgb[0] / 17));
        const gq = Math.min(15, Math.round(rgb[1] / 17));
        const bq = Math.min(15, Math.round(rgb[2] / 17));
        out += rq.toString(16) + gq.toString(16) + bq.toString(16);
      }
    }
    return out;
  }

  function unpackColors12(lines, packed) {
    if (!packed) return null;
    const colors = [];
    let idx = 0;
    for (let r = 0; r < lines.length; r++) {
      const line = lines[r];
      const row = new Array(line.length);
      for (let c = 0; c < line.length; c++) {
        if (line[c] === " ") {
          row[c] = null;
          continue;
        }
        if (idx + 2 < packed.length) {
          const rq = parseInt(packed[idx], 16) * 17;
          const gq = parseInt(packed[idx + 1], 16) * 17;
          const bq = parseInt(packed[idx + 2], 16) * 17;
          row[c] = [rq, gq, bq];
          idx += 3;
        } else {
          row[c] = [245, 245, 247];
        }
      }
      colors.push(row);
    }
    return colors;
  }

  async function encodePayload(frame, options) {
    const payload = {
      v: 1,
      cols: frame.cols,
      rows: frame.rows,
      lines: frame.lines,
      cm: options.colorMode || "mono",
      g: options.glow ? 1 : 0,
      rv: options.reveal || "scan",
      n: (options.note || "").trim(),
      f: (options.from || "").trim(),
    };

    if (options.colorMode === "rgb" && frame.colors) {
      payload.rgb = packColors12(frame.lines, frame.colors);
    }

    const json = JSON.stringify(payload);
    const rawBytes = new TextEncoder().encode(json);

    if (hasCompression) {
      try {
        const compressed = await deflateBytes(rawBytes);
        return "z." + bytesToBase64Url(compressed);
      } catch (_err) {
        // Fallback below
      }
    }
    return "j." + bytesToBase64Url(rawBytes);
  }

  async function decodePayload(token) {
    if (!token || typeof token !== "string") return null;
    const dot = token.indexOf(".");
    if (dot !== 1) return null;
    const mode = token[0];
    const body = token.slice(2);
    const bytes = base64UrlToBytes(body);
    let rawBytes = bytes;

    if (mode === "z") {
      if (!hasCompression) {
        throw new Error("This browser cannot decompress this link.");
      }
      rawBytes = await inflateBytes(bytes);
    } else if (mode !== "j") {
      return null;
    }

    const json = new TextDecoder().decode(rawBytes);
    const data = JSON.parse(json);
    if (!data || !Array.isArray(data.lines) || !data.lines.length) {
      return null;
    }

    const frame = {
      cols: Number(data.cols) || data.lines[0].length,
      rows: Number(data.rows) || data.lines.length,
      lines: data.lines,
      colors: data.rgb ? unpackColors12(data.lines, data.rgb) : null,
    };

    return {
      frame,
      options: {
        colorMode: data.cm || "mono",
        glow: Boolean(data.g),
        reveal: data.rv || "scan",
        note: data.n || "",
        from: data.f || "",
      },
    };
  }

  global.AsciiCodec = {
    encodePayload,
    decodePayload,
    hasCompression,
  };
})(window);
