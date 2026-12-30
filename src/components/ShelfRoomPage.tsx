import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { Volume2Icon } from "@animateicons/react/lucide/volume-2-icon";
import { VolumeXIcon } from "@animateicons/react/lucide/volume-x-icon";
import { BookOpenIcon, type BookOpenIconHandle } from "@animateicons/react/lucide/book-open-icon";
import { CameraIcon, type CameraIconHandle } from "@animateicons/react/lucide/camera-icon";
import { FeatherIcon, type FeatherIconHandle } from "@animateicons/react/lucide/feather-icon";
import { ScrollTextIcon, type ScrollTextIconHandle } from "@animateicons/react/lucide/scroll-text-icon";
import { SunIcon as AnimatedSunIcon, type SunIconHandle } from "@animateicons/react/lucide/sun-icon";
import { TerminalIcon, type TerminalIconHandle } from "@animateicons/react/lucide/terminal-icon";
import { CATEGORY_TILES, type Category, type Essay } from "../data/essays";
import { STATIC_FRAMES } from "../data/frames";
import { ArrowIcon, CategoryIcon, DayNightIcon, SunIcon } from "./SilkyIcons";
import { ItalicGlide } from "./ItalicGlide";
import { ProtectedPhoto } from "./ProtectedPhoto";
import { RichBody } from "./RichBody";
import { sound } from "../utils/sound";

function plainSnippet(blocks: string[], fallback = ""): string {
  const first = blocks.find(
    (b) => !b.startsWith("```") && !b.trim().startsWith("![") && !/^[-*_]{3,}$/.test(b.trim())
  );
  if (!first) return fallback;
  return first.replace(/^(?:>|!|#{1,3}|[-*])\s+/gm, "").trim();
}

function extractFirstPhoto(blocks: string[]): { src: string; alt: string } | null {
  for (const raw of blocks) {
    const m = raw.trim().match(/^!\[([^\]]*)\]\((\/api\/media\/[a-zA-Z0-9_-]+|https:\/\/[^\s)]+)\)$/);
    if (m?.[2]) return { src: m[2], alt: m[1] || "" };
  }
  return null;
}

export const CATEGORY_SLUGS: Record<Category, string> = {
  "salt & ink.": "ink",
  "salt & stories.": "stories",
  "salt & silence.": "silence",
  "salt & curiosity.": "curiosity",
  "salt & frames.": "frames",
  "salt & static.": "static"
};

export function categoryFromPathname(pathname: string): Category | null {
  const clean = pathname.replace(/^\/+|\/+$/g, "").toLowerCase();
  const match = (Object.entries(CATEGORY_SLUGS) as [Category, string][]).find(
    ([, slug]) => slug === clean
  );
  return match ? match[0] : null;
}

const ROOM_ACCENT: Record<Category, string> = {
  "salt & ink.": "butter",
  "salt & stories.": "rose",
  "salt & silence.": "sky",
  "salt & curiosity.": "coral",
  "salt & frames.": "sage",
  "salt & static.": "lavender"
};

function toRoman(num: number): string {
  const pairs: [number, string][] = [
    [100, "C"],
    [90, "XC"],
    [50, "L"],
    [40, "XL"],
    [10, "X"],
    [9, "IX"],
    [5, "V"],
    [4, "IV"],
    [1, "I"]
  ];
  let n = Math.max(1, num);
  let out = "";
  for (const [val, sym] of pairs) {
    while (n >= val) {
      out += sym;
      n -= val;
    }
  }
  return out;
}

function seasonLabelFromDate(dateStr: string): string {
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return "Undated";
  const m = parsed.getMonth() + 1;
  const y = parsed.getFullYear();
  const s =
    m >= 3 && m <= 5
      ? "Spring"
      : m >= 6 && m <= 8
        ? "Summer"
        : m >= 9 && m <= 11
          ? "Autumn"
          : "Winter";
  return `${s} ${y}`;
}

type RoomEmptyIconHandle =
  | FeatherIconHandle
  | ScrollTextIconHandle
  | SunIconHandle
  | BookOpenIconHandle
  | CameraIconHandle
  | TerminalIconHandle;

const ROOM_EMPTY_SCENE: Record<
  Category,
  {
    eyebrow: string;
    heading: string;
    body: string;
    hl: string;
  }
