import { useEffect, useRef, useState } from "react";

/**
 * Shared listener that temporarily blacks out protected photographs when a user
 * triggers screenshot shortcuts (PrintScreen, macOS Cmd+Shift+3/4/5, Win+Shift+S)
 * or switches away from the tab. Note: web browsers cannot intercept OS-level
 * hardware screenshots (only DRM video can), so this layers every web-supported
 * deterrent cleanly.
 */
const blackoutListeners = new Set<(active: boolean) => void>();
let blackoutTimer: number | null = null;
let listenersAttached = false;

function triggerBlackout(ms = 1800) {
  blackoutListeners.forEach((fn) => fn(true));
  if (blackoutTimer !== null) window.clearTimeout(blackoutTimer);
  blackoutTimer = window.setTimeout(() => {
    blackoutListeners.forEach((fn) => fn(false));
    blackoutTimer = null;
  }, ms);
}

function attachGlobalScreenshotGuard() {
  if (listenersAttached || typeof window === "undefined") return;
  listenersAttached = true;

  window.addEventListener(
    "keydown",
    (e) => {
      const k = e.key.toLowerCase();
      const isPrintScreen = e.key === "PrintScreen" || e.code === "PrintScreen";
      const isMacShot = e.metaKey && e.shiftKey && (k === "3" || k === "4" || k === "5");
      const isWinSnip = (e.metaKey || e.ctrlKey) && e.shiftKey && k === "s";
      const isPrint = (e.metaKey || e.ctrlKey) && k === "p";
      if (isPrintScreen || isMacShot || isWinSnip || isPrint) {
        triggerBlackout(2200);
      }
    },
    true
  );

  window.addEventListener(
    "keyup",
    (e) => {
      if (e.key === "PrintScreen" || e.code === "PrintScreen") {
        triggerBlackout(2200);
      }
    },
    true
  );

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      blackoutListeners.forEach((fn) => fn(true));
    } else {
      window.setTimeout(() => {
        blackoutListeners.forEach((fn) => fn(false));
      }, 220);
    }
  });
}

export function usePhotoBlackout(): boolean {
  const [blackout, setBlackout] = useState(false);

  useEffect(() => {
    attachGlobalScreenshotGuard();
    blackoutListeners.add(setBlackout);
    return () => {
      blackoutListeners.delete(setBlackout);
    };
  }, []);

  return blackout;
}

interface ProtectedPhotoProps {
  src: string;
  alt: string;
  className?: string;
  imgClassName?: string;
  referrerPolicy?: React.HTMLAttributeReferrerPolicy;
  onImageLoad?: (dims: { width: number; height: number }) => void;
  onImageError?: () => void;
}

export function ProtectedPhoto({
  src,
  alt,
  className = "",
  imgClassName = "",
  referrerPolicy = "no-referrer",
  onImageLoad,
  onImageError
}: ProtectedPhotoProps) {
  const blackout = usePhotoBlackout();
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0 && el.naturalHeight > 0) {
      setLoaded(true);
      onImageLoad?.({ width: el.naturalWidth, height: el.naturalHeight });
    } else {
      setLoaded(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  return (
    <div
      className={`protected-photo-box ${!loaded ? "is-px-loading" : ""} ${blackout ? "is-blackout" : ""} ${className}`}
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
    >
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        className={`protected-photo-img ${loaded ? "is-loaded" : ""} ${imgClassName}`}
        loading="lazy"
        decoding="async"
        draggable={false}
        referrerPolicy={referrerPolicy}
        onLoad={(e) => {
          setLoaded(true);
          const el = e.currentTarget;
          if (el.naturalWidth > 0 && el.naturalHeight > 0) {
            onImageLoad?.({ width: el.naturalWidth, height: el.naturalHeight });
          }
        }}
        onError={() => onImageError?.()}
      />
      <span className="protected-photo-shield" aria-hidden="true" />
      <span className="protected-photo-blackout" aria-hidden="true" />
    </div>
  );
}
