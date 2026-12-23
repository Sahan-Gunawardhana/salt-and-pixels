import { useEffect, useRef } from "react";
import type { Season } from "./SeasonalAtmosphere";
import type { DaylightPhase } from "./SectionGreeter";

// Exact 1/2 scale of the 992x558 Pixel Lab SVG grid -> razor-sharp 496x279 pixel buffer
const W = 496;
const H = 279;

type RGB = [number, number, number];

// Exact 8-color palette from Pasted-2026-12-23-at-11-17-26-PM-palette.json
// 0: #75442a (wood dark / outlines)
// 1: #59954d (grass dark)
// 2: #46acf7 (sky top)
// 3: #d19659 (wood light)
// 4: #9ac451 (grass bright)
// 5: #86d5fd (sky bottom)
// 6: #e4f0e3 (cloud shade / mist)
// 7: #fffee9 (cloud top / daisies / steam / screen)
const BASE_PALETTE: RGB[] = [
  [0x75, 0x44, 0x2a],
  [0x59, 0x95, 0x4d],
  [0x46, 0xac, 0xf7],
  [0xd1, 0x96, 0x59],
  [0x9a, 0xc4, 0x51],
  [0x86, 0xd5, 0xfd],
  [0xe4, 0xf0, 0xe3],
  [0xff, 0xfe, 0xe9]
];

const NIGHT_PALETTE: RGB[] = [
  [0x26, 0x1a, 0x16], // 0: wood dark
  [0x19, 0x36, 0x34], // 1: moonlit grass dark
  [0x0e, 0x19, 0x33], // 2: night sky top
  [0x59, 0x42, 0x30], // 3: moonlit wood light
  [0x2c, 0x54, 0x49], // 4: moonlit grass bright
  [0x1b, 0x2f, 0x56], // 5: night sky bottom
  [0x3a, 0x4f, 0x76], // 6: night cloud shade
  [0x60, 0x79, 0xa3]  // 7: night cloud highlight (screen stays warm separately)
];

const AUTUMN_PALETTE: RGB[] = [
  [0x6b, 0x3b, 0x22], // 0: wood dark
  [0x8c, 0x5d, 0x2b], // 1: autumn grass dark
  [0x4f, 0x9c, 0xe6], // 2: crisp sky top
  [0xd4, 0x95, 0x55], // 3: wood light
  [0xd4, 0xa2, 0x4c], // 4: golden autumn grass
  [0x9e, 0xd0, 0xf2], // 5: sky bottom
  [0xf0, 0xe8, 0xdc], // 6: warm cloud shade
  [0xff, 0xf9, 0xe4]  // 7: warm cream
];

const WINTER_PALETTE: RGB[] = [
  [0x64, 0x42, 0x32], // 0: wood dark
  [0x4f, 0x79, 0x67], // 1: frosty sage dark
  [0x5c, 0xa2, 0xe0], // 2: winter sky top
  [0xc7, 0x9a, 0x6f], // 3: cool wood light
  [0x96, 0xb9, 0xa5], // 4: frost-tipped grass
  [0xab, 0xd8, 0xf5], // 5: winter sky bottom
  [0xe6, 0xf0, 0xf5], // 6: crisp cloud shade
  [0xff, 0xff, 0xf8]  // 7: snow white
];

function getActivePalette(isNight: boolean, season: Season, daylight: DaylightPhase): RGB[] {
  if (isNight) return NIGHT_PALETTE;
  const base =
    season === "autumn"
      ? AUTUMN_PALETTE
      : season === "winter"
        ? WINTER_PALETTE
        : BASE_PALETTE;

  if (daylight === "evening") {
    return base.map(([r, g, b], idx) => {
      if (idx === 2) return [Math.min(255, r + 18), Math.max(0, g - 8), Math.max(0, b - 18)];
      if (idx === 5) return [Math.min(255, r + 52), Math.max(0, g - 12), Math.max(0, b - 34)];
      return [Math.min(255, Math.round(r * 1.05)), Math.round(g * 0.98), Math.round(b * 0.92)];
    });
  }
  return base;
}

