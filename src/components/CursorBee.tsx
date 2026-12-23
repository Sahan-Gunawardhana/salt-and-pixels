import { useEffect, useRef } from "react";

export function CursorBee() {
  const beeRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    if (reduced || coarse) return;

    const el = beeRef.current;
    if (!el) return;

    let targetX = -100;
    let targetY = -100;
    let curX = -100;
    let curY = -100;
    let facing = 1;
    let rafId: number | null = null;
    let visible = false;

    const step = () => {
      const dx = targetX - curX;
      const dy = targetY - curY;
      const dist = Math.hypot(dx, dy);

      curX += dx * 0.11;
      curY += dy * 0.11;

      if (Math.abs(dx) > 0.8) {
        facing = dx >= 0 ? 1 : -1;
      }

      const tilt = Math.max(-18, Math.min(18, dy * 0.14)) * facing;
      el.style.transform = `translate3d(${curX}px, ${curY}px, 0) scaleX(${facing}) rotate(${tilt}deg)`;

      if (dist > 0.6) {
        rafId = requestAnimationFrame(step);
      } else {
        rafId = null;
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      // Trail slightly behind and above the pointer so it never blocks clicks
      targetX = e.clientX - 24;
      targetY = e.clientY - 22;

      if (!visible) {
        visible = true;
        curX = targetX;
        curY = targetY;
        el.style.opacity = "1";
      }

      if (rafId === null) {
        rafId = requestAnimationFrame(step);
      }
    };

    const onPointerLeave = () => {
      visible = false;
      el.style.opacity = "0";
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("mouseleave", onPointerLeave);

    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("mouseleave", onPointerLeave);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div ref={beeRef} className="cursor-bee" aria-hidden="true">
      <svg
        width="26"
        height="22"
        viewBox="0 0 13 11"
        shapeRendering="crispEdges"
        className="cursor-bee-svg"
      >
        {/* Fluttering 16-bit Wings */}
        <g className="bee-wings">
          <rect x="4" y="0" width="3" height="2" fill="#ffffff" fillOpacity="0.9" />
          <rect x="7" y="1" width="2" height="2" fill="#dff0ff" fillOpacity="0.88" />
          <rect x="3" y="1" width="1" height="2" fill="#dff0ff" fillOpacity="0.82" />
        </g>

        {/* Outline / Body */}
        <rect x="3" y="3" width="7" height="1" fill="#1a1c1e" />
        <rect x="2" y="4" width="1" height="4" fill="#1a1c1e" />
        <rect x="10" y="4" width="1" height="4" fill="#1a1c1e" />
        <rect x="3" y="8" width="7" height="1" fill="#1a1c1e" />

        {/* Stinger */}
        <rect x="1" y="6" width="1" height="1" fill="#1a1c1e" />

        {/* Warm Sunlit Yellow + Ink Stripes */}
        <rect x="3" y="4" width="2" height="4" fill="#f7c948" />
        <rect x="5" y="4" width="1" height="4" fill="#1a1c1e" />
        <rect x="6" y="4" width="2" height="4" fill="#fce99f" />
        <rect x="8" y="4" width="1" height="4" fill="#1a1c1e" />
        <rect x="9" y="4" width="1" height="4" fill="#f7c948" />

        {/* Tiny Eye & Cheek */}
        <rect x="9" y="5" width="1" height="1" fill="#1a1c1e" />
        <rect x="9" y="7" width="1" height="1" fill="#f29b7e" />
      </svg>
    </div>
  );
}
