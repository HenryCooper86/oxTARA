// oxTARA — zero-dependency deterministic PNG encoder & architecture diagram rasterizer.
//
// Produces a standards-compliant RGB24 PNG using uncompressed zlib stored blocks
// (RFC 1950 + RFC 1951) and IEEE CRC-32 / Adler-32 checksums so `.docx` exports carry
// a valid PNG fallback image alongside the vector SVG (`asvg:svgBlip`) identically in
// Node unit tests, desktop Tauri, and browser runtimes with zero third-party packages.
import type { DiagramModel } from "./architecture-diagram";

const PNG_SIG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let s1 = 1;
  let s2 = 0;
  for (let i = 0; i < bytes.length; i++) {
    s1 = (s1 + bytes[i]) % 65521;
    s2 = (s2 + s1) % 65521;
  }
  return ((s2 << 16) | s1) >>> 0;
}

function writeU32BE(buf: Uint8Array, offset: number, value: number) {
  buf[offset] = (value >>> 24) & 0xff;
  buf[offset + 1] = (value >>> 16) & 0xff;
  buf[offset + 2] = (value >>> 8) & 0xff;
  buf[offset + 3] = value & 0xff;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  writeU32BE(out, 0, data.length);
  out[4] = type.charCodeAt(0);
  out[5] = type.charCodeAt(1);
  out[6] = type.charCodeAt(2);
  out[7] = type.charCodeAt(3);
  out.set(data, 8);
  writeU32BE(out, 8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** Encodes raw scanlines (`height * (1 + width * 3)`) into an uncompressed zlib stream. */
function zlibStored(raw: Uint8Array): Uint8Array {
  const MAX_BLOCK = 65535;
  const blockCount = Math.max(1, Math.ceil(raw.length / MAX_BLOCK));
  const out = new Uint8Array(2 + raw.length + blockCount * 5 + 4);
  out[0] = 0x78; // CMF: deflate, 32K window
  out[1] = 0x01; // FLG: no dict, check bits (0x7801 % 31 === 0)
  let inOff = 0;
  let outOff = 2;
  for (let b = 0; b < blockCount; b++) {
    const len = Math.min(MAX_BLOCK, raw.length - inOff);
    const isFinal = b === blockCount - 1 ? 1 : 0;
    out[outOff++] = isFinal;
    out[outOff++] = len & 0xff;
    out[outOff++] = (len >>> 8) & 0xff;
    const nlen = (~len) & 0xffff;
    out[outOff++] = nlen & 0xff;
    out[outOff++] = (nlen >>> 8) & 0xff;
    out.set(raw.subarray(inOff, inOff + len), outOff);
    inOff += len;
    outOff += len;
  }
  writeU32BE(out, outOff, adler32(raw));
  return out;
}

/** Encodes a `width × height` RGB24 pixel buffer (`width * height * 3` bytes) as a valid PNG. */
export function encodeRgbPng(width: number, height: number, rgb: Uint8Array): Uint8Array {
  const rowBytes = width * 3;
  const raw = new Uint8Array(height * (1 + rowBytes));
  for (let y = 0; y < height; y++) {
    raw[y * (1 + rowBytes)] = 0; // filter type 0 (None)
    raw.set(rgb.subarray(y * rowBytes, (y + 1) * rowBytes), y * (1 + rowBytes) + 1);
  }
  const ihdr = new Uint8Array(13);
  writeU32BE(ihdr, 0, width);
  writeU32BE(ihdr, 4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: Truecolor RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const chunks = [
    PNG_SIG,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlibStored(raw)),
    pngChunk("IEND", new Uint8Array(0)),
  ];
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const chunk of chunks) {
    out.set(chunk, off);
    off += chunk.length;
  }
  return out;
}

type Rgb = readonly [number, number, number];

function parseCubicPath(path: string): [number, number, number, number, number, number, number, number] | null {
  const nums = path.match(/-?\d+(?:\.\d+)?/g)?.map(Number);
  if (!nums || nums.length < 8) return null;
  return [nums[0], nums[1], nums[2], nums[3], nums[4], nums[5], nums[6], nums[7]];
}

const NODE_COLORS: Record<string, { fill: Rgb; border: Rgb }> = {
  ecu: { fill: [239, 246, 255], border: [29, 78, 216] },
  process: { fill: [240, 253, 244], border: [21, 128, 61] },
  datastore: { fill: [254, 249, 195], border: [161, 98, 7] },
  external: { fill: [253, 242, 248], border: [190, 24, 93] },
};

/**
 * Renders a `DiagramModel` to a deterministic PNG fallback raster image.
 * Scales down to at most `maxWidth` px so embedded archives stay compact.
 */
export function renderDiagramPng(
  model: DiagramModel,
  maxWidth = 640,
): { png: Uint8Array; width: number; height: number } {
  const srcW = Math.max(1, Math.round(model.width));
  const srcH = Math.max(1, Math.round(model.height));
  const scale = srcW > maxWidth ? maxWidth / srcW : 1;
  const width = Math.max(16, Math.round(srcW * scale));
  const height = Math.max(16, Math.round(srcH * scale));
  const rgb = new Uint8Array(width * height * 3);
  rgb.fill(255); // clean white canvas background

  const setPixel = (x: number, y: number, color: Rgb) => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= width || iy < 0 || iy >= height) return;
    const off = (iy * width + ix) * 3;
    rgb[off] = color[0];
    rgb[off + 1] = color[1];
    rgb[off + 2] = color[2];
  };

  const fillRect = (x: number, y: number, w: number, h: number, color: Rgb) => {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(width - 1, Math.ceil(x + w));
    const y1 = Math.min(height - 1, Math.ceil(y + h));
    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) setPixel(px, py, color);
    }
  };

  const strokeRect = (x: number, y: number, w: number, h: number, color: Rgb, dashed = false) => {
    const x0 = Math.round(x);
    const y0 = Math.round(y);
    const x1 = Math.round(x + w);
    const y1 = Math.round(y + h);
    for (let px = x0; px <= x1; px++) {
      if (!dashed || ((px - x0) & 4) === 0) {
        setPixel(px, y0, color);
        setPixel(px, y1, color);
      }
    }
    for (let py = y0; py <= y1; py++) {
      if (!dashed || ((py - y0) & 4) === 0) {
        setPixel(x0, py, color);
        setPixel(x1, py, color);
      }
    }
  };

  // 1. Trust zones (sorted outermost first)
  for (const zone of [...model.zones].sort((a, b) => a.depth - b.depth)) {
    const zx = zone.x * scale;
    const zy = zone.y * scale;
    const zw = zone.width * scale;
    const zh = zone.height * scale;
    fillRect(zx, zy, zw, zh, zone.depth % 2 === 0 ? [241, 245, 249] : [226, 232, 240]);
    strokeRect(zx, zy, zw, zh, [100, 116, 139], true);
  }

  // 2. Routed edges (cubic Bezier curves)
  const edgeColor: Rgb = [71, 85, 105];
  for (const edge of model.edges) {
    const c = parseCubicPath(edge.path);
    if (!c) continue;
    const [x0, y0, x1, y1, x2, y2, x3, y3] = c.map((v) => v * scale);
    const steps = 64;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const u = 1 - t;
      const px = u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3;
      const py = u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3;
      setPixel(px, py, edgeColor);
      setPixel(px + 1, py, edgeColor);
    }
    // Small terminal dot/arrowhead marker at target endpoint
    fillRect(x3 - 2, y3 - 2, 4, 4, edgeColor);
  }

  // 3. Elements / nodes
  for (const node of model.nodes) {
    const style = NODE_COLORS[node.kind] ?? { fill: [248, 250, 252] as Rgb, border: [51, 65, 85] as Rgb };
    const nx = node.x * scale;
    const ny = node.y * scale;
    const nw = node.width * scale;
    const nh = node.height * scale;
    fillRect(nx, ny, nw, nh, style.fill);
    strokeRect(nx, ny, nw, nh, style.border, false);
    strokeRect(nx + 1, ny + 1, Math.max(0, nw - 2), Math.max(0, nh - 2), style.border, false);
  }

  return { png: encodeRgbPng(width, height, rgb), width, height };
}
