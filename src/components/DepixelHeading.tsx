import { useEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

interface DepixelHeadingProps {
  as?: "h2" | "h3";
  text: string;
  className?: string;
  maxBlock?: number;
}

export function DepixelHeading({
  as = "h2",
  text,
  className = "",
  maxBlock = 16
}: DepixelHeadingProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const heading = headingRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !heading || !canvas) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      canvas.style.opacity = "0";
      heading.style.opacity = "1";
      return;
    }

    const ctx = canvas.getContext("2d");
    const offscreen = document.createElement("canvas");
    const octx = offscreen.getContext("2d");
    if (!ctx || !octx) return;

    let cachedW = 0;
    let cachedH = 0;
    let lastBlock = -1;
    let currentProgress = 0;
    let ready = false;

    const rasterizeHeading = () => {
      const style = window.getComputedStyle(heading);
      const rect = heading.getBoundingClientRect();
      const fontSize = parseFloat(style.fontSize) || 40;
      const lineHeight = parseFloat(style.lineHeight) || fontSize * 1.15;

      cachedW = Math.max(120, Math.ceil(rect.width));
      cachedH = Math.max(36, Math.ceil(rect.height) + 6);
      const dpr = Math.min(2, window.devicePixelRatio || 1);

      offscreen.width = Math.round(cachedW * dpr);
      offscreen.height = Math.round(cachedH * dpr);
      octx.setTransform(dpr, 0, 0, dpr, 0, 0);
      octx.clearRect(0, 0, cachedW, cachedH);

      const isNight = document.documentElement.getAttribute("data-theme") === "night";
      octx.font = `${style.fontStyle} ${style.fontWeight} ${fontSize}px ${style.fontFamily}`;
      octx.fillStyle = isNight ? "#ffffff" : style.color || "#1a1c1e";
      octx.textBaseline = "top";

      // Match the exact line count of the real DOM heading so single-line headings
      // like "Recent writing" never accidentally wrap off the bottom of the canvas.
      const isSingleLine = rect.height <= lineHeight * 1.45;
      const lines: string[] = [];

      if (isSingleLine) {
        lines.push(text);
      } else {
        const words = text.split(" ");
        let current = "";
        for (const word of words) {
          const test = current ? `${current} ${word}` : word;
          if (octx.measureText(test).width > cachedW * 1.04 && current) {
            lines.push(current);
            current = word;
          } else {
            current = test;
          }
        }
        if (current) lines.push(current);
      }

      lines.forEach((line, i) => {
        // Clamp to cachedW so slight canvas vs CSS letter-spacing differences never clip
        octx.fillText(line, 0, i * lineHeight, cachedW);
      });

      ready = true;
      lastBlock = -1;
      draw(currentProgress);
    };

    const draw = (progress: number) => {
      currentProgress = progress;
      if (!ready) return;

      if (progress >= 0.96) {
        canvas.style.opacity = "0";
        heading.style.opacity = "1";
        lastBlock = 1;
        return;
      }

      const headingAlpha = Math.max(0, (progress - 0.72) / 0.24);
      const canvasAlpha = 1 - headingAlpha;
      heading.style.opacity = headingAlpha.toFixed(3);
      canvas.style.opacity = canvasAlpha.toFixed(3);

      const blockSize = Math.max(2, Math.round(2 + Math.pow(1 - progress, 1.35) * (maxBlock - 2)));
      if (lastBlock === blockSize) return;
      lastBlock = blockSize;

      const bufW = Math.max(10, Math.round(cachedW / blockSize));
      const bufH = Math.max(4, Math.round(cachedH / blockSize));
      if (canvas.width !== bufW || canvas.height !== bufH) {
        canvas.width = bufW;
        canvas.height = bufH;
      }

      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, bufW, bufH);
      ctx.drawImage(offscreen, 0, 0, offscreen.width, offscreen.height, 0, 0, bufW, bufH);
    };

    const st = ScrollTrigger.create({
      trigger: wrap,
      start: "top 95%",
      end: "clamp(top 52%)",
      scrub: true,
      onUpdate: (self) => draw(self.progress)
    });

    if (document.fonts?.ready) {
      document.fonts.ready.then(() => {
        rasterizeHeading();
        draw(st.progress);
      });
    } else {
      rasterizeHeading();
      draw(st.progress);
    }

    const onResize = () => rasterizeHeading();
    window.addEventListener("resize", onResize);

    // Re-rasterize when Day/Night theme changes so canvas pixels switch to crisp white in dark mode
    let themeRaf = 0;
    const themeObserver = new MutationObserver(() => {
      rasterizeHeading();
      cancelAnimationFrame(themeRaf);
      themeRaf = requestAnimationFrame(() => rasterizeHeading());
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"]
    });

    return () => {
      cancelAnimationFrame(themeRaf);
      window.removeEventListener("resize", onResize);
      themeObserver.disconnect();
      st.kill();
      heading.style.opacity = "1";
    };
  }, [text, maxBlock]);

  const Tag = as;

  return (
    <div ref={wrapRef} className="depixel-heading-wrap">
      <Tag ref={headingRef} className={className}>
        {text}
      </Tag>
      <canvas ref={canvasRef} className="depixel-heading-canvas" aria-hidden="true" />
    </div>
  );
}
