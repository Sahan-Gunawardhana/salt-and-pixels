import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ScrollDownIcon } from "./SilkyIcons";
import { PixelMorphText } from "./PixelMorphText";
import { PixelDitherEdge } from "./PixelDitherEdge";
import type { Season } from "./SeasonalAtmosphere";
import type { DaylightPhase } from "./SectionGreeter";

gsap.registerPlugin(ScrollTrigger);

// Changes every 30 mins by server clock (/api/server-time)
const SERVER_LINES = [
  "I should be doing\n*something* else...",
  "There's a bird\noutside *my window...*",
  "I used to\n*write* more...",
  "I wonder what the\n*neighbours* are cooking...",
  "I'd forgotten how much\nI liked *this song...*",
  "I have absolutely\n*nothing* to say today...",
  "I think I'll stay\n*here* for a while...",
  "Where did the\n*afternoon* go?...",
  "I had something\nto say *earlier...*",
  "Is it *Thursday*\nalready?...",
  "I miss having\na *garden...*",
  "I should probably\ngo to *bed...*",
  "I wonder who's\n*reading* this...",
  "I like it\n*here...*"
];

interface HeroMeadowProps {
  isNight: boolean;
  season: Season;
  daylight: DaylightPhase;
  onScrollDown: () => void;
}

export function HeroMeadow({ onScrollDown }: HeroMeadowProps) {
  const [lineIndex, setLineIndex] = useState(0);
  const stageRef = useRef<HTMLElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const mediaLayerRef = useRef<HTMLDivElement>(null);
  const skyTextRef = useRef<HTMLDivElement>(null);
  const cueRef = useRef<HTMLButtonElement>(null);

  // Sync line index strictly to the server's 30-minute clock (/api/server-time)
  useEffect(() => {
    let timerId: number | null = null;
    let cancelled = false;

    const syncWithServerClock = async () => {
      try {
        const res = await fetch("/api/server-time", { cache: "no-store" });
        if (!res.ok) return;
        const data: { slot: number; nextChangeInMs: number } = await res.json();
        if (cancelled) return;

        const normalized = ((data.slot % SERVER_LINES.length) + SERVER_LINES.length) % SERVER_LINES.length;
        setLineIndex(normalized);

        const waitMs = Math.max(1000, data.nextChangeInMs + 150);
        timerId = window.setTimeout(syncWithServerClock, waitMs);
      } catch {
        if (!cancelled) timerId = window.setTimeout(syncWithServerClock, 60_000);
      }
    };

    syncWithServerClock();

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    const frame = frameRef.current;
    const mediaLayer = mediaLayerRef.current;
    const skyText = skyTextRef.current;
    const cue = cueRef.current;
    if (!stage || !frame || !mediaLayer) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) return;

    const ctx = gsap.context(() => {
      // Pure translate3d parallax only (no scale/borderRadius mutations that force SVG re-rasterization)
      gsap.to(mediaLayer, {
        yPercent: 10,
        ease: "none",
        force3D: true,
        scrollTrigger: { trigger: stage, start: "top top", end: "bottom top", scrub: true }
      });

      if (skyText) {
        gsap.to(skyText, {
          y: -44,
          opacity: 0,
          ease: "none",
          force3D: true,
          scrollTrigger: { trigger: stage, start: "top top", end: "65% top", scrub: true }
        });
      }

      if (cue) {
        gsap.to(cue, {
          opacity: 0,
          y: -14,
          ease: "none",
          force3D: true,
          scrollTrigger: { trigger: stage, start: "top top", end: "25% top", scrub: true }
        });
      }
    }, stage);

    return () => ctx.revert();
  }, []);

  return (
    <section ref={stageRef} className="hero-stage" id="hero" aria-label="Sunlit meadow">
      <div ref={frameRef} className="hero-frame">
        <div className="hero-media">
          <div ref={mediaLayerRef} className="hero-media-parallax">
            {/* Base static pixel SVG — rasterized once onto GPU (0% CPU per frame) */}
            <img
              src="/assets/hero-layer-base.svg"
              alt="Pixel-art meadow"
              className="hero-img hero-layer-base"
              fetchPriority="high"
              decoding="async"
            />

            {/* GPU-composited slowly drifting clouds (seamless twin pair per altitude) */}
            <div className="hero-gpu-clouds hero-gpu-clouds-lower" aria-hidden="true">
              <img src="/assets/hero-layer-clouds-lower.svg?v=3" alt="" className="hero-img" decoding="async" />
              <img src="/assets/hero-layer-clouds-lower.svg?v=3" alt="" className="hero-img hero-cloud-twin" decoding="async" />
            </div>
            <div className="hero-gpu-clouds hero-gpu-clouds-upper" aria-hidden="true">
              <img src="/assets/hero-layer-clouds-upper.svg?v=3" alt="" className="hero-img" decoding="async" />
              <img src="/assets/hero-layer-clouds-upper.svg?v=3" alt="" className="hero-img hero-cloud-twin" decoding="async" />
            </div>

            {/* GPU-composited smooth rising coffee smoke (3 staggered waves) */}
            <img src="/assets/hero-layer-steam.svg" alt="" className="hero-img hero-gpu-steam hero-gpu-steam-1" aria-hidden="true" decoding="async" />
            <img src="/assets/hero-layer-steam.svg" alt="" className="hero-img hero-gpu-steam hero-gpu-steam-2" aria-hidden="true" decoding="async" />
            <img src="/assets/hero-layer-steam.svg" alt="" className="hero-img hero-gpu-steam hero-gpu-steam-3" aria-hidden="true" decoding="async" />

            {/* GPU-composited hovering bee & butterfly */}
            <img src="/assets/hero-layer-bee.svg" alt="" className="hero-img hero-gpu-bee" aria-hidden="true" decoding="async" />
            <img src="/assets/hero-layer-bfly.svg" alt="" className="hero-img hero-gpu-bfly" aria-hidden="true" decoding="async" />
          </div>

          <div className="hero-crt-scanlines" aria-hidden="true" />
          <div className="hero-sunlight" aria-hidden="true" />
        </div>

        {/* Classic Two-Line Pixel Morph Headline */}
        {SERVER_LINES[lineIndex] && (
          <div ref={skyTextRef} className="meadow-sky-note">
            <PixelMorphText
              text={SERVER_LINES[lineIndex]}
              onClick={() => setLineIndex((prev) => (prev + 1) % SERVER_LINES.length)}
            />
          </div>
        )}

        <button
          ref={cueRef}
          type="button"
          className="meadow-scroll-cue"
          onClick={onScrollDown}
          aria-label="Scroll to latest essay"
        >
          <ScrollDownIcon size={17} />
        </button>

        {/* Crisp 4×4 Bayer pixel-art dithering dissolving the meadow into the page */}
        <PixelDitherEdge direction="up" className="hero-dither-edge" />
      </div>
    </section>
  );
}
