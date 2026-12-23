import { useEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

interface DepixelImageProps {
  src: string;
  alt: string;
  width: number;
  height: number;
  className?: string;
  maxBlock?: number;
}

export function DepixelImage({
  src,
  alt,
  width,
  height,
  className = "",
  maxBlock = 34
}: DepixelImageProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const frame = frameRef.current;
    const imgEl = imgRef.current;
    const canvas = canvasRef.current;
    if (!frame || !imgEl || !canvas) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) {
      canvas.style.opacity = "0";
      return;
    }

    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;

    const loader = new Image();
    loader.decoding = "async";
    let loaded = false;
    let lastBlock = -1;
    let currentProgress = 0;

    let cachedW = Math.max(1, Math.round(frame.clientWidth));
    let cachedH = Math.max(1, Math.round(frame.clientHeight));

    const draw = (progress: number) => {
      currentProgress = progress;
      if (!loaded) return;
      if (progress >= 0.99) {
        canvas.style.opacity = "0";
        lastBlock = 1;
        return;
      }

      const alpha = Math.max(0, Math.min(1, Math.pow(1 - progress, 0.7)));
      canvas.style.opacity = alpha.toFixed(3);

      const blockSize = Math.max(2, Math.round(2 + Math.pow(1 - progress, 1.4) * (maxBlock - 2)));
      if (lastBlock === blockSize) return;
      lastBlock = blockSize;

      const bufW = Math.max(8, Math.round(cachedW / blockSize));
      const bufH = Math.max(8, Math.round(cachedH / blockSize));
      if (canvas.width !== bufW || canvas.height !== bufH) {
        canvas.width = bufW;
        canvas.height = bufH;
      }

      ctx.imageSmoothingEnabled = false;
      const scale = Math.max(bufW / loader.naturalWidth, bufH / loader.naturalHeight);
      const drawW = loader.naturalWidth * scale;
      const drawH = loader.naturalHeight * scale;
      ctx.drawImage(loader, (bufW - drawW) / 2, (bufH - drawH) / 2, drawW, drawH);
    };

    loader.onload = () => {
      loaded = true;
      lastBlock = -1;
      draw(currentProgress);
    };
    loader.src = src;

    const st = ScrollTrigger.create({
      trigger: frame,
      start: "top 95%",
      end: "clamp(top 36%)",
      scrub: true,
      onUpdate: (self) => draw(self.progress)
    });

    const parallaxTween = gsap.fromTo(
      imgEl,
      { scale: 1.1, yPercent: -4 },
      {
        scale: 1,
        yPercent: 4,
        ease: "none",
        scrollTrigger: {
          trigger: frame,
          start: "top bottom",
          end: "bottom top",
          scrub: true
        }
      }
    );

    const onResize = () => {
      cachedW = Math.max(1, Math.round(frame.clientWidth));
      cachedH = Math.max(1, Math.round(frame.clientHeight));
      lastBlock = -1;
      draw(currentProgress);
    };
    window.addEventListener("resize", onResize);

    return () => {
      window.removeEventListener("resize", onResize);
      st.kill();
      parallaxTween.scrollTrigger?.kill();
      parallaxTween.kill();
    };
  }, [src, maxBlock]);

  return (
    <div ref={frameRef} className={`depixel-frame ${className}`}>
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        width={width}
        height={height}
        loading="lazy"
        decoding="async"
        className="parallax-img"
      />
      <canvas ref={canvasRef} className="depixel-canvas" aria-hidden="true" />
    </div>
  );
}
