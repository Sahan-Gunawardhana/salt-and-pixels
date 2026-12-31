import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import type { Essay } from "../../data/essays";
import { STATIC_FRAMES } from "../../data/frames";
import { ArrowIcon, CategoryIcon } from "../SilkyIcons";
import { ItalicGlide } from "../ItalicGlide";
import { ProtectedPhoto } from "../ProtectedPhoto";
import { sound } from "../../utils/sound";
import { extractFirstPhoto, RoomEmptyState } from "./roomShared";

interface SyncedPinterestPin {
  id: string;
  title: string;
  caption: string;
  imageUrl: string;
  pinUrl: string;
  date: string;
}

function computeBentoSpan(
  dims: { width: number; height: number } | undefined,
  idx: number
): "is-hero-portrait" | "is-hero-wide" | "is-wide" | "is-tall" | "is-square" {
  // Respect each photograph's actual natural aspect ratio so portraits stay tall,
  // landscapes stay wide, squares stay square, and only matching ratios get promoted to hero.
  if (!dims || dims.height <= 0 || dims.width <= 0) {
    return "is-square";
  }
  const ratio = dims.width / dims.height;
  const isFeaturedSlot = idx % 7 === 0;

  if (ratio >= 1.22) {
    return isFeaturedSlot ? "is-hero-wide" : "is-wide";
  }
  if (ratio <= 0.85) {
    return isFeaturedSlot ? "is-hero-portrait" : "is-tall";
  }
  return "is-square";
}

