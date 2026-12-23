import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";

type EggKind = "cat" | "dog" | "duck";

const EGG_SEQUENCE: EggKind[] = ["cat", "dog", "duck"];
const EGG_DURATION_MS = 5200;

/**
 * Lordicon Wired-Flat style animated Cat:
 * Warm flat ginger/cream fills, crisp rounded dark outlines,
 * swaying tail, twitching ears & whiskers, and happy blinking eyes.
 */
function WiredFlatCat() {
  return (
    <motion.div
      className="egg-cameo egg-cameo-left"
      initial={{ y: 76, opacity: 0, scale: 0.9 }}
      animate={{ y: [76, 0, 0, 76], opacity: [0, 1, 1, 0], scale: [0.9, 1, 1, 0.92] }}
      transition={{ duration: 5.1, times: [0, 0.14, 0.84, 1], ease: [0.16, 1, 0.3, 1] }}
    >
      <motion.span
        className="egg-bubble"
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: [0, 0, 0.9, 0.9, 0], y: [6, 6, -2, -4, -8] }}
        transition={{ duration: 5.1, times: [0, 0.2, 0.3, 0.72, 0.85] }}
      >
        purr
      </motion.span>

      <svg width="68" height="68" viewBox="0 0 64 64" fill="none" className="wired-flat-svg">
        {/* Swaying Tail */}
        <motion.path
          d="M46 47 C56 46, 58 34, 52 28"
          stroke="#f3a65e"
          strokeWidth="6"
          strokeLinecap="round"
          style={{ transformOrigin: "46px 47px" }}
          animate={{ rotate: [0, 14, -8, 12, 0] }}
          transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
        />
        <motion.path
          d="M46 47 C56 46, 58 34, 52 28"
          stroke="#1a1c1e"
          strokeWidth="2.2"
          strokeLinecap="round"
          style={{ transformOrigin: "46px 47px" }}
          animate={{ rotate: [0, 14, -8, 12, 0] }}
          transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
        />

        {/* Body */}
        <path
          d="M19 54 C19 40, 23 34, 32 34 C41 34, 45 40, 45 54 Z"
          fill="#f7be7c"
          stroke="#1a1c1e"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        {/* Cream Belly Patch */}
        <ellipse cx="32" cy="47" rx="7" ry="6" fill="#fff5e4" />

        {/* Collar & Bell */}
        <path d="M23 36 Q32 40 41 36" stroke="#d95d39" strokeWidth="3.2" strokeLinecap="round" />
        <circle cx="32" cy="39" r="2.6" fill="#f7c948" stroke="#1a1c1e" strokeWidth="1.6" />

        {/* Head Group (gentle curious tilt) */}
        <motion.g
          style={{ transformOrigin: "32px 32px" }}
          animate={{ rotate: [0, -5, 4, -2, 0] }}
          transition={{ duration: 3.4, repeat: Infinity, ease: "easeInOut" }}
        >
          {/* Left Ear */}
          <motion.g
            style={{ transformOrigin: "22px 20px" }}
            animate={{ rotate: [0, -9, 0, 0] }}
            transition={{ duration: 2.4, repeat: Infinity, times: [0, 0.12, 0.26, 1] }}
          >
            <path d="M18 24 L17 11 L27 17 Z" fill="#f7be7c" stroke="#1a1c1e" strokeWidth="2.2" strokeLinejoin="round" />
            <path d="M20 21 L19.5 14.5 L24.5 18 Z" fill="#f5a3a3" />
          </motion.g>

          {/* Right Ear */}
          <motion.g
            style={{ transformOrigin: "42px 20px" }}
            animate={{ rotate: [0, 0, 8, 0] }}
            transition={{ duration: 2.8, repeat: Infinity, times: [0, 0.55, 0.68, 0.82] }}
          >
            <path d="M46 24 L47 11 L37 17 Z" fill="#f7be7c" stroke="#1a1c1e" strokeWidth="2.2" strokeLinejoin="round" />
            <path d="M44 21 L44.5 14.5 L39.5 18 Z" fill="#f5a3a3" />
          </motion.g>

          {/* Face */}
          <ellipse cx="32" cy="26" rx="14.5" ry="11.5" fill="#f7be7c" stroke="#1a1c1e" strokeWidth="2.2" />
          {/* Forehead Tabby Stripes */}
          <path d="M32 15 V19 M28 16 L29 19 M36 16 L35 19" stroke="#d9873e" strokeWidth="2" strokeLinecap="round" />

          {/* Blinking Eyes */}
          <motion.g
            style={{ transformOrigin: "32px 25px" }}
            animate={{ scaleY: [1, 1, 0.12, 1, 1] }}
            transition={{ duration: 2.8, repeat: Infinity, times: [0, 0.44, 0.49, 0.54, 1] }}
          >
            <circle cx="26.5" cy="25.5" r="2.1" fill="#1a1c1e" />
            <circle cx="37.5" cy="25.5" r="2.1" fill="#1a1c1e" />
            <circle cx="27.2" cy="24.8" r="0.7" fill="#ffffff" />
            <circle cx="38.2" cy="24.8" r="0.7" fill="#ffffff" />
          </motion.g>

          {/* Rosy Cheeks, Nose & Smile */}
          <ellipse cx="22.5" cy="28.5" rx="2.3" ry="1.3" fill="#f5a3a3" opacity="0.75" />
          <ellipse cx="41.5" cy="28.5" rx="2.3" ry="1.3" fill="#f5a3a3" opacity="0.75" />
          <path d="M30.5 28 L33.5 28 L32 29.8 Z" fill="#e07a7a" />
          <path d="M29.2 31 Q30.6 32.5 32 30.8 Q33.4 32.5 34.8 31" stroke="#1a1c1e" strokeWidth="1.6" strokeLinecap="round" fill="none" />

          {/* Whiskers */}
          <path d="M13 26 H19 M14 29.5 L19.5 28.5 M51 26 H45 M50 29.5 L44.5 28.5" stroke="#1a1c1e" strokeWidth="1.5" strokeLinecap="round" />
        </motion.g>

        {/* Front Paws */}
        <ellipse cx="26" cy="54" rx="4" ry="2.6" fill="#fff5e4" stroke="#1a1c1e" strokeWidth="2" />
        <ellipse cx="38" cy="54" rx="4" ry="2.6" fill="#fff5e4" stroke="#1a1c1e" strokeWidth="2" />
      </svg>
    </motion.div>
  );
}

