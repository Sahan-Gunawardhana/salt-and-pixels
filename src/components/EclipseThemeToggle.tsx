import type React from "react";
import { useEffect, useId, useRef, useState } from "react";

interface EclipseThemeToggleProps {
  isNight: boolean;
  onToggle: (e: React.MouseEvent<HTMLButtonElement>) => void;
  className?: string;
}

const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function lerpRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number
): string {
  const u = clamp(t);
  const r = Math.round(a[0] + (b[0] - a[0]) * u);
  const g = Math.round(a[1] + (b[1] - a[1]) * u);
  const bl = Math.round(a[2] + (b[2] - a[2]) * u);
  return `rgb(${r}, ${g}, ${bl})`;
}

// Story-paced timeline (p = 0 Night/Moon on left -> p = 0.45..0.52 Held Totality -> p = 1 Day/Sun on right)
function paceAt(p: number): number {
  const holdIn = smoothstep(0.30, 0.39, p);
  const holdOut = smoothstep(0.52, 0.59, p);
  const inHold = holdIn * (1 - holdOut);
  const basePace = p < 0.46 ? 1.65 : 1.15;
  return basePace * (1 - inHold) + 0.21 * inHold;
}

// Fluid S-curve knob travel with a gentle unhurried drift across totality
function knobPose(p: number): number {
  const u = smoothstep(0.01, 0.99, p);
  const c = 0.46;
  if (u <= c) {
    const t = u / c;
    return 0.5 * (1 - Math.pow(1 - t, 1.65));
  }
  const t = (u - c) / (1 - c);
  return 0.5 + 0.5 * Math.pow(t, 1.45);
}

const RAY_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315];

// Palette endpoints for continuous (zero-pop) celestial color interpolation
const NIGHT_MOON: [number, number, number] = [232, 239, 250]; // soft silver-ivory
const ECLIPSE_WHITE: [number, number, number] = [255, 248, 226]; // warm luminous corona white
const DAY_HONEY: [number, number, number] = [232, 162, 46]; // warm sunlit honey gold