> = {
  "salt & ink.": {
    eyebrow: "salt & ink.",
    heading: "Still waiting on a good line.",
    body: "No poems up here yet — probably scribbled on the back of a receipt somewhere.",
    hl: "butter"
  },
  "salt & stories.": {
    eyebrow: "salt & stories.",
    heading: "Chapter one is still unwritten.",
    body: "Short stories, half-remembered fictions, and little worlds will live here once they're ready.",
    hl: "rose"
  },
  "salt & silence.": {
    eyebrow: "salt & silence.",
    heading: "Just quiet in here today.",
    body: "Nothing written down yet. Come back when one of us overthinks something at 2am.",
    hl: "sky"
  },
  "salt & curiosity.": {
    eyebrow: "salt & curiosity.",
    heading: "Still deep in a few tabs.",
    body: "Nothing filed here yet — we'll put the interesting ones up once we make sense of them.",
    hl: "coral"
  },
  "salt & frames.": {
    eyebrow: "salt & frames.",
    heading: "No rolls developed yet.",
    body: "Photographs, light, and small moments will live here once we drop them in.",
    hl: "sage"
  },
  "salt & static.": {
    eyebrow: "salt & static.",
    heading: "Nothing broken enough to write about yet.",
    body: "Whenever we build something weird or fix something annoying, it'll end up here.",
    hl: "lavender"
  }
};

function RoomEmptyState({ category }: { category: Category }) {
  const iconRef = useRef<RoomEmptyIconHandle>(null);
  const scene = ROOM_EMPTY_SCENE[category];
  const slug = CATEGORY_SLUGS[category];

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;

    const first = window.setTimeout(() => iconRef.current?.startAnimation(), 220);
    const interval = window.setInterval(() => {
      if (document.hidden) return;
      iconRef.current?.stopAnimation();
      window.setTimeout(() => iconRef.current?.startAnimation(), 60);
    }, 3600);

    return () => {
      window.clearTimeout(first);
      window.clearInterval(interval);
    };
  }, [category]);

  const renderAnimatedIcon = () => {
    switch (category) {
      case "salt & ink.":
        return <FeatherIcon ref={iconRef as React.RefObject<FeatherIconHandle>} size={18} />;
      case "salt & stories.":
        return <ScrollTextIcon ref={iconRef as React.RefObject<ScrollTextIconHandle>} size={18} />;
      case "salt & silence.":
        return <AnimatedSunIcon ref={iconRef as React.RefObject<SunIconHandle>} size={18} />;
      case "salt & curiosity.":
        return <BookOpenIcon ref={iconRef as React.RefObject<BookOpenIconHandle>} size={18} />;
      case "salt & frames.":
        return <CameraIcon ref={iconRef as React.RefObject<CameraIconHandle>} size={18} />;
      case "salt & static.":
        return <TerminalIcon ref={iconRef as React.RefObject<TerminalIconHandle>} size={18} />;
    }
  };

  return (
    <motion.div
      className={`room-empty-minimal is-room-${slug}`}
      data-hl={scene.hl}
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
      onMouseEnter={() => iconRef.current?.startAnimation()}
    >
      <img
        src="/assets/cat-searching.gif"
        alt="Ginger looking around"
        className="room-empty-cat-gif"
        width={78}
        height={78}
        loading="lazy"
        decoding="async"
      />
      <p className="room-empty-eyebrow">
        <span className="room-empty-eyebrow-icon" aria-hidden="true">
          {renderAnimatedIcon()}
        </span>
        <span>{scene.eyebrow}</span>
      </p>
      <h2 className="room-empty-title">{scene.heading}</h2>
      <p className="room-empty-body">{scene.body}</p>
      <a href="/" className="room-empty-back">
        <ItalicGlide text="← Back to the meadow" className="hl-swipe" />
      </a>
    </motion.div>
  );
}

/* =====================================================================
   01. SALT & INK. — Horizontal Chapbook TOC + Single-Poem View (Newest First)
   ===================================================================== */