/**
 * Lordicon Wired-Flat style animated Dog:
 * Happy wagging tail, bouncing floppy ears, bobbing pink tongue, and warm sunlit palette.
 */
function WiredFlatDog() {
  return (
    <motion.div
      className="egg-cameo egg-cameo-right"
      initial={{ y: 76, opacity: 0, scale: 0.9 }}
      animate={{ y: [76, 0, 0, 76], opacity: [0, 1, 1, 0], scale: [0.9, 1, 1, 0.92] }}
      transition={{ duration: 5.1, times: [0, 0.14, 0.84, 1], ease: [0.16, 1, 0.3, 1] }}
    >
      <motion.span
        className="egg-bubble"
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: [0, 0, 0.9, 0.9, 0], y: [6, 6, -2, -4, -8] }}
        transition={{ duration: 5.1, times: [0, 0.22, 0.32, 0.72, 0.85] }}
      >
        woof!
      </motion.span>

      <svg width="68" height="68" viewBox="0 0 64 64" fill="none" className="wired-flat-svg">
        {/* Rapidly Wagging Tail */}
        <motion.path
          d="M45 45 Q55 39 54 30"
          stroke="#d98b54"
          strokeWidth="6"
          strokeLinecap="round"
          style={{ transformOrigin: "45px 45px" }}
          animate={{ rotate: [-14, 22, -14] }}
          transition={{ duration: 0.36, repeat: Infinity, ease: "easeInOut" }}
        />
        <motion.path
          d="M45 45 Q55 39 54 30"
          stroke="#1a1c1e"
          strokeWidth="2.2"
          strokeLinecap="round"
          style={{ transformOrigin: "45px 45px" }}
          animate={{ rotate: [-14, 22, -14] }}
          transition={{ duration: 0.36, repeat: Infinity, ease: "easeInOut" }}
        />

        {/* Body */}
        <path
          d="M19 54 C19 41, 23 35, 32 35 C41 35, 45 41, 45 54 Z"
          fill="#e6a26e"
          stroke="#1a1c1e"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <ellipse cx="32" cy="47" rx="7" ry="6" fill="#fff6e8" />

        {/* Sky-Blue Collar */}
        <path d="M23 37 Q32 41 41 37" stroke="#2d82cf" strokeWidth="3.4" strokeLinecap="round" />
        <circle cx="32" cy="40.5" r="2.4" fill="#f7c948" stroke="#1a1c1e" strokeWidth="1.5" />

        {/* Head with Happy Bounce */}
        <motion.g
          style={{ transformOrigin: "32px 26px" }}
          animate={{ y: [0, -2.5, 0], rotate: [0, 3, -3, 0] }}
          transition={{ duration: 0.9, repeat: Infinity, ease: "easeInOut" }}
        >
          {/* Floppy Left Ear */}
          <motion.path
            d="M18 20 C12 21, 11 31, 15 34 C18 35, 20 31, 20 26 Z"
            fill="#b86b38"
            stroke="#1a1c1e"
            strokeWidth="2.2"
            strokeLinejoin="round"
            style={{ transformOrigin: "18px 20px" }}
            animate={{ rotate: [0, 12, 0] }}
            transition={{ duration: 0.45, repeat: Infinity, ease: "easeInOut" }}
          />
          {/* Floppy Right Ear */}
          <motion.path
            d="M46 20 C52 21, 53 31, 49 34 C46 35, 44 31, 44 26 Z"
            fill="#b86b38"
            stroke="#1a1c1e"
            strokeWidth="2.2"
            strokeLinejoin="round"
            style={{ transformOrigin: "46px 20px" }}
            animate={{ rotate: [0, -12, 0] }}
            transition={{ duration: 0.45, repeat: Infinity, ease: "easeInOut" }}
          />

          {/* Face */}
          <rect x="18" y="15" width="28" height="22" rx="11" fill="#e6a26e" stroke="#1a1c1e" strokeWidth="2.2" />
          {/* Cream Snout */}
          <ellipse cx="32" cy="29.5" rx="7.5" ry="5.2" fill="#fff6e8" />

          {/* Happy Panting Tongue */}
          <motion.path
            d="M29.8 32.5 C29.8 36.8, 34.2 36.8, 34.2 32.5 Z"
            fill="#f07d88"
            stroke="#1a1c1e"
            strokeWidth="1.6"
            style={{ transformOrigin: "32px 32.5px" }}
            animate={{ scaleY: [0.85, 1.18, 0.85] }}
            transition={{ duration: 0.42, repeat: Infinity, ease: "easeInOut" }}
          />

          {/* Eyes */}
          <circle cx="25.8" cy="23.5" r="2.1" fill="#1a1c1e" />
          <circle cx="38.2" cy="23.5" r="2.1" fill="#1a1c1e" />
          <circle cx="26.5" cy="22.8" r="0.7" fill="#ffffff" />
          <circle cx="38.9" cy="22.8" r="0.7" fill="#ffffff" />

          {/* Nose & Mouth */}
          <ellipse cx="32" cy="28" rx="3" ry="2.1" fill="#1a1c1e" />
          <path d="M28.8 31.6 Q32 33.4 35.2 31.6" stroke="#1a1c1e" strokeWidth="1.6" strokeLinecap="round" fill="none" />
        </motion.g>

        {/* Paws */}
        <ellipse cx="26" cy="54" rx="4" ry="2.6" fill="#fff6e8" stroke="#1a1c1e" strokeWidth="2" />
        <ellipse cx="38" cy="54" rx="4" ry="2.6" fill="#fff6e8" stroke="#1a1c1e" strokeWidth="2" />
      </svg>
    </motion.div>
  );
}

