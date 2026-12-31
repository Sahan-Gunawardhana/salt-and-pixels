import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { Essay } from "../../data/essays";
import { ArrowIcon, CategoryIcon } from "../SilkyIcons";
import { EssayShareButton } from "../EssayShareButton";
import { RichBody } from "../RichBody";
import { sound } from "../../utils/sound";
import { RoomEmptyState, seasonLabelFromDate, toRoman } from "./roomShared";

export function InkPoetryRoom({
  essays,
  onOpenEssay
}: {
  essays: Essay[];
  onOpenEssay: (essay: Essay) => void;
}) {
  const [selectedSeason, setSelectedSeason] = useState<string>("All seasons");
  const [activeIndex, setActiveIndex] = useState(0);
  const [navDir, setNavDir] = useState<-1 | 1>(1);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [revealedNsfwIds, setRevealedNsfwIds] = useState<Record<string, true>>({});
  const galleryTopRef = useRef<HTMLDivElement>(null);
  const tocItemRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  // Always sort newest first so newly added poems rise straight to the top
  const sortedPoems = [...essays].sort((a, b) => {
    const da = Date.parse(a.date) || 0;
    const db = Date.parse(b.date) || 0;
    return db - da;
  });

  // Unique seasons in newest-first order
  const seasons = Array.from(new Set(sortedPoems.map((p) => seasonLabelFromDate(p.date))));
  const seasonTabs = ["All seasons", ...seasons];

  const filteredPoems =
    selectedSeason === "All seasons"
      ? sortedPoems
      : sortedPoems.filter((p) => seasonLabelFromDate(p.date) === selectedSeason);

  const safeIdx = Math.min(activeIndex, Math.max(0, filteredPoems.length - 1));
  const activePoem = filteredPoems[safeIdx] ?? null;

  const handleSelectSeason = (season: string) => {
    sound.playTabTick();
    setSelectedSeason(season);
    setActiveIndex(0);
  };

  const handleSelectPoem = (idx: number) => {
    if (idx < 0 || idx >= filteredPoems.length || idx === safeIdx) return;
    sound.playPageFlip();
    setNavDir(idx > safeIdx ? 1 : -1);
    setActiveIndex(idx);
    const target = filteredPoems[idx];
    if (target) {
      tocItemRefs.current[target.id]?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
        inline: "center"
      });
    }
  };

  // Keyboard left/right navigation through the chapbook
  useEffect(() => {
    if (filteredPoems.length <= 1) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key === "ArrowRight") handleSelectPoem(safeIdx + 1);
      else if (e.key === "ArrowLeft") handleSelectPoem(safeIdx - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [safeIdx, filteredPoems.length]);

  const handleCopyPoem = (poem: Essay) => {
    const plain = `${poem.title}\n\n${poem.body.join("\n\n")}`;
    navigator.clipboard?.writeText(plain).catch(() => {});
    sound.playCopyChime();
    setCopiedId(poem.id);
    window.setTimeout(() => setCopiedId((cur) => (cur === poem.id ? null : cur)), 2000);
  };

  return (
    <div className="ink-gallery-world">
      {/* Whisper-quiet rain streaks */}
      <div className="ink-rain-layer" aria-hidden="true">
        {["9%", "24%", "43%", "61%", "78%", "91%"].map((left, i) => (
          <span
            key={i}
            className="ink-raindrop"
            style={{ left, animationDelay: `${i * -1.4}s`, animationDuration: `${3.8 + (i % 3) * 0.8}s` }}
          />
        ))}
      </div>

      {/* Header + Horizontal Chapbook Table of Contents */}
      <header ref={galleryTopRef} className="ink-gallery-header ink-gallery-header--compact">
        <p className="room-eyebrow">
          <CategoryIcon category="salt & ink." size={15} />
          <span>POETRY · CHAPBOOK</span>
        </p>
        <h1 className="ink-gallery-title">salt &amp; ink.</h1>

        {seasonTabs.length > 2 && (
          <div className="ink-season-bar">
            <nav className="ink-season-tabs" aria-label="Filter poems by season">
              {seasonTabs.map((tab) => {
                const active = selectedSeason === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    className={`ink-season-tab ${active ? "is-active" : ""}`}
                    aria-pressed={active}
                    onClick={() => handleSelectSeason(tab)}
                  >
                    <span>{tab}</span>
                    {active && (
                      <motion.span
                        layoutId="ink-season-underline"
                        className="ink-season-underline"
                        transition={{ type: "spring", stiffness: 380, damping: 32 }}
                      />
                    )}
                  </button>
                );
              })}
            </nav>

            <span className="ink-season-count">
              {filteredPoems.length} {filteredPoems.length === 1 ? "poem" : "poems"}
            </span>
          </div>
        )}

        {filteredPoems.length > 0 && (
          <div className="ink-toc-wrap">
            <nav className="ink-toc-rail" aria-label="Table of contents">
              {filteredPoems.map((poem, idx) => {
                const active = idx === safeIdx;
                return (
                  <button
                    key={poem.id}
                    ref={(el) => {
                      tocItemRefs.current[poem.id] = el;
                    }}
                    type="button"
                    className={`ink-toc-item ${active ? "is-active" : ""}`}
                    aria-current={active ? "page" : undefined}
                    onClick={() => handleSelectPoem(idx)}
                  >
                    <span className="ink-toc-num">{String(idx + 1).padStart(2, "0")}</span>
                    <span className="ink-toc-title">{poem.title}</span>
                    {poem.nsfw && <span className="nsfw-tag nsfw-tag--tiny">18+</span>}
                    {active && (
                      <motion.span
                        layoutId="ink-toc-active-bar"
                        className="ink-toc-active-bar"
                        transition={{ type: "spring", stiffness: 420, damping: 34 }}
                      />
                    )}
                  </button>
                );
              })}
            </nav>
          </div>
        )}
      </header>

      {/* Single Active Poem Stage */}
      {!activePoem ? (
        <RoomEmptyState category="salt & ink." />
      ) : (
        <AnimatePresence mode="wait" custom={navDir}>
          <motion.article
            key={activePoem.id}
            id={`poem-${activePoem.id}`}
            className="ink-exhibit ink-chapbook-poem"
            initial={{ opacity: 0, x: navDir * 16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -navDir * 16 }}
            transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
          >
            <span className="ink-exhibit-roman" aria-hidden="true">
              {toRoman(safeIdx + 1)}
            </span>

            <div className="ink-exhibit-content">
              <p className="ink-exhibit-meta">
                <span className="ink-exhibit-season">{seasonLabelFromDate(activePoem.date)}</span>
                <span>·</span>
                <span>{activePoem.date}</span>
                <span>·</span>
                <span>{activePoem.readTime}</span>
                {activePoem.nsfw && (
                  <>
                    <span>·</span>
                    <span className="nsfw-tag">18+ · Mature themes</span>
                  </>
                )}
              </p>

              <h2 className="ink-exhibit-title">{activePoem.title}</h2>
              {activePoem.excerpt && <p className="ink-exhibit-note">{activePoem.excerpt}</p>}

              {activePoem.nsfw && !revealedNsfwIds[activePoem.id] ? (
                <div className="nsfw-gate-card">
                  <span className="nsfw-tag">18+ · Content note</span>
                  <p className="nsfw-gate-copy">
                    This poem includes mature themes or adult language.
                  </p>
                  <button
                    type="button"
                    className="nsfw-gate-btn"
                    onClick={() => {
                      sound.playTabTick();
                      setRevealedNsfwIds((prev) => ({ ...prev, [activePoem.id]: true }));
                    }}
                  >
                    Reveal poem
                  </button>
                </div>
              ) : (
                <RichBody
                  blocks={activePoem.body}
                  className="ink-exhibit-stanzas"
                  preserveLineBreaks
                />
              )}

              <div className="ink-exhibit-actions">
                <button
                  type="button"
                  className="ink-plain-btn"
                  onClick={() => handleCopyPoem(activePoem)}
                >
                  {copiedId === activePoem.id ? "Copied" : "Copy poem"}
                </button>
                <button
                  type="button"
                  className="ink-plain-btn"
                  onClick={() => {
                    sound.playPageFlip();
                    onOpenEssay(activePoem);
                  }}
                >
                  Open sheet →
                </button>
                <EssayShareButton essay={activePoem} align="left" direction="up" />
              </div>
            </div>
          </motion.article>
        </AnimatePresence>
      )}

      {/* Chapbook Prev / Next Footer */}
      {filteredPoems.length > 1 && (
        <nav className="ink-pagination" aria-label="Switch poem">
          <button
            type="button"
            className="ink-page-btn icon-trigger"
            disabled={safeIdx === 0}
            onClick={() => {
              handleSelectPoem(safeIdx - 1);
              galleryTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
          >
            <ArrowIcon direction="left" size={14} />
            <span>Previous</span>
          </button>

          <span className="ink-page-status">
            {String(safeIdx + 1).padStart(2, "0")} / {String(filteredPoems.length).padStart(2, "0")}
          </span>

          <button
            type="button"
            className="ink-page-btn icon-trigger"
            disabled={safeIdx >= filteredPoems.length - 1}
            onClick={() => {
              handleSelectPoem(safeIdx + 1);
              galleryTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
          >
            <span>Next</span>
            <ArrowIcon direction="right" size={14} />
          </button>
        </nav>
      )}
    </div>
  );
}