export function EclipseThemeToggle({
  isNight,
  onToggle,
  className = ""
}: EclipseThemeToggleProps) {
  const maskId = useId();
  const glowId = useId();
  const flareId = useId();
  const targetP = isNight ? 0 : 1;

  const stateRef = useRef({
    p: targetP,
    v: 0,
    k: knobPose(targetP),
    kv: 0
  });
  const [frame, setFrame] = useState(() => ({
    p: targetP,
    k: knobPose(targetP)
  }));

  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startP: number;
  }>({ active: false, moved: false, startX: 0, startP: targetP });
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (dragging) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      stateRef.current = { p: targetP, v: 0, k: knobPose(targetP), kv: 0 };
      setFrame({ p: targetP, k: knobPose(targetP) });
      return;
    }

    let rafId = 0;
    let last = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.04, (now - last) / 1000);
      last = now;

      const st = stateRef.current;
      const dist = targetP - st.p;
      const dir = Math.sign(dist);

      const absDist = Math.abs(dist);
      const landVel = dist * 8.2;
      const desiredVel =
        absDist < 0.09 ? landVel : dir * paceAt(clamp(st.p + st.v * 0.03));
      const accel = clamp((desiredVel - st.v) * 18, -22, 22);
      st.v += accel * dt;
      st.p = clamp(st.p + st.v * dt);

      // Smoothly damped liquid spring (zeta 0.84 -> silky settle, zero jitter)
      const kTarget = knobPose(clamp(st.p + st.v * 0.025));
      const omega = 16;
      const zeta = 0.84;
      const kAcc = omega * omega * (kTarget - st.k) - 2 * zeta * omega * st.kv;
      st.kv += kAcc * dt;
      st.k += st.kv * dt;

      const settled =
        Math.abs(targetP - st.p) < 0.0012 &&
        Math.abs(st.v) < 0.004 &&
        Math.abs(knobPose(targetP) - st.k) < 0.0012 &&
        Math.abs(st.kv) < 0.004;

      if (settled) {
        st.p = targetP;
        st.v = 0;
        st.k = knobPose(targetP);
        st.kv = 0;
        setFrame({ p: st.p, k: st.k });
        return;
      }

      setFrame({ p: st.p, k: st.k });
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [targetP, dragging]);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startP: stateRef.current.p
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    if (Math.abs(dx) > 4) {
      dragRef.current.moved = true;
      setDragging(true);
    }
    if (dragRef.current.moved) {
      const nextP = clamp(dragRef.current.startP + dx / 40);
      const nextK = knobPose(nextP);
      stateRef.current = { p: nextP, v: 0, k: nextK, kv: 0 };
      setFrame({ p: nextP, k: nextK });
    }
  };

  const finishDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragRef.current.active) return;
    const wasMoved = dragRef.current.moved;
    const finalP = stateRef.current.p;
    dragRef.current.active = false;
    setDragging(false);

    if (wasMoved) {
      const wantNight = finalP < 0.5;
      if (wantNight !== isNight) {
        onToggle(e as unknown as React.MouseEvent<HTMLButtonElement>);
      }
      window.setTimeout(() => {
        dragRef.current.moved = false;
      }, 0);
    }
  };

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (dragRef.current.moved) return;
    onToggle(e);
  };

  const { p, k } = frame;

  // Smooth umbra path across the celestial sphere (r = 5.8)
  // p=0 (Night): offset -> crisp crescent moon
  // p=0.44..0.52 (Totality): dead center, umbraR = 5.38 -> dramatic razor-thin glowing solar eclipse ring!
  // p=0.52..0.72 (Day): umbra slides cleanly away -> full warm sun
  let umbraX = 0;
  let umbraY = 0;
  let umbraR = 5.38;
  if (p < 0.45) {
    const t = smoothstep(0.02, 0.45, p);
    umbraX = 3.75 * (1 - t);
    umbraY = -2.25 * (1 - t);
    umbraR = 5.05 + 0.33 * t;
  } else if (p <= 0.52) {
    umbraX = 0;
    umbraY = 0;
    umbraR = 5.38;
  } else {
    const t = smoothstep(0.52, 0.72, p);
    umbraX = -12.0 * t;
    umbraY = 3.2 * t;
    umbraR = 5.38 * (1 - 0.32 * t);
  }

  // Vivid corona bloom peaking across totality (p = 0.34..0.58)
  const corona = smoothstep(0.26, 0.44, p) * (1 - smoothstep(0.53, 0.68, p));

  // Soft pearlescent diamond-ring flash peaking right at p = 0.51
  const flareWidth = p < 0.51 ? 0.032 : 0.068;
  const diamond = Math.exp(-Math.pow((p - 0.51) / flareWidth, 2));

  // Soft rounded sun beads unfurling cleanly after totality
  const rays = smoothstep(0.60, 0.90, p);

  // Continuous color morph (Night silver -> Incandescent Eclipse white-gold -> Day warm honey)
  const coreFill =
    p <= 0.5
      ? lerpRgb(NIGHT_MOON, ECLIPSE_WHITE, smoothstep(0.18, 0.45, p))
      : lerpRgb(ECLIPSE_WHITE, DAY_HONEY, smoothstep(0.54, 0.86, p));

  // Knob travel inside 60px pill (padding 3px, knob 26px -> 3 + 28 + 26 + 3 = 60px)
  const knobX = k * 28;

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isNight}
      aria-label={isNight ? "Switch to day theme" : "Switch to night theme"}
      title={isNight ? "Switch to day" : "Switch to night"}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onClick={handleClick}
      style={
        {
          "--ep": p,
          "--ec": corona,
          "--ed": diamond
        } as React.CSSProperties
      }
      className={`eclipse-pill-toggle ${isNight ? "is-night" : "is-day"} ${className}`.trim()}
    >
      <span className="eclipse-track-dark" aria-hidden="true" />
      <span className="eclipse-track-glow" aria-hidden="true" />
      <span className="eclipse-glass-sheen" aria-hidden="true" />

      <span
        className="eclipse-lens-knob"
        aria-hidden="true"
        style={{ transform: `translate3d(${knobX.toFixed(2)}px, 0, 0)` }}
      >
        <svg className="eclipse-svg" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <defs>
            <mask id={maskId}>
              <rect x="0" y="0" width="24" height="24" fill="white" />
              <circle
                cx={12 + umbraX}
                cy={12 + umbraY}
                r={Math.max(0, umbraR)}
                fill="black"
              />
            </mask>
            <radialGradient id={glowId} cx="50%" cy="50%" r="50%">
              <stop offset="42%" stopColor="#fff7dc" stopOpacity="1" />
              <stop offset="68%" stopColor="#ffb94e" stopOpacity="0.62" />
              <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
            </radialGradient>
            <radialGradient id={flareId} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="1" />
              <stop offset="45%" stopColor="#fff3cc" stopOpacity="0.88" />
              <stop offset="100%" stopColor="#ffd17a" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* Warm eclipse corona halo */}
          <circle
            cx="12"
            cy="12"
            r={7.2 + corona * 4.8 + rays * 1.8}
            fill={`url(#${glowId})`}
            opacity={corona * 0.98 + diamond * 0.55 + rays * 0.28}
          />

          {/* Dark eclipsing moon silhouette visible during totality for unmistakable contrast */}
          {corona > 0.02 && (
            <circle
              cx={12 + umbraX}
              cy={12 + umbraY}
              r={Math.max(0, umbraR - 0.15)}
              fill="#0b101c"
              opacity={corona * 0.96}
            />
          )}

          {/* Soft rounded sunlit beads (instead of sharp spiky rays) */}
          {rays > 0.01 && (
            <g fill="#e59c24" opacity={rays * 0.88}>
              {RAY_ANGLES.map((deg) => {
                const rad = (deg * Math.PI) / 180;
                const dist = 7.4 + 1.45 * rays;
                return (
                  <circle
                    key={deg}
                    cx={12 + Math.cos(rad) * dist}
                    cy={12 + Math.sin(rad) * dist}
                    r={0.85 * rays}
                  />
                );
              })}
            </g>
          )}

          {/* Celestial sphere carved by the gliding umbra into crescent -> hairline eclipse ring -> sun */}
          <circle
            cx="12"
            cy="12"
            r="5.8"
            fill={coreFill}
            mask={`url(#${maskId})`}
          />

          {/* Soft pearlescent diamond-ring bloom on the upper-right rim */}
          {diamond > 0.02 && (
            <circle
              cx="16.2"
              cy="8.0"
              r={1.8 + diamond * 3.8}
              fill={`url(#${flareId})`}
              opacity={diamond}
            />
          )}
        </svg>
      </span>
    </button>
  );
}