function nearestPaletteIndex(r: number, g: number, b: number): number {
  let best = 5;
  let bestDist = Infinity;
  for (let i = 0; i < BASE_PALETTE.length; i++) {
    const [pr, pg, pb] = BASE_PALETTE[i];
    const d = (r - pr) * (r - pr) + (g - pg) * (g - pg) + (b - pb) * (b - pb);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}

interface ExtractedSprite {
  ox: number;
  oy: number;
  pixels: { dx: number; dy: number; colorIdx: number }[];
}

interface ParsedSvgMeadow {
  /** Base palette index per pixel (clouds, bee, butterfly, and static steam replaced with clean sky) */
  baseIdx: Uint8Array;
  /** Cloud pixels extracted from upper sky (drifting smoothly) */
  clouds: { x: number; y: number; colorIdx: number }[];
  /** Bee pixel sprite */
  bee: ExtractedSprite;
  /** Butterfly pixel sprite */
  butterfly: ExtractedSprite;
  /** Top grass Y per column */
  hillTopY: Int16Array;
  /** True where pixel belongs to the solid wooden deck / laptop / mug / planters */
  deckMask: Uint8Array;
}

function parseSvgPixels(img: HTMLImageElement): ParsedSvgMeadow {
  const off = document.createElement("canvas");
  off.width = W;
  off.height = H;
  const octx = off.getContext("2d", { willReadFrequently: true })!;
  octx.imageSmoothingEnabled = false;
  octx.drawImage(img, 0, 0, W, H);
  const raw = octx.getImageData(0, 0, W, H).data;

  const baseIdx = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    baseIdx[i] = nearestPaletteIndex(raw[i * 4], raw[i * 4 + 1], raw[i * 4 + 2]);
  }

  // 1. Sample clean sky index per row from the cloud-free left sky (x = 12..80)
  const skyRowIdx = new Uint8Array(H);
  for (let y = 0; y < H; y++) {
    let topSky = 0;
    let botSky = 0;
    for (let x = 12; x < 80; x++) {
      const idx = baseIdx[y * W + x];
      if (idx === 2) topSky++;
      else if (idx === 5) botSky++;
    }
    if (topSky + botSky > 0) {
      skyRowIdx[y] = topSky >= botSky ? 2 : 5;
    } else {
      skyRowIdx[y] = y > 0 ? skyRowIdx[y - 1] : 5;
    }
  }

  // 2. Extract exact pixel clouds in upper sky (y < 130, colorIdx 6 or 7)
  const clouds: { x: number; y: number; colorIdx: number }[] = [];
  const cloudMaxY = Math.round(H * 0.48);
  for (let y = 0; y < cloudMaxY; y++) {
    const skyFill = skyRowIdx[y];
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      const c = baseIdx[p];
      if (c === 6 || c === 7) {
        clouds.push({ x, y, colorIdx: c });
        baseIdx[p] = skyFill;
      }
    }
  }

  // 3. Extract exact Bee & Butterfly sprites in the right sky above the flowers
  const extractSprite = (x0: number, y0: number, x1: number, y1: number): ExtractedSprite => {
    const pixels: { dx: number; dy: number; colorIdx: number }[] = [];
    const cx = Math.floor((x0 + x1) / 2);
    const cy = Math.floor((y0 + y1) / 2);
    for (let y = y0; y <= y1; y++) {
      const skyFill = skyRowIdx[y];
      for (let x = x0; x <= x1; x++) {
        const p = y * W + x;
        const c = baseIdx[p];
        if (c !== 2 && c !== 5) {
          pixels.push({ dx: x - cx, dy: y - cy, colorIdx: c });
          baseIdx[p] = skyFill;
        }
      }
    }
    return { ox: cx, oy: cy, pixels };
  };

  const bee = extractSprite(
    Math.round(W * 0.76),
    Math.round(H * 0.49),
    Math.round(W * 0.835),
    Math.round(H * 0.605)
  );
  const butterfly = extractSprite(
    Math.round(W * 0.86),
    Math.round(H * 0.48),
    Math.round(W * 0.92),
    Math.round(H * 0.595)
  );

  // 4. Clean static steam wisps directly above the coffee mug so live animated steam replaces them
  const steamX0 = Math.round(W * 0.682);
  const steamX1 = Math.round(W * 0.732);
  const steamY0 = Math.round(H * 0.64);
  const steamY1 = Math.round(H * 0.745);
  for (let y = steamY0; y <= steamY1; y++) {
    for (let x = steamX0; x <= steamX1; x++) {
      const p = y * W + x;
      if (baseIdx[p] === 6 || baseIdx[p] === 7) {
        // Fill with neighboring grass/sky color just to the left
        baseIdx[p] = baseIdx[y * W + Math.max(0, x - 6)];
      }
    }
  }

  // 5. Build solid deck mask (wooden deck, laptop, mug, planters stay rock-solid while grass sways)
  const deckMask = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if ((x >= W * 0.55 && y >= H * 0.745) || (x >= W * 0.64 && y >= H * 0.63)) {
        deckMask[y * W + x] = 1;
      }
    }
  }

  // 6. Find hillside grass top Y per column
  const hillTopY = new Int16Array(W).fill(H);
  const scanStartY = Math.round(H * 0.44);
  for (let x = 0; x < W; x++) {
    for (let y = scanStartY; y < H; y++) {
      const c = baseIdx[y * W + x];
      if (c === 1 || c === 4) {
        hillTopY[x] = y;
        break;
      }
    }
  }

  return { baseIdx, clouds, bee, butterfly, hillTopY, deckMask };
}