function InkPoetryRoom({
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

/* =====================================================================
   01B. SALT & STORIES. — Short Stories & Fiction Chapter Folio
   ===================================================================== */
function StoriesChapterRoom({
  essays,
  onOpenEssay
}: {
  essays: Essay[];
  onOpenEssay: (essay: Essay) => void;
}) {
  return (
    <div className="stories-room">
      <header className="room-hero">
        <p className="room-eyebrow">
          <CategoryIcon category="salt & stories." size={15} />
          <span>SHORT FICTION · SALT &amp; STORIES.</span>
        </p>
        <h1 className="room-title">Stories &amp; little worlds</h1>
        <p className="room-tagline">
          Short stories, half-true fictions, and chapters best read slowly.
        </p>
      </header>

      {essays.length === 0 ? (
        <RoomEmptyState category="salt & stories." />
      ) : (
        <div className="stories-chapter-list">
          {essays.map((story, idx) => {
            const opening = story.excerpt || plainSnippet(story.body);
            return (
              <motion.article
                key={story.id}
                className="stories-chapter-row icon-trigger"
                data-hl="rose"
                role="button"
                tabIndex={0}
                initial={{ opacity: 0, y: 16 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.15 }}
                transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                onClick={() => {
                  sound.playPageFlip();
                  onOpenEssay(story);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    sound.playPageFlip();
                    onOpenEssay(story);
                  }
                }}
              >
                <span className="stories-chapter-num" aria-hidden="true">
                  {toRoman(idx + 1)}
                </span>
                <div className="stories-chapter-body">
                  <p className="stories-chapter-meta">
                    <span>{story.date}</span>
                    <span>·</span>
                    <span>{story.readTime} read</span>
                    {story.chapters && story.chapters.length > 0 && (
                      <>
                        <span>·</span>
                        <span>
                          {story.chapters.length}{" "}
                          {story.chapters.length === 1 ? "chapter" : "chapters"}
                        </span>
                      </>
                    )}
                  </p>
                  <h2 className="stories-chapter-title">
                    <ItalicGlide text={story.title} className="hl-swipe" />
                  </h2>
                  {opening && <p className="stories-chapter-opening">{opening}</p>}
                </div>
                <span className="stories-chapter-arrow" aria-hidden="true">
                  <ArrowIcon size={16} />
                </span>
              </motion.article>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* =====================================================================
   02. SALT & SILENCE. — Expansive Horizon Gallery
   ===================================================================== */
function SilenceHorizonRoom({
  essays,
  onOpenEssay
}: {
  essays: Essay[];
  onOpenEssay: (essay: Essay) => void;
}) {
  return (
    <div className="silence-gallery">
      <div className="silence-horizon-orb" aria-hidden="true" />

      <header className="silence-monument">
        <p className="room-eyebrow">
          <CategoryIcon category="salt & silence." size={15} />
          <span>salt &amp; silence.</span>
        </p>
        <h1 className="silence-monument-title">
          Slow mornings &amp; quiet rooms.
        </h1>
      </header>

      {essays.length === 0 ? (
        <RoomEmptyState category="salt & silence." />
      ) : (
      <div className="silence-chapters">
        {essays.map((essay, idx) => {
          const quote = essay.body.find((b) => b.startsWith("> "))?.slice(2) ?? essay.excerpt;
          return (
            <article
              key={essay.id}
              className="silence-band"
              tabIndex={0}
              role="button"
              onClick={() => {
                sound.playPageFlip();
                onOpenEssay(essay);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  sound.playPageFlip();
                  onOpenEssay(essay);
                }
              }}
            >
              <div className="silence-band-left">
                <span className="silence-band-num">0{idx + 1} · {essay.date}</span>
                <h2 className="silence-band-title">
                  <ItalicGlide text={essay.title} />
                </h2>
                <p className="silence-band-body">{plainSnippet(essay.body, essay.excerpt)}</p>
                <span className="room-read-more-btn">Read quietly →</span>
              </div>

              <blockquote className="silence-band-pull">
                <span className="rich-quote-mark" aria-hidden="true">
                  “
                </span>
                <span>{quote}</span>
              </blockquote>
            </article>
          );
        })}
      </div>
      )}
    </div>
  );
}

/* =====================================================================
   03. SALT & CURIOSITY. — Open Encyclopedia / Annotated Margin Atlas
   ===================================================================== */
function CuriosityAtlasRoom({
  essays,
  onOpenEssay
}: {
  essays: Essay[];
  onOpenEssay: (essay: Essay) => void;
}) {
  return (
    <div className="atlas-stage">
      <header className="atlas-header">
        <span className="atlas-stamp">ARCHIVE · VOL. 03</span>
        <h1 className="atlas-title">salt &amp; curiosity.</h1>
        <p className="atlas-sub">
          Marginalia, half-remembered trivia, and late-night rabbit holes.
        </p>
      </header>

      {essays.length === 0 ? (
        <RoomEmptyState category="salt & curiosity." />
      ) : (
      <div className="atlas-entries">
        {essays.map((essay, idx) => (
          <article
            key={essay.id}
            className="atlas-spread"
            tabIndex={0}
            role="button"
            onClick={() => {
              sound.playPageFlip();
              onOpenEssay(essay);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                sound.playPageFlip();
                onOpenEssay(essay);
              }
            }}
          >
            <aside className="atlas-gutter">
              <span className="atlas-index-fig">FIG. 0{idx + 1}</span>
              <span className="atlas-gutter-note">
                Filed {essay.date} · {essay.readTime}
              </span>
              <span className="atlas-gutter-scribble">← worth a detour</span>
            </aside>

            <div className="atlas-column">
              <h2 className="atlas-entry-title">
                <ItalicGlide text={essay.title} />
              </h2>
              <p className="atlas-entry-dek">{essay.excerpt}</p>
              <div className="atlas-two-col-copy">
                {essay.body
                  .filter((b) => !b.startsWith("```") && !/^[-*_]{3,}$/.test(b.trim()))
                  .slice(0, 2)
                  .map((p, i) => (
                    <p key={i}>{p.replace(/^(?:>|!|#{1,3}|[-*])\s+/gm, "")}</p>
                  ))}
              </div>
              <span className="room-read-more-btn">Open full entry →</span>
            </div>
          </article>
        ))}
      </div>
      )}
    </div>
  );
}

/* =====================================================================
   04. SALT & ELSEWHERE. — Horizontal Scenic Boarding-Pass Rail
   ===================================================================== */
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

function FramesGalleryRoom({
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

/* =====================================================================
   05. SALT & STATIC. — Live Oscilloscope / Indie Lab Console
   ===================================================================== */
function StaticConsoleRoom({
  essays,
  onOpenEssay
}: {
  essays: Essay[];
  onOpenEssay: (essay: Essay) => void;
}) {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const active = essays[selectedIdx] ?? essays[0];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        sound.playTabTick();
        setSelectedIdx((i) => (i + 1) % essays.length);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        sound.playTabTick();
        setSelectedIdx((i) => (i - 1 + essays.length) % essays.length);
      } else if (e.key === "Enter" && active) {
        sound.playPageFlip();
        onOpenEssay(active);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [essays.length, active, onOpenEssay]);

  return (
    <div className="static-console-stage">
      <header className="static-console-head">
        <div>
          <p className="room-eyebrow">
            <CategoryIcon category="salt & static." size={15} />
            <span>FREQ 104.2 · WORKBENCH</span>
          </p>
          <h1 className="static-console-title">salt &amp; static.</h1>
        </div>

        <div className="signal-bars" aria-hidden="true">
          <span /><span /><span /><span /><span />
        </div>
      </header>

      {active ? (
        <div className="static-console-grid">
        <div className="static-channel-list" role="list">
          <span className="static-hint">USE ↑ ↓ OR CLICK A SIGNAL</span>
          {essays.map((essay, idx) => (
            <button
              key={essay.id}
              type="button"
              role="listitem"
              className={`static-channel-btn ${idx === selectedIdx ? "is-tuned" : ""}`}
              onClick={() => {
                sound.playTabTick();
                setSelectedIdx(idx);
              }}
            >
              <span className="channel-freq">CH.0{idx + 1}</span>
              <span className="channel-name">{essay.title}</span>
            </button>
          ))}
        </div>

        {active && (
          <motion.article
            key={active.id}
            className="static-monitor"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="monitor-top">
              <span>TUNED · CH.0{selectedIdx + 1}</span>
              <span>{active.date} · {active.readTime}</span>
            </div>
            <h2 className="monitor-title">{active.title}</h2>
            <p className="monitor-dek">{active.excerpt}</p>
            <p className="monitor-body">{plainSnippet(active.body)}</p>
            <button
              type="button"
              className="room-read-more-btn"
              onClick={() => {
                sound.playPageFlip();
                onOpenEssay(active);
              }}
            >
              Open full transmission →
            </button>
          </motion.article>
        )}
      </div>
      ) : (
        <RoomEmptyState category="salt & static." />
      )}
    </div>
  );
}

interface ShelfRoomPageProps {
  category: Category;
  essays: Essay[];
  isNight: boolean;
  onToggleNight: (e: React.MouseEvent<HTMLButtonElement>) => void;
  soundOn: boolean;
  onToggleSound: () => void;
  onBackHome: () => void;
  onSwitchRoom: (category: Category) => void;
  onOpenEssay: (essay: Essay) => void;
}

export function ShelfRoomPage({
  category,
  essays,
  isNight,
  onToggleNight,
  soundOn,
  onToggleSound,
  onBackHome,
  onSwitchRoom,
  onOpenEssay
}: ShelfRoomPageProps) {
  const slug = CATEGORY_SLUGS[category];
  const roomEssays = essays.filter((e) => e.category === category);

  const currentRoomIdx = CATEGORY_TILES.findIndex((t) => t.name === category);
  const prevRoom = CATEGORY_TILES[(currentRoomIdx - 1 + CATEGORY_TILES.length) % CATEGORY_TILES.length].name;
  const nextRoom = CATEGORY_TILES[(currentRoomIdx + 1) % CATEGORY_TILES.length].name;

  const [roomDir, setRoomDir] = useState<-1 | 1>(1);

  const handleGoRoom = (target: Category) => {
    const targetIdx = CATEGORY_TILES.findIndex((t) => t.name === target);
    setRoomDir(targetIdx >= currentRoomIdx ? 1 : -1);
    sound.playPageFlip();
    onSwitchRoom(target);
  };

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [category]);

  return (
    <div className={`shelf-room room-${slug}`} data-hl={ROOM_ACCENT[category]}>
      <header className="room-topbar">
        <div className="container room-topbar-inner">
          <button
            type="button"
            className="room-back-btn icon-trigger"
            onClick={() => {
              sound.playTabTick();
              onBackHome();
            }}
          >
            <ArrowIcon direction="left" size={15} />
            <SunIcon size={16} />
            <span>salt &amp; pixels</span>
          </button>

          <nav className="room-switcher" aria-label="Switch salt & room">
            {CATEGORY_TILES.map((tile) => {
              const word = tile.name.replace("salt & ", "");
              const active = tile.name === category;
              return (
                <button
                  key={tile.name}
                  type="button"
                  className={`room-switch-btn ${active ? "is-active" : ""}`}
                  aria-current={active ? "page" : undefined}
                  onClick={() => handleGoRoom(tile.name)}
                >
                  <span>{word}</span>
                  {active && (
                    <motion.span
                      layoutId="room-active-underline"
                      className="room-switch-underline"
                      transition={{ type: "spring", stiffness: 380, damping: 32 }}
                    />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="room-topbar-controls">
            <button
              type="button"
              className="room-control-btn"
              onClick={onToggleNight}
              aria-pressed={isNight}
            >
              <DayNightIcon size={15} />
              <span>{isNight ? "Night" : "Day"}</span>
            </button>
            <button
              type="button"
              className="room-control-btn"
              onClick={onToggleSound}
              aria-pressed={soundOn}
            >
              {soundOn ? <Volume2Icon size={15} /> : <VolumeXIcon size={15} />}
              <span>{soundOn ? "On" : "Sound"}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="container room-main">
        <AnimatePresence mode="wait" custom={roomDir} initial={false}>
          <motion.div
            key={category}
            custom={roomDir}
            initial={{ opacity: 0, x: roomDir * 44, filter: "blur(3px)" }}
            animate={{ opacity: 1, x: 0, filter: "blur(0px)" }}
            exit={{ opacity: 0, x: -roomDir * 44, filter: "blur(3px)" }}
            transition={{ duration: 0.44, ease: [0.22, 1, 0.36, 1] }}
          >
            {slug === "ink" && <InkPoetryRoom essays={roomEssays} onOpenEssay={onOpenEssay} />}
            {slug === "stories" && <StoriesChapterRoom essays={roomEssays} onOpenEssay={onOpenEssay} />}
            {slug === "silence" && <SilenceHorizonRoom essays={roomEssays} onOpenEssay={onOpenEssay} />}
            {slug === "curiosity" && <CuriosityAtlasRoom essays={roomEssays} onOpenEssay={onOpenEssay} />}
            {slug === "frames" && <FramesGalleryRoom essays={roomEssays} onOpenEssay={onOpenEssay} />}
            {slug === "static" && <StaticConsoleRoom essays={roomEssays} onOpenEssay={onOpenEssay} />}
          </motion.div>
        </AnimatePresence>

        {/* Seamless Room-to-Room Corridor Footer */}
        <nav className="room-corridor" aria-label="Adjacent rooms">
          <button
            type="button"
            className="room-corridor-btn icon-trigger"
            onClick={() => handleGoRoom(prevRoom)}
          >
            <span className="corridor-kicker">
              <ArrowIcon direction="left" size={14} />
              <span>Previous room</span>
            </span>
            <span className="corridor-name">
              <ItalicGlide text={prevRoom} />
            </span>
          </button>

          <button
            type="button"
            className="room-corridor-btn room-corridor-next icon-trigger"
            onClick={() => handleGoRoom(nextRoom)}
          >
            <span className="corridor-kicker">
              <span>Next room</span>
              <ArrowIcon direction="right" size={14} />
            </span>
            <span className="corridor-name">
              <ItalicGlide text={nextRoom} />
            </span>
          </button>
        </nav>
      </main>
    </div>
  );
}
