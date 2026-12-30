import type { Category } from "../data/essays";

export interface LavaBlob {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  dx: number;
  dy: number;
  dur: number;
  color: string;
  opacity: number;
}

export interface WarmDesignSpec {
  seed: number;
  bg: string;
  bgAlt: string;
  accent: string;
  accentSoft: string;
  ink: string;
  blobs: LavaBlob[];
}

const WARM_PALETTES: Record<
  string,
  Array<{ bg: string; bgAlt: string; accent: string; accentSoft: string; highlight: string; ink: string }>
> = {
  "salt & ink.": [
    { bg: "#F6E9C8", bgAlt: "#EED79F", accent: "#D98E2B", accentSoft: "#EFC05A", highlight: "#F9D689", ink: "#2B2218" },
    { bg: "#F5EAD6", bgAlt: "#E8D1B0", accent: "#BE6B3B", accentSoft: "#E5A56B", highlight: "#F6CC98", ink: "#2C221A" }
  ],
  "salt & stories.": [
    { bg: "#F6DFDB", bgAlt: "#EBC5BF", accent: "#C95B6B", accentSoft: "#EA969E", highlight: "#F7C5A8", ink: "#2D1E22" },
    { bg: "#F7E4D4", bgAlt: "#EBCAB3", accent: "#C86D4B", accentSoft: "#E8A27A", highlight: "#F5CE9E", ink: "#2D211B" }
  ],
  "salt & silence.": [
    { bg: "#F2DF96", bgAlt: "#E6C76A", accent: "#D87B4A", accentSoft: "#7BAE7F", highlight: "#98C4DF", ink: "#25231C" },
    { bg: "#E3EEF2", bgAlt: "#CADFE8", accent: "#4E83A3", accentSoft: "#E2A76F", highlight: "#9BC6DA", ink: "#1E2A32" }
  ],
  "salt & curiosity.": [
    { bg: "#F5E1CE", bgAlt: "#EAC7AA", accent: "#CE6642", accentSoft: "#E99F78", highlight: "#F2C97D", ink: "#2E2019" },
    { bg: "#F2EAD6", bgAlt: "#E1D4B4", accent: "#B47A38", accentSoft: "#D9B26C", highlight: "#9BB88C", ink: "#2A241A" }
  ],
  "salt & frames.": [
    { bg: "#E4EFE1", bgAlt: "#CDE0C9", accent: "#52855C", accentSoft: "#96C29B", highlight: "#E8CC86", ink: "#1E2B21" }
  ],
  "salt & static.": [
    { bg: "#EAE5F5", bgAlt: "#D7CEEB", accent: "#735CA8", accentSoft: "#B29BE0", highlight: "#E8A6B8", ink: "#231E30" }
  ]
};

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function seededRand(seed: number, step: number): number {
  let x = (seed + step * 374761393) | 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  x = x ^ (x >>> 16);
  return (x >>> 0) / 4294967295;
}

/**
 * Deterministically builds a unique, warm lava-lamp organic blob artwork spec
 * seeded from the article's title/id + room category.
 */
export function getWarmDesignSpec(seedText: string, category?: Category | string): WarmDesignSpec {
  const seed = hashString(`${category || ""}:${seedText || "salt-and-pixels"}`);
  const list = WARM_PALETTES[category || "salt & silence."] || WARM_PALETTES["salt & silence."];
  const pal = list[seed % list.length];
  const colors = [pal.accent, pal.accentSoft, pal.highlight, pal.accent, pal.accentSoft];

  const blobs: LavaBlob[] = Array.from({ length: 5 }, (_, i) => {
    const r1 = seededRand(seed, i * 7 + 1);
    const r2 = seededRand(seed, i * 7 + 2);
    const r3 = seededRand(seed, i * 7 + 3);
    const r4 = seededRand(seed, i * 7 + 4);
    const r5 = seededRand(seed, i * 7 + 5);
    return {
      cx: Math.round(90 + r1 * 420),
      cy: Math.round(60 + r2 * 220),
      rx: Math.round(78 + r3 * 95),
      ry: Math.round(64 + r4 * 82),
      dx: Math.round((r3 - 0.5) * 110),
      dy: Math.round((r5 - 0.5) * 84),
      dur: Number((10 + r2 * 8).toFixed(1)),
      color: colors[i % colors.length],
      opacity: Number((0.52 + r4 * 0.3).toFixed(2))
    };
  });

  return {
    seed,
    bg: pal.bg,
    bgAlt: pal.bgAlt,
    accent: pal.accent,
    accentSoft: pal.accentSoft,
    ink: pal.ink,
    blobs
  };
}

/**
 * Draws the exact same warm lava-lamp organic design natively onto a Canvas 2D context
 * (used for PNG share cards — zero SVG data-URI quirks across Safari/Chrome).
 */
export function drawWarmLavaOnCanvas(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  seedText: string,
  category?: Category | string
) {
  const spec = getWarmDesignSpec(seedText, category);
  ctx.save();
  const bgGrad = ctx.createLinearGradient(x, y, x + w, y + h);
  bgGrad.addColorStop(0, spec.bg);
  bgGrad.addColorStop(1, spec.bgAlt);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(x, y, w, h);

  for (const b of spec.blobs) {
    const cx = x + (b.cx / 600) * w;
    const cy = y + (b.cy / 340) * h;
    const r = ((b.rx + b.ry) / 2 / 600) * Math.max(w, h) * 1.15;
    const g = ctx.createRadialGradient(cx, cy, r * 0.08, cx, cy, r);
    g.addColorStop(0, b.color);
    g.addColorStop(0.65, `${b.color}99`);
    g.addColorStop(1, `${b.color}00`);
    ctx.globalAlpha = b.opacity;
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