/**
 * Lordicon Wired-Flat style animated Duck:
 * Sunny cream-yellow body, flapping wing, quacking orange bill, and soft pond bob.
 */
function WiredFlatDuck() {
  return (
    <motion.div
      className="egg-cameo egg-cameo-left"
      initial={{ y: 76, opacity: 0, scale: 0.9 }}
      animate={{ y: [76, 0, 0, 76], opacity: [0, 1, 1, 0], scale: [0.9, 1, 1, 0.92] }}
      transition={{ duration: 5.1, times: [0, 0.14, 0.84, 1], ease: [0.16, 1, 0.3, 1] }}
    >
      <motion.span
        className="egg-bubble"
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: [0, 0, 0.9, 0.9, 0], y: [6, 6, -2, -4, -8] }}
        transition={{ duration: 5.1, times: [0, 0.22, 0.32, 0.72, 0.85] }}
      >
        quack
      </motion.span>

      <svg width="68" height="68" viewBox="0 0 64 64" fill="none" className="wired-flat-svg">
        <motion.g
          style={{ transformOrigin: "32px 48px" }}
          animate={{ rotate: [-3, 3, -3], y: [0, -2, 0] }}
          transition={{ duration: 1.4, repeat: Infinity, ease: "easeInOut" }}
        >
          {/* Duck Body */}
          <path
            d="M15 41 C15 35, 22 33, 33 34 C44 35, 50 31, 51 37 C52 46, 44 52, 31 52 C20 52, 15 47, 15 41 Z"
            fill="#fce38a"
            stroke="#1a1c1e"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />

          {/* Flapping Wing */}
          <motion.path
            d="M27 40 C34 38, 41 40, 40 45 C39 48, 30 48, 26 44 Z"
            fill="#f7c948"
            stroke="#1a1c1e"
            strokeWidth="2"
            strokeLinejoin="round"
            style={{ transformOrigin: "28px 42px" }}
            animate={{ rotate: [0, -18, 0, -14, 0] }}
            transition={{ duration: 1.3, repeat: Infinity, ease: "easeInOut" }}
          />

          {/* Duck Head */}
          <circle cx="25" cy="26" r="10.5" fill="#fce38a" stroke="#1a1c1e" strokeWidth="2.2" />
          {/* Little Head Tuft */}
          <path d="M24 15.5 Q26 11 29 14" stroke="#1a1c1e" strokeWidth="2" strokeLinecap="round" fill="none" />

          {/* Quacking Orange Bill */}
          <motion.path
            d="M15 26 C10 26, 9 30, 15 31 L18 29 Z"
            fill="#f08a3c"
            stroke="#1a1c1e"
            strokeWidth="2"
            strokeLinejoin="round"
            style={{ transformOrigin: "17px 28px" }}
            animate={{ rotate: [0, -10, 0, -8, 0] }}
            transition={{ duration: 1.1, repeat: Infinity, ease: "easeInOut" }}
          />

          {/* Blinking Eye & Cheek */}
          <motion.circle
            cx="22.5"
            cy="24.5"
            r="2"
            fill="#1a1c1e"
            style={{ transformOrigin: "22.5px 24.5px" }}
            animate={{ scaleY: [1, 1, 0.15, 1, 1] }}
            transition={{ duration: 2.6, repeat: Infinity, times: [0, 0.45, 0.5, 0.55, 1] }}
          />
          <ellipse cx="26.5" cy="28" rx="2.2" ry="1.2" fill="#f5a3a3" opacity="0.7" />
        </motion.g>

        {/* Subtle Water Ripple */}
        <path d="M14 55 Q23 53 32 55 Q41 57 50 55" stroke="#74b9ff" strokeWidth="2" strokeLinecap="round" opacity="0.7" />
      </svg>
    </motion.div>
  );
}

