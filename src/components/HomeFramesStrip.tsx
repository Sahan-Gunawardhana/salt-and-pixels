import { useEffect, useMemo, useState } from "react";
import { motion } from "motion/react";
import type { Essay } from "../data/essays";
import { sound } from "../utils/sound";
import { ArrowIcon, CategoryIcon } from "./SilkyIcons";
import { ProtectedPhoto } from "./ProtectedPhoto";

interface HomeFrameItem {
  id: string;
  src: string;
  alt: string;
  date: string;
}

function extractFirstPhotoSrc(body: string[]): string | null {
  for (const block of body) {
    const m = block.trim().match(/^!\[[^\]]*\]\((\/api\/media\/[a-zA-Z0-9_-]+|https:\/\/[^\s)]+)\)$/);
    if (m?.[1]) return m[1];
  }
  return null;
}

const TILTS = [-2.8, 2.1, -1.6, 2.6, -2.1, 1.5];

export function HomeFramesStrip({
  essays,
  onOpenFrames
}: {
  essays: Essay[];
  onOpenFrames: () => void;
}) {
  const [pins, setPins] = useState<HomeFrameItem[]>([]);

  useEffect(() => {
    let alive = true;
    fetch("/api/pinterest", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!alive || !data || !Array.isArray(data.pins)) return;
        const mapped: HomeFrameItem[] = data.pins
          .filter((p: { imageUrl?: string }) => typeof p?.imageUrl === "string" && p.imageUrl)
          .slice(0, 6)
          .map((p: { id?: string; imageUrl: string; title?: string; date?: string }, idx: number) => ({
            id: `pin-${p.id || idx}`,
            src: p.imageUrl,
            alt: p.title || "Photograph",
            date: p.date || ""
          }));
        setPins(mapped);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const frames = useMemo(() => {
    const cmsFrames: HomeFrameItem[] = essays
      .filter((e) => e.category === "salt & frames.")
      .map((e) => {
        const src = extractFirstPhotoSrc(e.body);
        return src ? { id: e.id, src, alt: e.title, date: e.date } : null;
      })
      .filter((x): x is HomeFrameItem => Boolean(x));

    return [...cmsFrames, ...pins].slice(0, 6);
  }, [essays, pins]);

  if (frames.length === 0) return null;

  return (
    <section className="section section-frames-home" id="frames-strip" aria-label="salt and frames preview">
      <div className="container">
        <div className="frames-home-head">
          <div className="frames-home-label">
            <CategoryIcon category="salt & frames." size={15} />
            <span>salt &amp; frames.</span>
          </div>
          <button
            type="button"
            className="frames-home-more icon-trigger"
            onClick={() => {
              sound.playTabTick();
              onOpenFrames();
            }}
          >
            <span>Open all frames</span>
            <ArrowIcon size={14} />
          </button>
        </div>

        <div className="frames-clothesline-stage">
          <div className="frames-clothesline-wire" aria-hidden="true" />
          <div className="frames-clothesline-row">
            {frames.map((frame, idx) => {
              const tilt = TILTS[idx % TILTS.length];
              return (
                <motion.button
                  key={frame.id}
                  type="button"
                  className="frames-polaroid"
                  style={{ ["--tilt" as string]: `${tilt}deg` }}
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.45, delay: idx * 0.05, ease: [0.22, 1, 0.36, 1] }}
                  onClick={() => {
                    sound.playPageFlip();
                    onOpenFrames();
                  }}
                  aria-label="View in salt and frames"
                >
                  {/* Tiny 16-bit wooden pixel clothespin */}
                  <svg
                    className="frames-pixel-pin"
                    width="14"
                    height="22"
                    viewBox="0 0 7 11"
                    shapeRendering="crispEdges"
                    aria-hidden="true"
                  >
                    <rect x="2" y="0" width="3" height="2" fill="#c9935b" />
                    <rect x="1" y="2" width="5" height="2" fill="#b47b44" />
                    <rect x="1" y="4" width="5" height="1" fill="#7c5029" />
                    <rect x="2" y="5" width="3" height="6" fill="#d8a773" />
                    <rect x="3" y="5" width="1" height="6" fill="#9a6738" />
                  </svg>
                  <ProtectedPhoto
                    src={frame.src}
                    alt={frame.alt}
                    className="frames-polaroid-photo"
                    imgClassName="frames-polaroid-img"
                  />
                  {frame.date && <span className="frames-polaroid-date">{frame.date}</span>}
                </motion.button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
