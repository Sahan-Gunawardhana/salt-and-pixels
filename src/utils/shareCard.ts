import { drawWarmLavaOnCanvas } from "./warmCoverEngine";

export type ShareCardTheme = "editorial" | "universe";
export type SharePlatformFormat = "whatsapp" | "instagram" | "pinterest" | "x";

export interface ShareCardOptions {
  theme: ShareCardTheme;
  title: string;
  subtitle?: string;
  /** Full readable paragraphs / stanzas so readers can enjoy the piece right on the card */
  body?: string[];
  eyebrow?: string;
  meta?: string;
  accent?: string;
  /** Optional zero-storage cover URL (salt & frames. or external HTTPS) */
  coverImage?: string;
  /** Clean path or hash relative to origin, e.g. "/p/essay-id", "/" */
  cleanPath: string;
}

export const PLATFORM_FORMATS: {
  key: SharePlatformFormat;
  label: string;
  ratioLabel: string;
  width: number;
  height: number;
}[] = [
  { key: "whatsapp", label: "Chat 1:1", ratioLabel: "1080×1080", width: 1080, height: 1080 },
  { key: "instagram", label: "IG Story", ratioLabel: "1080×1920", width: 1080, height: 1920 },
  { key: "pinterest", label: "Pinterest", ratioLabel: "1000×1500", width: 1000, height: 1500 },
  { key: "x", label: "X / Web", ratioLabel: "1200×675", width: 1200, height: 675 }
];

/**
 * Constructs a strictly clean, canonical URL with zero tracking parameters
 * (no utm_*, no ref, no fbclid, no query string).
 */
export function getCleanShareUrl(cleanPath: string): string {
  const origin =
    typeof window !== "undefined" && !window.location.host.endsWith(".workers.dev")
      ? window.location.origin
      : "https://saltandpixels.blog";
  const normalized = cleanPath.startsWith("/") ? cleanPath : `/${cleanPath}`;
  const [withoutQuery] = normalized.split("?");
  return `${origin}${withoutQuery}`;
}

const RISO_COLORS: Record<string, { bold: string; ink: string; dot: string; tape: string; glow: string }> = {
  butter: { bold: "#c98520", ink: "#fff9eb", dot: "#f2c95c", tape: "rgba(246, 209, 102, 0.72)", glow: "#f7d46c" },
  rose: { bold: "#a8445e", ink: "#fff5f7", dot: "#f09bb2", tape: "rgba(246, 186, 198, 0.72)", glow: "#f3a8bc" },
  sky: { bold: "#1f4e78", ink: "#f2f8ff", dot: "#7ec0ee", tape: "rgba(134, 198, 240, 0.72)", glow: "#7cc4f5" },
  coral: { bold: "#b04535", ink: "#fff4f0", dot: "#f09984", tape: "rgba(240, 154, 132, 0.72)", glow: "#f59d84" },
  sage: { bold: "#2d5940", ink: "#f2faf4", dot: "#8ec298", tape: "rgba(148, 204, 156, 0.72)", glow: "#8ad498" },
  lavender: { bold: "#4b3878", ink: "#f8f4ff", dot: "#bba4e8", tape: "rgba(186, 162, 235, 0.72)", glow: "#c2abfa" }
};

function getRiso(accent?: string) {
  return RISO_COLORS[accent || "butter"] || RISO_COLORS.butter;
}

function cleanBlockForCard(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || /^[-*_]{3,}$/.test(trimmed) || trimmed.startsWith("```")) return "";
  if (trimmed.startsWith("> ")) return `“${trimmed.slice(2).trim()}”`;
  return trimmed
    .replace(/^#{1,3}\s+/, "")
    .replace(/^!\s+/, "")
    .replace(/^[-*]\s+/, "• ")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1");
}

function buildReadableBody(opts: ShareCardOptions): string {
  if (opts.body && opts.body.length > 0) {
    const cleaned = opts.body.map(cleanBlockForCard).filter(Boolean);
    if (cleaned.length > 0) return cleaned.join("\n\n");
  }
  return opts.subtitle ? cleanBlockForCard(opts.subtitle) : "";
}