export function FramesGalleryRoom({
  essays,
  onOpenEssay
}: {
  essays: Essay[];
  onOpenEssay: (essay: Essay) => void;
}) {
  const [pins, setPins] = useState<SyncedPinterestPin[]>([]);
  const [pinsLoaded, setPinsLoaded] = useState(false);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [lightboxDir, setLightboxDir] = useState<-1 | 1>(1);
  const [visibleLimit, setVisibleLimit] = useState(12);
  const [dimsMap, setDimsMap] = useState<Record<string, { width: number; height: number }>>(() =>
    Object.fromEntries(STATIC_FRAMES.map((f) => [f.id, { width: f.width, height: f.height }]))
  );
  const [failedIds, setFailedIds] = useState<Record<string, true>>({});
  const touchStartXRef = useRef<number | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/pinterest", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!alive || !data) return;
        if (Array.isArray(data.pins)) setPins(data.pins);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setPinsLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  // Build unified list of viewable frames (automatically excluding any broken image URL)
  const lightboxItems = [
    ...STATIC_FRAMES.map((f) => ({
      id: f.id,
      src: f.imageUrl,
      alt: f.title,
      date: f.date,
      essay: null as Essay | null
    })),
    ...essays
      .map((e) => {
        const photo = extractFirstPhoto(e.body);
        return photo
          ? { id: e.id, src: photo.src, alt: photo.alt || e.title, date: e.date, essay: e }
          : null;
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x)),
    ...pins.map((p) => ({
      id: `pin-${p.id}`,
      src: p.imageUrl,
      alt: p.title || "Photograph",
      date: p.date || "",
      essay: null as Essay | null
    }))
  ].filter((item) => !failedIds[item.id]);

  const stepLightbox = (dir: -1 | 1) => {
    if (lightboxItems.length <= 1) return;
    sound.playTabTick();
    setLightboxDir(dir);
    setLightboxIdx((i) =>
      i === null ? null : (i + dir + lightboxItems.length) % lightboxItems.length
    );
  };

  // Keyboard navigation + body scroll lock while lightbox is open
  useEffect(() => {
    if (lightboxIdx === null) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setLightboxIdx(null);
      } else if (e.key === "ArrowRight") {
        stepLightbox(1);
      } else if (e.key === "ArrowLeft") {
        stepLightbox(-1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lightboxIdx, lightboxItems.length]);

  const activeLightbox =
    lightboxIdx !== null ? lightboxItems[lightboxIdx] ?? null : null;

  const hasAnyFrames = lightboxItems.length > 0;
  const visibleItems = lightboxItems.slice(0, visibleLimit);
  const hiddenCount = Math.max(0, lightboxItems.length - visibleItems.length);

  return (
    <div className="frames-gallery-stage">
      <header className="ink-gallery-header">
        <p className="room-eyebrow">
          <CategoryIcon category="salt & frames." size={15} />
          <span>salt &amp; frames.</span>
        </p>
        <h1 className="ink-gallery-title">salt &amp; frames.</h1>
      </header>

      {!hasAnyFrames && pinsLoaded ? (
        <RoomEmptyState category="salt & frames." />
      ) : (
        <>
          <div className="frames-gallery-grid frames-bento-grid">
            {visibleItems.map((item, idx) => {
              const spanClass = computeBentoSpan(dimsMap[item.id], idx);
              return (
                <motion.button
                  key={item.id}
                  type="button"
                  className={`frames-photo-card ${spanClass}`}
                  data-hl="sage"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.4, delay: Math.min(idx * 0.03, 0.2), ease: [0.22, 1, 0.36, 1] }}
                  onContextMenu={(e) => e.preventDefault()}
                  onClick={() => {
                    sound.playTabTick();
                    if (item.essay) {
                      onOpenEssay(item.essay);
                    } else {
                      setLightboxIdx(idx);
                    }
                  }}
                  aria-label={`View frame ${idx + 1}`}
                >
                  <ProtectedPhoto
                    src={item.src}
                    alt={item.alt}
                    className="frames-photo-wrap"
                    imgClassName="frames-photo-img"
                    onImageLoad={(dims) =>
                      setDimsMap((prev) =>
                        prev[item.id]?.width === dims.width && prev[item.id]?.height === dims.height
                          ? prev
                          : { ...prev, [item.id]: dims }
                      )
                    }
                    onImageError={() =>
                      setFailedIds((prev) => (prev[item.id] ? prev : { ...prev, [item.id]: true }))
                    }
                  />
                </motion.button>
              );
            })}
            {!pinsLoaded &&
              (["is-tall", "is-tall", "is-tall"] as const).map((span, idx) => (
                <div
                  key={`frame-skel-${idx}`}
                  className={`frames-photo-card px-skel-frame-tile ${span}`}
                  aria-hidden="true"
                >
                  <span className="px-skel px-skel-fill" />
                </div>
              ))}
          </div>

          {hiddenCount > 0 && (
            <div style={{ display: "flex", justifyContent: "center", margin: "12px 0 64px" }}>
              <button
                type="button"
                className="text-cta icon-trigger"
                onClick={() => {
                  sound.playTabTick();
                  setVisibleLimit((n) => n + 12);
                }}
              >
                <ItalicGlide text={`View more frames (+${hiddenCount})`} />
                <ArrowIcon size={15} />
              </button>
            </div>
          )}
        </>
      )}

      {/* Full-Viewport Portal Lightbox Viewer with Ambient Aura, Zoom, Swipe & Filmstrip */}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {activeLightbox && lightboxIdx !== null && (
              <motion.div
                className="frames-lightbox-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.22 }}
                onClick={() => {
                  setLightboxIdx(null);
                }}
                onContextMenu={(e) => e.preventDefault()}
                onTouchStart={(e) => {
                  touchStartXRef.current = e.touches[0]?.clientX ?? null;
                }}
                onTouchEnd={(e) => {
                  if (touchStartXRef.current === null) return;
                  const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
                  const dx = endX - touchStartXRef.current;
                  touchStartXRef.current = null;
                  if (Math.abs(dx) > 48) {
                    stepLightbox(dx < 0 ? 1 : -1);
                  }
                }}
              >
                {/* Soft ambient color glow sampled from the active photograph */}
                <img
                  src={activeLightbox.src}
                  alt=""
                  aria-hidden="true"
                  className="frames-lightbox-ambient"
                  referrerPolicy="no-referrer"
                />

                <div className="frames-lightbox-topbar" onClick={(e) => e.stopPropagation()}>
                  <span className="frames-lightbox-count">
                    {String(lightboxIdx + 1).padStart(2, "0")} /{" "}
                    {String(lightboxItems.length).padStart(2, "0")}
                    {activeLightbox.date ? ` · ${activeLightbox.date}` : ""}
                  </span>
                  <div className="frames-lightbox-actions">
                    <button
                      type="button"
                      className="frames-lightbox-close"
                      onClick={() => setLightboxIdx(null)}
                      aria-label="Close viewer"
                    >
                      ×
                    </button>
                  </div>
                </div>

                {lightboxItems.length > 1 && (
                  <button
                    type="button"
                    className="frames-lightbox-nav is-prev"
                    onClick={(e) => {
                      e.stopPropagation();
                      stepLightbox(-1);
                    }}
                    aria-label="Previous photo"
                  >
                    <ArrowIcon direction="left" size={18} />
                  </button>
                )}

                <div className="frames-lightbox-stage" onClick={(e) => e.stopPropagation()}>
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.div
                      key={activeLightbox.id}
                      className="frames-lightbox-frame"
                      initial={{ opacity: 0, x: lightboxDir * 36, scale: 0.97 }}
                      animate={{ opacity: 1, x: 0, scale: 1 }}
                      exit={{ opacity: 0, x: -lightboxDir * 36, scale: 0.97 }}
                      transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
                    >
                      <ProtectedPhoto
                        src={activeLightbox.src}
                        alt={activeLightbox.alt}
                        className="frames-lightbox-photo"
                        imgClassName="frames-lightbox-img"
                      />
                    </motion.div>
                  </AnimatePresence>
                </div>

                {lightboxItems.length > 1 && (
                  <button
                    type="button"
                    className="frames-lightbox-nav is-next"
                    onClick={(e) => {
                      e.stopPropagation();
                      stepLightbox(1);
                    }}
                    aria-label="Next photo"
                  >
                    <ArrowIcon direction="right" size={18} />
                  </button>
                )}

                {/* Bottom Apple-Photos-style Filmstrip Scrubber */}
                {lightboxItems.length > 1 && (
                  <div
                    className="frames-lightbox-filmstrip"
                    onClick={(e) => e.stopPropagation()}
                    role="tablist"
                    aria-label="Frame filmstrip"
                  >
                    {lightboxItems.map((thumb, idx) => (
                      <button
                        key={`strip-${thumb.id}`}
                        type="button"
                        role="tab"
                        aria-selected={idx === lightboxIdx}
                        className={`frames-filmstrip-thumb ${idx === lightboxIdx ? "is-active" : ""}`}
                        onClick={() => {
                          if (idx === lightboxIdx) return;
                          sound.playTabTick();
                          setLightboxDir(idx > lightboxIdx ? 1 : -1);
                          setLightboxIdx(idx);
                        }}
                        aria-label={`Jump to frame ${idx + 1}`}
                      >
                        <img
                          src={thumb.src}
                          alt=""
                          draggable={false}
                          referrerPolicy="no-referrer"
                        />
                      </button>
                    ))}
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
}

