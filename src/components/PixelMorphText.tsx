import { useEffect, useRef, useState } from "react";

interface PixelMorphTextProps {
  text: string;
  onClick?: () => void;
  title?: string;
}

interface CursorPos {
  x: number;
  y: number;
  w: number;
  h: number;
  visible: boolean;
}

export function PixelMorphText({ text, onClick, title }: PixelMorphTextProps) {
  const wrapRef = useRef<HTMLButtonElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const displayedRef = useRef<string>(text);
  const rafRef = useRef<number | null>(null);
  const [cursor, setCursor] = useState<CursorPos>({ x: 0, y: 0, w: 12, h: 32, visible: false });

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const offscreen = document.createElement("canvas");
    const octx = offscreen.getContext("2d");
    if (!octx) return;

    const renderTextToOffscreen = (str: string) => {
      const availableW = Math.round(wrap.clientWidth || Math.min(760, window.innerWidth - 56));
      const w = Math.max(260, Math.min(760, availableW));
      let fontSize = Math.max(28, Math.min(58, Math.round(window.innerWidth * 0.044)));
      const dpr = Math.min(2, window.devicePixelRatio || 1);

      // Parse *highlighted* runs inside each explicit line
      type Run = { text: string; accent: boolean };
      const parsedLines: Run[][] = str.split("\n").map((rawLine) => {
        const parts = rawLine.split(/(\*[^*]+\*)/g).filter(Boolean);
        return parts.map((part) =>
          part.startsWith("*") && part.endsWith("*")
            ? { text: part.slice(1, -1), accent: true }
            : { text: part, accent: false }
        );
      });

      const measureWidest = (size: number) => {
        const pFont = `700 ${size}px "Pixelify Sans", monospace`;
        const sFont = `italic 500 ${Math.round(size * 0.96)}px "Newsreader", Georgia, serif`;
        let widest = 0;
        parsedLines.forEach((runs, idx) => {
          let lineW = 0;
          for (const run of runs) {
            octx.font = run.accent ? sFont : pFont;
            lineW += octx.measureText(run.text).width;
          }
          // Reserve room for the blinking pixel cursor on the final line
          if (idx === parsedLines.length - 1) {
            lineW += Math.round(size * 0.28) + 14;
          }
          if (lineW > widest) widest = lineW;
        });
        return widest;
      };

      // Auto-scale fontSize down so no line ever clips past the canvas edge
      const maxTextW = Math.max(200, w - 8);
      const widestAtDefault = measureWidest(fontSize);
      if (widestAtDefault > maxTextW) {
        fontSize = Math.max(18, Math.floor(fontSize * (maxTextW / widestAtDefault)));
        // Re-check once after rounding so subpixel widths never clip
        while (fontSize > 18 && measureWidest(fontSize) > maxTextW) {
          fontSize -= 1;
        }
      }

      const lineHeight = Math.round(fontSize * 1.14);
      const pixelFont = `700 ${fontSize}px "Pixelify Sans", monospace`;
      const serifFont = `italic 500 ${Math.round(fontSize * 0.96)}px "Newsreader", Georgia, serif`;

      const h = Math.max(lineHeight * 2 + 18, parsedLines.length * lineHeight + 18);
      offscreen.width = Math.round(w * dpr);
      offscreen.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;

      octx.setTransform(dpr, 0, 0, dpr, 0, 0);
      octx.clearRect(0, 0, w, h);
      octx.textBaseline = "top";

      let endX = 0;
      let endY = 6;

      parsedLines.forEach((runs, idx) => {
        const y = 6 + idx * lineHeight;
        let x = 0;
        for (const run of runs) {
          octx.font = run.accent ? serifFont : pixelFont;
          const yOffset = run.accent ? Math.round(fontSize * 0.03) : 0;
          // Crisp sunlit sky shadow (high contrast against bright clouds on mobile & desktop)
          octx.fillStyle = "rgba(12, 34, 68, 0.54)";
          octx.fillText(run.text, x + 2, y + yOffset + 3);
          octx.fillStyle = "rgba(12, 34, 68, 0.24)";
          octx.fillText(run.text, x + 1, y + yOffset + 1);
          // Accent run in warm sunlit yellow-cream Newsreader italic; others in crisp white Pixelify Sans
          octx.fillStyle = run.accent ? "#fff3c7" : "#ffffff";
          octx.fillText(run.text, x, y + yOffset);
          x += octx.measureText(run.text).width;
        }

        if (idx === parsedLines.length - 1) {
          endX = Math.round(x + 8);
          endY = Math.round(y + fontSize * 0.14);
        }
      });

      return {
        w,
        h,
        dpr,
        cursorX: endX,
        cursorY: endY,
        cursorW: Math.round(fontSize * 0.28),
        cursorH: Math.round(fontSize * 0.72)
      };
    };

    const drawAtBlockSize = (blockSize: number, alpha: number, dims: { w: number; h: number; dpr: number }) => {
      const { w, h, dpr } = dims;
      if (blockSize <= 1.05) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        ctx.imageSmoothingEnabled = true;
        ctx.globalAlpha = alpha;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(offscreen, 0, 0);
        return;
      }

      const bufW = Math.max(12, Math.round(w / blockSize));
      const bufH = Math.max(6, Math.round(h / blockSize));
      if (canvas.width !== bufW || canvas.height !== bufH) {
        canvas.width = bufW;
        canvas.height = bufH;
      }
      ctx.imageSmoothingEnabled = false;
      ctx.globalAlpha = alpha;
      ctx.clearRect(0, 0, bufW, bufH);
      ctx.drawImage(offscreen, 0, 0, offscreen.width, offscreen.height, 0, 0, bufW, bufH);
    };

    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    const prevText = displayedRef.current;

    const run = () => {
      if (reduced) {
        displayedRef.current = text;
        const dims = renderTextToOffscreen(text);
        drawAtBlockSize(1, 1, dims);
        setCursor({ x: dims.cursorX, y: dims.cursorY, w: dims.cursorW, h: dims.cursorH, visible: true });
        return;
      }

      setCursor((prev) => ({ ...prev, visible: false }));

      if (prevText === text) {
        const dims = renderTextToOffscreen(text);
        const start = performance.now();
        const dur = 520;
        const stepIn = (now: number) => {
          const p = Math.min(1, (now - start) / dur);
          const eased = 1 - Math.pow(1 - p, 2.2);
          const block = 1 + (1 - eased) * 18;
          drawAtBlockSize(block, 0.35 + eased * 0.65, dims);
          if (p < 1) {
            rafRef.current = requestAnimationFrame(stepIn);
          } else {
            drawAtBlockSize(1, 1, dims);
            setCursor({ x: dims.cursorX, y: dims.cursorY, w: dims.cursorW, h: dims.cursorH, visible: true });
            rafRef.current = null;
          }
        };
        rafRef.current = requestAnimationFrame(stepIn);
        return;
      }

      // Full Pixelate-Out -> Swap -> Depixelate-In Morph!
      const outDims = renderTextToOffscreen(prevText);
      const outDur = 360;
      const inDur = 480;
      const t0 = performance.now();
      let swapped = false;
      let inDims = outDims;

      const animate = (now: number) => {
        const elapsed = now - t0;

        if (elapsed < outDur) {
          const p = elapsed / outDur;
          const eased = p * p;
          const block = 1 + eased * 22;
          const alpha = 1 - eased * 0.72;
          drawAtBlockSize(block, alpha, outDims);
          rafRef.current = requestAnimationFrame(animate);
          return;
        }

        if (!swapped) {
          swapped = true;
          displayedRef.current = text;
          inDims = renderTextToOffscreen(text);
        }

        const pIn = Math.min(1, (elapsed - outDur) / inDur);
        const easedIn = 1 - Math.pow(1 - pIn, 2.4);
        const block = 1 + (1 - easedIn) * 22;
        const alpha = 0.28 + easedIn * 0.72;
        drawAtBlockSize(block, alpha, inDims);

        if (pIn < 1) {
          rafRef.current = requestAnimationFrame(animate);
        } else {
          drawAtBlockSize(1, 1, inDims);
          setCursor({ x: inDims.cursorX, y: inDims.cursorY, w: inDims.cursorW, h: inDims.cursorH, visible: true });
          rafRef.current = null;
        }
      };

      rafRef.current = requestAnimationFrame(animate);
    };

    if (document.fonts?.ready) {
      document.fonts.ready.then(run);
    } else {
      run();
    }

    let resizeTimer: number | null = null;
    const onResize = () => {
      if (resizeTimer) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        const dims = renderTextToOffscreen(displayedRef.current);
        drawAtBlockSize(1, 1, dims);
        setCursor({ x: dims.cursorX, y: dims.cursorY, w: dims.cursorW, h: dims.cursorH, visible: true });
      }, 120);
    };
    window.addEventListener("resize", onResize);

    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      if (resizeTimer) window.clearTimeout(resizeTimer);
      window.removeEventListener("resize", onResize);
    };
  }, [text]);

  return (
    <button
      ref={wrapRef}
      type="button"
      className="sky-line-btn"
      onClick={onClick}
      title={title}
      aria-label={text}
    >
      <canvas ref={canvasRef} className="sky-morph-canvas" />
      {cursor.visible && (
        <span
          className="sky-pixel-cursor"
          style={{
            left: `${cursor.x}px`,
            top: `${cursor.y}px`,
            width: `${cursor.w}px`,
            height: `${cursor.h}px`
          }}
          aria-hidden="true"
        />
      )}
    </button>
  );
}
