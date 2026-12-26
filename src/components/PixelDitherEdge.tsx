import { useId } from "react";

interface PixelDitherEdgeProps {
  /** "up" = solid at bottom dissolving upward (hero bottom); "down" = solid at top dissolving downward (footer top) */
  direction: "up" | "down";
  className?: string;
}

// 4×4 Bayer ordered dither matrix normalized to 0..15
const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5]
];

// 6 ordered density bands (each 8px tall = 2 rows of 4px pixels, total 48px)
// From sparse (top when direction="up") to solid (bottom when direction="up")
const BAND_THRESHOLDS = [2, 4, 8, 12, 14, 16];
const PIXEL = 4;
const TILE_W = PIXEL * 4; // 16px
const BAND_ROWS = 2; // 8px per band
const TOTAL_H = BAND_THRESHOLDS.length * BAND_ROWS * PIXEL; // 48px

function buildDitherRects(direction: "up" | "down") {
  const rects: Array<{ x: number; y: number }> = [];
  const bands = direction === "up" ? BAND_THRESHOLDS : [...BAND_THRESHOLDS].reverse();

  bands.forEach((threshold, bandIdx) => {
    for (let subRow = 0; subRow < BAND_ROWS; subRow++) {
      const gridY = bandIdx * BAND_ROWS + subRow;
      const bayerY = gridY % 4;
      for (let gridX = 0; gridX < 4; gridX++) {
        if (BAYER_4X4[bayerY][gridX] < threshold) {
          rects.push({ x: gridX * PIXEL, y: gridY * PIXEL });
        }
      }
    }
  });

  return rects;
}

const UP_RECTS = buildDitherRects("up");
const DOWN_RECTS = buildDitherRects("down");

export function PixelDitherEdge({ direction, className = "" }: PixelDitherEdgeProps) {
  const patternId = useId().replace(/:/g, "");
  const rects = direction === "up" ? UP_RECTS : DOWN_RECTS;

  return (
    <svg
      className={`pixel-dither-edge is-${direction} ${className}`}
      width="100%"
      height={TOTAL_H}
      aria-hidden="true"
      shapeRendering="crispEdges"
    >
      <defs>
        <pattern
          id={`dither-${patternId}`}
          width={TILE_W}
          height={TOTAL_H}
          patternUnits="userSpaceOnUse"
        >
          {rects.map((r, i) => (
            <rect
              key={i}
              x={r.x}
              y={r.y}
              width={PIXEL}
              height={PIXEL}
              fill="currentColor"
            />
          ))}
        </pattern>
      </defs>
      <rect width="100%" height={TOTAL_H} fill={`url(#dither-${patternId})`} />
    </svg>
  );
}