function clampSingleLine(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out.replace(/[\s.,;:]+$/, "")}…`;
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): { lines: string[]; truncated: boolean } {
  const rawParagraphs = text.split("\n");
  const out: string[] = [];
  let truncated = false;

  for (let pIdx = 0; pIdx < rawParagraphs.length; pIdx++) {
    const trimmed = rawParagraphs[pIdx].trim();
    if (!trimmed) {
      if (out.length > 0 && out[out.length - 1] !== "" && out.length < maxLines) {
        out.push("");
      }
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = "";
    for (let wIdx = 0; wIdx < words.length; wIdx++) {
      let word = words[wIdx];
      if (ctx.measureText(word).width > maxWidth) {
        word = clampSingleLine(ctx, word, maxWidth);
      }
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) out.push(current);
        current = word;
        if (out.length >= maxLines) {
          truncated = true;
          break;
        }
      }
    }
    if (out.length >= maxLines) {
      truncated = true;
      break;
    }
    if (current) out.push(current);
    if (out.length >= maxLines && pIdx < rawParagraphs.length - 1) {
      // Check if any non-empty paragraph remains
      if (rawParagraphs.slice(pIdx + 1).some((p) => p.trim().length > 0)) {
        truncated = true;
      }
      break;
    }
  }

  // Strip trailing empty line
  while (out.length > 0 && out[out.length - 1] === "") out.pop();

  if (truncated && out.length > 0) {
    const lastIdx = out.length - 1;
    out[lastIdx] = clampSingleLine(
      ctx,
      out[lastIdx].replace(/[.,;:\s…]+$/, ""),
      maxWidth - ctx.measureText("…").width
    );
    if (!out[lastIdx].endsWith("…")) {
      out[lastIdx] += "…";
    }
  }
  return { lines: out, truncated };
}

function fitTitle(
  ctx: CanvasRenderingContext2D,
  title: string,
  maxWidth: number,
  maxLines: number,
  sizes: number[]
): { fontSize: number; lineHeight: number; lines: string[] } {
  for (let i = 0; i < sizes.length; i++) {
    const size = sizes[i];
    ctx.font = `italic 400 ${size}px "Newsreader", Georgia, serif`;
    const res = wrapLines(ctx, title, maxWidth, maxLines);
    if (!res.truncated || i === sizes.length - 1) {
      return { fontSize: size, lineHeight: Math.round(size * 1.18), lines: res.lines };
    }
  }
  const fallback = sizes[sizes.length - 1];
  ctx.font = `italic 400 ${fallback}px "Newsreader", Georgia, serif`;
  return {
    fontSize: fallback,
    lineHeight: Math.round(fallback * 1.18),
    lines: wrapLines(ctx, title, maxWidth, maxLines).lines
  };
}

function drawFittedBody(
  ctx: CanvasRenderingContext2D,
  readable: string,
  cfg: {
    x: number;
    startY: number;
    maxY: number;
    maxWidth: number;
    sizes: number[];
    color: string;
    cueColor: string;
  }
) {
  if (!readable) return;
  const availH = cfg.maxY - cfg.startY;
  if (availH < 40) return;

  let chosenSize = cfg.sizes[cfg.sizes.length - 1];
  let chosenLines: string[] = [];
  let chosenTruncated = false;

  for (let i = 0; i < cfg.sizes.length; i++) {
    const size = cfg.sizes[i];
    const lineH = Math.round(size * 1.48);
    const cueReserve = 42;
    const maxLinesFull = Math.max(1, Math.floor(availH / lineH));
    ctx.font = `400 ${size}px "Newsreader", Georgia, serif`;
    const fullCheck = wrapLines(ctx, readable, cfg.maxWidth, maxLinesFull);

    if (!fullCheck.truncated) {
      chosenSize = size;
      chosenLines = fullCheck.lines;
      chosenTruncated = false;
      break;
    }

    if (i === cfg.sizes.length - 1) {
      const maxLinesWithCue = Math.max(1, Math.floor((availH - cueReserve) / lineH));
      const trimmed = wrapLines(ctx, readable, cfg.maxWidth, maxLinesWithCue);
      chosenSize = size;
      chosenLines = trimmed.lines;
      chosenTruncated = true;
    }
  }

  const lineH = Math.round(chosenSize * 1.48);
  const paraGap = Math.round(chosenSize * 0.65);
  ctx.fillStyle = cfg.color;
  ctx.font = `400 ${chosenSize}px "Newsreader", Georgia, serif`;

  let by = cfg.startY;
  const hardBottom = chosenTruncated ? cfg.maxY - 38 : cfg.maxY;
  for (let i = 0; i < chosenLines.length; i++) {
    const line = chosenLines[i];
    if (line === "") {
      by += paraGap;
    } else {
      if (by > hardBottom) break;
      ctx.fillText(line, cfg.x, by);
      by += lineH;
    }
  }

  if (chosenTruncated) {
    ctx.fillStyle = cfg.cueColor;
    ctx.font = `italic 400 ${Math.max(18, chosenSize - 4)}px "Newsreader", Georgia, serif`;
    ctx.fillText("Continue reading at saltandpixels.blog →", cfg.x, Math.min(by + 10, cfg.maxY - 6));
  }
}

function drawNoise(ctx: CanvasRenderingContext2D, W: number, H: number, alpha = 0.04, count = 2200) {
  ctx.save();
  ctx.globalAlpha = alpha;
  for (let i = 0; i < count; i++) {
    const x = ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;
    const y = ((Math.sin(i * 78.233) * 43758.5453) % 1 + 1) % 1;
    ctx.fillStyle = i % 2 === 0 ? "#12100c" : "#ffffff";
    ctx.fillRect(x * W, y * H, 2, 2);
  }
  ctx.restore();
}

/* ==========================================================================
   1. WHATSAPP / TELEGRAM (1080x1080 1:1)
      "Taped Desk Note on a Sunlit Wooden Table" — Warm, Tactile, Human
   ========================================================================== */
function drawWhatsAppNote(ctx: CanvasRenderingContext2D, W: number, H: number, opts: ShareCardOptions) {
  const riso = getRiso(opts.accent);

  // Sunlit warm oak table background with subtle wood planks
  ctx.fillStyle = "#c9955f";
  ctx.fillRect(0, 0, W, H);
  for (let y = 0; y < H; y += 135) {
    ctx.fillStyle = y % 270 === 0 ? "rgba(117, 68, 42, 0.14)" : "rgba(255, 240, 212, 0.08)";
    ctx.fillRect(0, y, W, 134);
    ctx.fillStyle = "rgba(82, 46, 24, 0.28)";
    ctx.fillRect(0, y + 134, W, 2);
  }
  // Diagonal warm window sunlight cast across the table
  ctx.save();
  const sunGrad = ctx.createLinearGradient(0, 0, W, H);
  sunGrad.addColorStop(0, "rgba(255, 246, 214, 0.32)");
  sunGrad.addColorStop(0.5, "rgba(255, 246, 214, 0)");
  sunGrad.addColorStop(1, "rgba(56, 32, 16, 0.24)");
  ctx.fillStyle = sunGrad;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  // Tilted torn cream paper note pinned to the table
  ctx.save();
  ctx.translate(W / 2, H / 2 + 12);
  ctx.rotate(-0.024);

  const pw = 860;
  const ph = 860;
  const px0 = -pw / 2;
  const py0 = -ph / 2;

  // Soft realistic drop shadow on wood
  ctx.fillStyle = "rgba(56, 30, 14, 0.28)";
  ctx.beginPath();
  ctx.roundRect(px0 + 16, py0 + 22, pw, ph - 12, 6);
  ctx.fill();

  // Cream paper body with serrated torn bottom edge
  ctx.fillStyle = "#fcf7ec";
  ctx.beginPath();
  ctx.moveTo(px0, py0);
  ctx.lineTo(px0 + pw, py0);
  ctx.lineTo(px0 + pw, py0 + ph - 18);
  const teeth = 36;
  const step = pw / teeth;
  for (let i = teeth; i >= 0; i--) {
    const tx = px0 + i * step;
    const ty = py0 + ph - (i % 2 === 0 ? 18 : 4);
    ctx.lineTo(tx, ty);
  }
  ctx.closePath();
  ctx.fill();

  // Subtle coffee-cup ring stain in lower-right corner of the note
  ctx.save();
  ctx.strokeStyle = "rgba(150, 96, 52, 0.13)";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(px0 + pw - 96, py0 + ph - 110, 74, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(px0 + pw - 92, py0 + ph - 108, 70, 0.5, 4.2);
  ctx.stroke();
  ctx.restore();

  // Subtle translucent washi tape holding the top center of the note
  ctx.save();
  ctx.translate(0, py0 - 6);
  ctx.rotate(0.04);
  ctx.fillStyle = riso.tape;
  ctx.fillRect(-110, -24, 220, 52);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
  ctx.lineWidth = 1;
  ctx.strokeRect(-110, -24, 220, 52);
  ctx.restore();

  // Category tag
  ctx.fillStyle = riso.bold;
  ctx.font = '600 22px "DM Sans", -apple-system, sans-serif';
  ctx.fillText((opts.eyebrow || "salt & pixels").toUpperCase(), px0 + 64, py0 + 86);

  // Title (auto-scales smoothly for long titles)
  ctx.fillStyle = "#1c1915";
  const fittedTitle = fitTitle(ctx, opts.title, pw - 128, 3, [56, 46, 38]);
  ctx.font = `italic 400 ${fittedTitle.fontSize}px "Newsreader", Georgia, serif`;
  let y = py0 + 162;
  for (const line of fittedTitle.lines) {
    ctx.fillText(line, px0 + 64, y);
    y += fittedTitle.lineHeight;
  }

  // Dashed divider like a pocket notebook
  ctx.strokeStyle = "rgba(28, 25, 21, 0.16)";
  ctx.lineWidth = 1.5;
  ctx.setLineDash([6, 6]);
  ctx.beginPath();
  ctx.moveTo(px0 + 64, y - 12);
  ctx.lineTo(px0 + pw - 64, y - 12);
  ctx.stroke();
  ctx.setLineDash([]);

  // Height-fitted readable content (never clips into bottom stamp)
  const readable = buildReadableBody(opts);
  drawFittedBody(ctx, readable, {
    x: px0 + 64,
    startY: y + 36,
    maxY: py0 + ph - 118,
    maxWidth: pw - 128,
    sizes: [31, 27, 23],
    color: "#26221c",
    cueColor: riso.bold
  });

  // Rubber-stamp ink colophon at bottom-left
  ctx.save();
  ctx.translate(px0 + 64, py0 + ph - 74);
  ctx.rotate(-0.03);
  ctx.strokeStyle = riso.bold;
  ctx.lineWidth = 2;
  ctx.strokeRect(0, -28, 212, 40);
  ctx.fillStyle = riso.bold;
  ctx.font = '600 22px "Pixelify Sans", monospace';
  ctx.fillText("SALT & PIXELS", 16, 0);
  ctx.restore();

  if (opts.meta) {
    ctx.fillStyle = "#6e6558";
    ctx.font = '400 20px "DM Sans", -apple-system, sans-serif';
    const mw = ctx.measureText(opts.meta).width;
    ctx.fillText(opts.meta, px0 + pw - 64 - mw, py0 + ph - 72);
  }

  ctx.restore();
  drawNoise(ctx, W, H, 0.035, 1800);
}

/* ==========================================================================
   2. INSTAGRAM STORY (1080x1920 9:16)
      "Retro Pixel-OS Window Floating Over the Blue Pixel Sky & Meadow"
   ========================================================================== */
function drawInstagramStory(ctx: CanvasRenderingContext2D, W: number, H: number, opts: ShareCardOptions) {
  const riso = getRiso(opts.accent);

  // Full-bleed vibrant pixel sky matching the site's hero meadow!
  const sky = ctx.createLinearGradient(0, 0, 0, H * 0.78);
  sky.addColorStop(0, "#46acf7");
  sky.addColorStop(0.55, "#74c4fb");
  sky.addColorStop(1, "#a6e0fe");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  // Crisp stepped pixel-art clouds in top sky
  const drawPixelCloud = (cx: number, cy: number, s: number) => {
    const blocks = [
      [-6, 1, 13, 2],
      [-4, -1, 9, 2],
      [-2, -2, 5, 1]
    ];
    ctx.fillStyle = "#d9ecfa";
    for (const [bx, by, bw, bh] of blocks) {
      ctx.fillRect(cx + bx * s, cy + (by + 0.6) * s, bw * s, bh * s);
    }
    ctx.fillStyle = "#fffee9";
    for (const [bx, by, bw, bh] of blocks) {
      ctx.fillRect(cx + bx * s, cy + by * s, bw * s, bh * s);
    }
  };
  drawPixelCloud(220, 150, 22);
  drawPixelCloud(860, 220, 26);

  // Lush pixel meadow hills along the bottom 24% of the Story
  ctx.fillStyle = "#9ac451";
  ctx.beginPath();
  ctx.moveTo(0, H * 0.8);
  ctx.quadraticCurveTo(W * 0.35, H * 0.75, W, H * 0.79);
  ctx.lineTo(W, H);
  ctx.lineTo(0, H);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#59954d";
  ctx.beginPath();
  ctx.moveTo(0, H * 0.86);
  ctx.quadraticCurveTo(W * 0.65, H * 0.81, W, H * 0.87);
  ctx.lineTo(W, H);
  ctx.lineTo(0, H);
  ctx.closePath();
  ctx.fill();

  // Floating Retro Pixel-OS Window centered in Story safe area
  const wx = 78;
  const wy = 290;
  const ww = W - 156;
  const wh = 1280;

  // Crisp hard pixel drop shadow
  ctx.fillStyle = "rgba(22, 42, 68, 0.32)";
  ctx.fillRect(wx + 16, wy + 16, ww, wh);

  // Window body
  ctx.fillStyle = "#fffdf7";
  ctx.fillRect(wx, wy, ww, wh);
  ctx.strokeStyle = "#1c1915";
  ctx.lineWidth = 4;
  ctx.strokeRect(wx, wy, ww, wh);

  // Retro Window Title Bar
  ctx.fillStyle = "#f4ecdc";
  ctx.fillRect(wx + 2, wy + 2, ww - 4, 74);
  ctx.fillStyle = "#1c1915";
  ctx.fillRect(wx, wy + 76, ww, 4);

  // 3 pixel window buttons
  const dotColors = ["#e87a64", "#f2c95c", "#78ba68"];
  dotColors.forEach((col, i) => {
    ctx.fillStyle = col;
    ctx.fillRect(wx + 28 + i * 32, wy + 28, 18, 18);
    ctx.strokeStyle = "#1c1915";
    ctx.lineWidth = 2;
    ctx.strokeRect(wx + 28 + i * 32, wy + 28, 18, 18);
  });

  // Window title bar filename
  ctx.fillStyle = "#1c1915";
  ctx.font = '600 24px "Pixelify Sans", monospace';
  const winTitle = `${(opts.eyebrow || "salt & pixels").toLowerCase()} — note.txt`;
  const wtW = ctx.measureText(winTitle).width;
  ctx.fillText(winTitle, wx + (ww - wtW) / 2 + 24, wy + 46);

  // Headline inside window (auto-scales smoothly for long titles)
  ctx.fillStyle = "#1c1915";
  const fittedTitle = fitTitle(ctx, opts.title, ww - 112, 3, [70, 58, 48]);
  ctx.font = `italic 400 ${fittedTitle.fontSize}px "Newsreader", Georgia, serif`;
  let y = wy + 178;
  for (const line of fittedTitle.lines) {
    ctx.fillText(line, wx + 56, y);
    y += fittedTitle.lineHeight;
  }

  // Sunlit highlighter swipe under headline
  ctx.fillStyle = riso.dot;
  ctx.fillRect(wx + 56, y - 16, 132, 8);

  // Height-fitted readable content inside the retro window
  const readable = buildReadableBody(opts);
  drawFittedBody(ctx, readable, {
    x: wx + 56,
    startY: y + 48,
    maxY: wy + wh - 102,
    maxWidth: ww - 112,
    sizes: [35, 30, 26],
    color: "#221f1a",
    cueColor: riso.bold
  });

  // Window status bar at bottom
  ctx.fillStyle = "#f4ecdc";
  ctx.fillRect(wx + 2, wy + wh - 66, ww - 4, 64);
  ctx.fillStyle = "#1c1915";
  ctx.fillRect(wx, wy + wh - 68, ww, 3);

  ctx.fillStyle = "#1c1915";
  ctx.font = '600 24px "Pixelify Sans", monospace';
  ctx.fillText("salt & pixels", wx + 32, wy + wh - 25);

  if (opts.meta) {
    ctx.fillStyle = "#5c5448";
    ctx.font = '400 21px "DM Sans", -apple-system, sans-serif';
    const mw = ctx.measureText(opts.meta).width;
    ctx.fillText(opts.meta, wx + ww - 32 - mw, wy + wh - 25);
  }

  // Clean URL pill in the meadow below (clamped so long slugs never overflow)
  ctx.font = '600 24px "DM Sans", -apple-system, sans-serif';
  const cleanDisplay = clampSingleLine(
    ctx,
    getCleanShareUrl(opts.cleanPath).replace(/^https?:\/\//, ""),
    W - 180
  );
  const uw = ctx.measureText(cleanDisplay).width;
  ctx.fillStyle = "rgba(255, 253, 247, 0.92)";
  ctx.beginPath();
  ctx.roundRect((W - uw - 64) / 2, H - 186, uw + 64, 58, 29);
  ctx.fill();
  ctx.fillStyle = "#1c1915";
  ctx.fillText(cleanDisplay, (W - uw) / 2, H - 149);
}

/* ==========================================================================
   3. PINTEREST PIN (1000x1500 2:3)
      "Two-Tone Swiss / Japanese Risograph Poster" — Bold, Save-Worthy Art Print
   ========================================================================== */
function drawPinterestRiso(ctx: CanvasRenderingContext2D, W: number, H: number, opts: ShareCardOptions) {
  const riso = getRiso(opts.accent);
  const splitY = 540;

  // Top saturated color-block field
  ctx.fillStyle = riso.bold;
  ctx.fillRect(0, 0, W, splitY);

  // Halftone dot pattern bleeding across top-right of the color block
  ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
  for (let row = 0; row < 12; row++) {
    for (let col = 0; col < 14; col++) {
      const r = Math.max(1.5, 6.5 - row * 0.45);
      ctx.beginPath();
      ctx.arc(W - 44 - col * 24, 44 + row * 24, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Bottom warm newsprint paper
  ctx.fillStyle = "#f7f2e5";
  ctx.fillRect(0, splitY, W, H - splitY);

  // Oversized graphic eyebrow & title inside the bold color block
  ctx.fillStyle = riso.dot;
  ctx.font = '600 22px "Pixelify Sans", monospace';
  ctx.fillText((opts.eyebrow || "salt & pixels").toUpperCase(), 76, 98);

  ctx.fillStyle = riso.ink;
  const fittedTitle = fitTitle(ctx, opts.title, W - 152, 4, [70, 58, 48]);
  ctx.font = `italic 400 ${fittedTitle.fontSize}px "Newsreader", Georgia, serif`;
  let ty = 196;
  for (const line of fittedTitle.lines) {
    ctx.fillText(line, 76, ty);
    ty += fittedTitle.lineHeight;
  }

  // Crisp risograph dividing bar
  ctx.fillStyle = "#1a1815";
  ctx.fillRect(0, splitY, W, 6);

  // Height-fitted readable editorial body on warm newsprint
  const readable = buildReadableBody(opts);
  drawFittedBody(ctx, readable, {
    x: 76,
    startY: splitY + 88,
    maxY: H - 152,
    maxWidth: W - 152,
    sizes: [34, 29, 25],
    color: "#1c1915",
    cueColor: riso.bold
  });

  // Bold Swiss poster footer band
  ctx.fillStyle = "#1a1815";
  ctx.fillRect(76, H - 118, W - 152, 2);

  ctx.fillStyle = "#1a1815";
  ctx.font = '600 30px "Pixelify Sans", monospace';
  ctx.fillText("SALT & PIXELS", 76, H - 64);

  const metaDisplay = opts.meta || getCleanShareUrl(opts.cleanPath).replace(/^https?:\/\//, "");
  ctx.fillStyle = "#5c5448";
  ctx.font = '500 22px "DM Sans", -apple-system, sans-serif';
  const mw = ctx.measureText(metaDisplay).width;
  ctx.fillText(metaDisplay, W - 76 - mw, H - 66);

  drawNoise(ctx, W, H, 0.045, 2600);
}

/* ==========================================================================
   4. X / TWITTER & WEB (1200x675 16:9)
      "Late-Night Midnight Desk Highlight Card" — High-Contrast Feed Stopper
   ========================================================================== */
function drawXMidnightCard(ctx: CanvasRenderingContext2D, W: number, H: number, opts: ShareCardOptions) {
  const riso = getRiso(opts.accent);

  // Deep warm midnight slate backdrop
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#10141d");
  bg.addColorStop(1, "#181e2c");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle architectural dot grid
  ctx.fillStyle = "rgba(255, 255, 255, 0.06)";
  for (let y = 32; y < H; y += 32) {
    for (let x = 32; x < W; x += 32) {
      ctx.fillRect(x, y, 2, 2);
    }
  }

  // Soft warm ambient desk-lamp glow in top-right
  const lamp = ctx.createRadialGradient(W * 0.88, H * 0.12, 10, W * 0.88, H * 0.12, 480);
  lamp.addColorStop(0, `${riso.glow}36`);
  lamp.addColorStop(0.55, `${riso.glow}10`);
  lamp.addColorStop(1, "rgba(16, 20, 29, 0)");
  ctx.fillStyle = lamp;
  ctx.fillRect(0, 0, W, H);

  // Glowing left quote accent bar
  ctx.fillStyle = riso.glow;
  ctx.fillRect(68, 72, 6, H - 144);

  // Eyebrow pill
  ctx.fillStyle = riso.glow;
  ctx.font = '600 18px "Pixelify Sans", monospace';
  ctx.fillText((opts.eyebrow || "salt & pixels").toUpperCase(), 104, 96);

  if (opts.meta) {
    ctx.fillStyle = "rgba(243, 239, 228, 0.5)";
    ctx.font = '400 18px "DM Sans", -apple-system, sans-serif';
    const mw = ctx.measureText(opts.meta).width;
    ctx.fillText(opts.meta, W - 76 - mw, 96);
  }

  // High-contrast Newsreader italic headline
  ctx.fillStyle = "#f7f3e8";
  const fittedTitle = fitTitle(ctx, opts.title, W - 190, 2, [52, 44, 38]);
  ctx.font = `italic 400 ${fittedTitle.fontSize}px "Newsreader", Georgia, serif`;
  let y = 168;
  for (const line of fittedTitle.lines) {
    ctx.fillText(line, 104, y);
    y += fittedTitle.lineHeight;
  }

  // Height-fitted bright body copy
  const readable = buildReadableBody(opts);
  drawFittedBody(ctx, readable, {
    x: 104,
    startY: y + 24,
    maxY: H - 102,
    maxWidth: W - 200,
    sizes: [27, 24, 21],
    color: "rgba(243, 239, 228, 0.84)",
    cueColor: riso.glow
  });

  // Bottom bar
  ctx.fillStyle = riso.glow;
  ctx.font = '600 24px "Pixelify Sans", monospace';
  ctx.fillText("salt & pixels", 104, H - 62);

  ctx.fillStyle = "rgba(243, 239, 228, 0.48)";
  ctx.font = '400 18px "DM Sans", -apple-system, sans-serif';
  const cleanDisplay = clampSingleLine(
    ctx,
    getCleanShareUrl(opts.cleanPath).replace(/^https?:\/\//, ""),
    W - 420
  );
  const uw = ctx.measureText(cleanDisplay).width;
  ctx.fillText(cleanDisplay, W - 76 - uw, H - 62);
}

export function renderPlatformCardCanvas(
  opts: ShareCardOptions,
  format: SharePlatformFormat = "x"
): HTMLCanvasElement {
  const spec = PLATFORM_FORMATS.find((f) => f.key === format) ?? PLATFORM_FORMATS[3];
  const canvas = document.createElement("canvas");
  canvas.width = spec.width;
  canvas.height = spec.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  switch (format) {
    case "whatsapp":
      drawWhatsAppNote(ctx, spec.width, spec.height, opts);
      break;
    case "instagram":
      drawInstagramStory(ctx, spec.width, spec.height, opts);
      break;
    case "pinterest":
      drawPinterestRiso(ctx, spec.width, spec.height, opts);
      break;
    case "x":
    default:
      drawXMidnightCard(ctx, spec.width, spec.height, opts);
      break;
  }
  return canvas;
}

export function renderPlatformCardDataUrl(
  opts: ShareCardOptions,
  format: SharePlatformFormat = "x"
): string {
  return renderPlatformCardCanvas(opts, format).toDataURL("image/png");
}

function loadImageForCanvas(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    if (!src.startsWith("data:") && !src.startsWith("/")) {
      img.crossOrigin = "anonymous";
    }
    const timer = window.setTimeout(() => resolve(null), 3500);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

function drawCoverAccentBanner(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  W: number,
  _H: number,
  format: SharePlatformFormat
) {
  const boxW = format === "x" ? 240 : format === "whatsapp" ? 210 : 260;
  const boxH = format === "x" ? 136 : format === "whatsapp" ? 136 : 162;
  const x = W - boxW - (format === "x" ? 64 : 68);
  const y = format === "instagram" ? 98 : 54;
  const r = 14;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + boxW, y, x + boxW, y + boxH, r);
  ctx.arcTo(x + boxW, y + boxH, x, y + boxH, r);
  ctx.arcTo(x, y + boxH, x, y, r);
  ctx.arcTo(x, y, x + boxW, y, r);
  ctx.closePath();
  ctx.clip();

  const scale = Math.max(boxW / img.naturalWidth, boxH / img.naturalHeight);
  const dw = img.naturalWidth * scale;
  const dh = img.naturalHeight * scale;
  ctx.drawImage(img, x + (boxW - dw) / 2, y + (boxH - dh) / 2, dw, dh);
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = "rgba(40, 32, 22, 0.14)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x, y, boxW, boxH, r);
  ctx.stroke();
  ctx.restore();
}

export async function renderPlatformCardBlob(
  opts: ShareCardOptions,
  format: SharePlatformFormat = "x"
): Promise<Blob | null> {
  const canvas = renderPlatformCardCanvas(opts, format);
  const ctx = canvas.getContext("2d");
  if (ctx) {
    if (opts.coverImage) {
      const img = await loadImageForCanvas(opts.coverImage);
      if (img) {
        try {
          drawCoverAccentBanner(ctx, img, canvas.width, canvas.height, format);
        } catch {
          // Ignore tainted-canvas errors
        }
      }
    } else {
      const boxW = format === "x" ? 240 : format === "whatsapp" ? 210 : 260;
      const boxH = format === "x" ? 136 : format === "whatsapp" ? 136 : 162;
      const x = canvas.width - boxW - (format === "x" ? 64 : 68);
      const y = format === "instagram" ? 98 : 54;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x, y, boxW, boxH, 14);
      ctx.clip();
      drawWarmLavaOnCanvas(ctx, x, y, boxW, boxH, opts.title || opts.cleanPath, opts.eyebrow);
      ctx.restore();
    }
  }
  return new Promise((resolve) => {
    try {
      canvas.toBlob((b) => resolve(b), "image/png");
    } catch {
      const cleanCanvas = renderPlatformCardCanvas(opts, format);
      cleanCanvas.toBlob((b) => resolve(b), "image/png");
    }
  });
}

export async function downloadPlatformCard(
  opts: ShareCardOptions,
  filename: string,
  format: SharePlatformFormat
) {
  const blob = await renderPlatformCardBlob(opts, format);
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${filename}-${format}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