const NIGHT_STARS = Array.from({ length: 72 }, (_, i) => ({
  x: Math.floor((((Math.sin(i * 19.37) * 43758.5453) % 1) + 1) % 1 * W),
  y: Math.floor((((Math.sin(i * 73.91) * 43758.5453) % 1) + 1) % 1 * (H * 0.52)),
  bright: i % 3 === 0
}));

const MOTES = Array.from({ length: 14 }, (_, i) => ({
  x: Math.floor((((Math.sin(i * 41.1) * 43758.5453) % 1) + 1) % 1 * (W * 0.64)),
  y: Math.floor(H * 0.24 + ((((Math.sin(i * 87.3) * 43758.5453) % 1) + 1) % 1) * (H * 0.54)),
  speed: 2.6 + (i % 4) * 0.9,
  phase: i * 1.4,
  warm: i % 2 === 0
}));

interface PixelMeadowCanvasProps {
  isNight: boolean;
  season: Season;
  daylight: DaylightPhase;
}

export function PixelMeadowCanvas({ isNight, season, daylight }: PixelMeadowCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const parsedRef = useRef<ParsedSvgMeadow | null>(null);
  const mouseRef = useRef<{ x: number; active: boolean }>({ x: -1, active: false });
  const envRef = useRef({ isNight, season, daylight });
  envRef.current = { isNight, season, daylight };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;

    canvas.width = W;
    canvas.height = H;
    const frameImg = ctx.createImageData(W, H);
    const out = frameImg.data;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let rafId = 0;
    let lastDraw = 0;
    const startMs = performance.now();
    const FRAME_MS = 1000 / 16;

    const setPx = (x: number, y: number, col: RGB) => {
      const ix = x | 0;
      const iy = y | 0;
      if (ix < 0 || ix >= W || iy < 0 || iy >= H) return;
      const o = (iy * W + ix) * 4;
      out[o] = col[0];
      out[o + 1] = col[1];
      out[o + 2] = col[2];
      out[o + 3] = 255;
    };

    const renderFrame = (t: number) => {
      const scene = parsedRef.current;
      if (!scene) return;

      const { isNight: night, season: curSeason, daylight: curDaylight } = envRef.current;
      const pal = getActivePalette(night, curSeason, curDaylight);
      const { baseIdx, clouds, bee, butterfly, hillTopY, deckMask } = scene;
      const mx = mouseRef.current.x;
      const mActive = mouseRef.current.active;

      const screenX0 = W * 0.785;
      const screenX1 = W * 0.905;
      const screenY0 = H * 0.67;
      const screenY1 = H * 0.83;

      // 1. Base 8-color pixel grid + rolling wind wave on grassy hillside
      for (let y = 0; y < H; y++) {
        const rowOff = y * W;
        for (let x = 0; x < W; x++) {
          let srcX = x;
          const topY = hillTopY[x];
          if (y >= topY - 3 && !deckMask[rowOff + x]) {
            const depth = y - topY;
            const swayAmp = depth < 24 ? 2.2 - depth * 0.07 : 0.6;
            let wave = Math.sin(t * 2.2 - x * 0.044 + y * 0.025) * swayAmp;
            if (mActive) {
              const d = Math.abs(x - mx);
              if (d < 52) {
                wave += (1 - d / 52) * 2.8 * (x >= mx ? 1 : -1);
              }
            }
            const cand = x + Math.round(wave);
            if (cand >= 0 && cand < W && !deckMask[rowOff + cand]) {
              srcX = cand;
            }
          }

          const cIdx = baseIdx[rowOff + srcX];
          let col = pal[cIdx];

          // Keep the laptop screen warm & softly glowing in Night mode
          if (night && (cIdx === 7 || cIdx === 6) && x >= screenX0 && x <= screenX1 && y >= screenY0 && y <= screenY1) {
            col = cIdx === 7 ? [252, 240, 210] : [220, 206, 178];
          }

          const o = (rowOff + x) * 4;
          out[o] = col[0];
          out[o + 1] = col[1];
          out[o + 2] = col[2];
          out[o + 3] = 255;
        }
      }

      // 2. Crisp steady pixel stars at Night
      if (night) {
        for (const st of NIGHT_STARS) {
          if (st.y < hillTopY[st.x] - 6) {
            setPx(st.x, st.y, st.bright ? [250, 248, 232] : [164, 184, 216]);
          }
        }
      }

      // 3. Drifting exact pixel clouds from the SVG (seamless wrap across viewport)
      const cloudShift = Math.floor(t * 2.4);
      for (let i = 0; i < clouds.length; i++) {
        const cp = clouds[i];
        const nx = (cp.x + cloudShift) % W;
        setPx(nx, cp.y, pal[cp.colorIdx]);
      }

      // 4. Live curling pixel coffee steam above the ceramic mug
      const mugX = Math.round(W * 0.706);
      const mugY = Math.round(H * 0.742);
      const steamHi: RGB = night ? [208, 220, 235] : pal[7];
      const steamLo: RGB = night ? [146, 162, 188] : pal[6];
      for (let strand = 0; strand < 2; strand++) {
        for (let step = 0; step < 18; step++) {
          const phase = (t * 2.4 + strand * 1.5 + step * 0.2) % 3.2;
          if (phase > 2.3) continue;
          const sy = mugY - 3 - step;
          const sx = mugX + (strand === 0 ? -3 : 3) + Math.round(Math.sin(t * 2.7 + step * 0.45 + strand) * 2.4);
          setPx(sx, sy, step < 9 ? steamHi : steamLo);
        }
      }

      // 5. Hovering exact pixel Bee & Butterfly
      const beeDx = Math.round(Math.sin(t * 2.1) * 5);
      const beeDy = Math.round(Math.cos(t * 3.8) * 3.2);
      for (const p of bee.pixels) {
        setPx(bee.ox + p.dx + beeDx, bee.oy + p.dy + beeDy, pal[p.colorIdx]);
      }

      const bflyDx = Math.round(Math.cos(t * 1.6 + 1.2) * 5);
      const bflyDy = Math.round(Math.sin(t * 3.2) * 3.6);
      for (const p of butterfly.pixels) {
        setPx(butterfly.ox + p.dx + bflyDx, butterfly.oy + p.dy + bflyDy, pal[p.colorIdx]);
      }

      // 6. Drifting sunlit pixel motes (day) or glowing golden fireflies (night)
      for (const m of MOTES) {
        const mxPos = Math.floor((m.x + t * m.speed) % (W * 0.7));
        const myPos = Math.floor(m.y + Math.sin(t * 1.4 + m.phase) * 4);
        if (night) {
          if (Math.sin(t * 2.4 + m.phase) > -0.2) {
            setPx(mxPos, myPos, [255, 242, 168]);
          }
        } else {
          setPx(mxPos, myPos, m.warm ? pal[7] : pal[6]);
        }
      }

      ctx.putImageData(frameImg, 0, 0);
    };

    const img = new Image();
    img.src = "/assets/meadow-pixel.svg";
    img.onload = () => {
      parsedRef.current = parseSvgPixels(img);
      renderFrame(0);
      if (reducedMotion) return;

      const loop = (now: number) => {
        rafId = requestAnimationFrame(loop);
        if (document.hidden) return;
        if (now - lastDraw < FRAME_MS) return;
        lastDraw = now;
        renderFrame((now - startMs) / 1000);
      };
      rafId = requestAnimationFrame(loop);
    };

    const onPointerMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0) return;
      mouseRef.current.x = ((e.clientX - rect.left) / rect.width) * W;
      mouseRef.current.active = true;
    };
    const onPointerLeave = () => {
      mouseRef.current.active = false;
    };

    canvas.addEventListener("pointermove", onPointerMove, { passive: true });
    canvas.addEventListener("pointerleave", onPointerLeave);

    return () => {
      cancelAnimationFrame(rafId);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerleave", onPointerLeave);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="hero-pixel-canvas"
      aria-label="Live animated pixel-art meadow"
    />
  );
}