export function IdleEasterEggs() {
  const [activeEgg, setActiveEgg] = useState<EggKind | null>(null);
  const [eggKey, setEggKey] = useState(0);
  const indexRef = useRef(0);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;

    let idleTimer: number | null = null;
    let clearTimer: number | null = null;
    let isPlaying = false;

    const scheduleNext = (delayMs: number) => {
      if (idleTimer !== null) window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => {
        if (document.hidden || isPlaying) {
          scheduleNext(6000);
          return;
        }
        const egg = EGG_SEQUENCE[indexRef.current % EGG_SEQUENCE.length];
        indexRef.current += 1;
        isPlaying = true;
        setActiveEgg(egg);
        setEggKey((k) => k + 1);

        clearTimer = window.setTimeout(() => {
          setActiveEgg(null);
          isPlaying = false;
          scheduleNext(9000);
        }, EGG_DURATION_MS);
      }, delayMs);
    };

    const onActivity = () => {
      if (!isPlaying) {
        scheduleNext(6500);
      }
    };

    scheduleNext(4500);

    window.addEventListener("pointermove", onActivity, { passive: true });
    window.addEventListener("wheel", onActivity, { passive: true });
    window.addEventListener("keydown", onActivity, { passive: true });
    window.addEventListener("touchstart", onActivity, { passive: true });

    return () => {
      if (idleTimer !== null) window.clearTimeout(idleTimer);
      if (clearTimer !== null) window.clearTimeout(clearTimer);
      window.removeEventListener("pointermove", onActivity);
      window.removeEventListener("wheel", onActivity);
      window.removeEventListener("keydown", onActivity);
      window.removeEventListener("touchstart", onActivity);
    };
  }, []);

  if (!activeEgg) return null;

  return (
    <div key={eggKey} className="easter-egg-stage" aria-hidden="true">
      {activeEgg === "cat" && <WiredFlatCat />}
      {activeEgg === "dog" && <WiredFlatDog />}
      {activeEgg === "duck" && <WiredFlatDuck />}
    </div>
  );
}
