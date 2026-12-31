import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import gsap from "gsap";
import { BookOpenIcon, type BookOpenIconHandle } from "@animateicons/react/lucide/book-open-icon";
import { CameraIcon, type CameraIconHandle } from "@animateicons/react/lucide/camera-icon";
import { FeatherIcon, type FeatherIconHandle } from "@animateicons/react/lucide/feather-icon";
import { ScrollTextIcon, type ScrollTextIconHandle } from "@animateicons/react/lucide/scroll-text-icon";
import { SearchIcon, type SearchIconHandle } from "@animateicons/react/lucide/search-icon";
import { SunIcon, type SunIconHandle } from "@animateicons/react/lucide/sun-icon";
import { TerminalIcon, type TerminalIconHandle } from "@animateicons/react/lucide/terminal-icon";
import { CATEGORY_TILES, type Category, type Essay } from "../data/essays";
import { ArrowIcon, RandomSparkIcon } from "./SilkyIcons";
import { EmptyStateIllustration } from "./EmptyStateIllustration";
import { ProtectedPhoto } from "./ProtectedPhoto";
import { DepixelHeading } from "./DepixelHeading";
import { EssayShareButton } from "./EssayShareButton";
import { ItalicGlide } from "./ItalicGlide";
import { SectionGreeter, type DaylightPhase } from "./SectionGreeter";
import type { Season, WeatherKind } from "./SeasonalAtmosphere";
import { sound } from "../utils/sound";

type RowIconHandle =
  | SunIconHandle
  | FeatherIconHandle
  | ScrollTextIconHandle
  | BookOpenIconHandle
  | CameraIconHandle
  | TerminalIconHandle;

const ENTRY_HL: Record<Category, string> = {
  "salt & ink.": "butter",
  "salt & stories.": "rose",
  "salt & silence.": "sky",
  "salt & curiosity.": "coral",
  "salt & frames.": "sage",
  "salt & static.": "lavender"
};

function WritingEntry({
  essay,
  index,
  isRolled,
  isIdleActive,
  onOpen
}: {
  essay: Essay;
  index: number;
  isRolled: boolean;
  isIdleActive: boolean;
  onOpen: (essay: Essay) => void;
}) {
  const iconRef = useRef<RowIconHandle>(null);

  useEffect(() => {
    if (isIdleActive) {
      iconRef.current?.startAnimation();
      const t = window.setTimeout(() => iconRef.current?.stopAnimation(), 1100);
      return () => window.clearTimeout(t);
    }
  }, [isIdleActive]);

  const renderCategoryIcon = () => {
    switch (essay.category) {
      case "salt & ink.":
        return <FeatherIcon ref={iconRef as React.RefObject<FeatherIconHandle>} size={15} />;
      case "salt & stories.":
        return <ScrollTextIcon ref={iconRef as React.RefObject<ScrollTextIconHandle>} size={15} />;
      case "salt & silence.":
        return <SunIcon ref={iconRef as React.RefObject<SunIconHandle>} size={15} />;
      case "salt & curiosity.":
        return <BookOpenIcon ref={iconRef as React.RefObject<BookOpenIconHandle>} size={15} />;
      case "salt & frames.":
        return <CameraIcon ref={iconRef as React.RefObject<CameraIconHandle>} size={15} />;
      case "salt & static.":
        return <TerminalIcon ref={iconRef as React.RefObject<TerminalIconHandle>} size={15} />;
    }
  };

  const quickRead = parseInt(essay.readTime, 10) <= 3;

  return (
    <article
      data-hl={ENTRY_HL[essay.category]}
      className={`essay-row writing-entry icon-trigger ${isRolled ? "is-rolled" : ""}`}
      tabIndex={0}
      role="button"
      aria-label={`Read ${essay.title}`}
      onMouseEnter={() => iconRef.current?.startAnimation()}
      onMouseLeave={() => iconRef.current?.stopAnimation()}
      onClick={() => {
        sound.playPageFlip();
        onOpen(essay);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          sound.playPageFlip();
          onOpen(essay);
        }
      }}
    >
      <div className="writing-entry-top">
        <span className="writing-entry-num">{String(index + 1).padStart(2, "0")}</span>
        <span className="writing-entry-cat">
          {renderCategoryIcon()}
          <span>{essay.category}</span>
        </span>
        {essay.nsfw && (
          <span className="nsfw-tag" title="Mature themes or adult language">
            18+
          </span>
        )}
        {index === 0 && <span className="margin-scribble">new!</span>}
        {index !== 0 && quickRead && <span className="margin-scribble">quick read</span>}
        <span className="writing-entry-meta">
          {essay.date} · {essay.readTime}
          {essay.chapters && essay.chapters.length > 0
            ? ` · ${essay.chapters.length} ${essay.chapters.length === 1 ? "ch." : "chapters"}`
            : ""}
        </span>
      </div>

      <h3 className="writing-entry-title">
        <a
          href={`/p/${encodeURIComponent(essay.id)}`}
          className="seo-card-link"
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
              e.stopPropagation();
              return;
            }
            e.preventDefault();
          }}
        >
          <ItalicGlide text={essay.title} className="hl-swipe" />
        </a>
      </h3>

      <div className="writing-entry-foot">
        <p className="writing-entry-excerpt" style={{ margin: 0 }}>{essay.excerpt}</p>
        <EssayShareButton essay={essay} align="right" direction="up" />
      </div>
    </article>
  );
}

interface SyncedFramePin {
  id: string;
  title: string;
  imageUrl: string;
  date: string;
}

interface EssayArchiveProps {
  essays: Essay[];
  loading?: boolean;
  pinterestPins?: SyncedFramePin[];
  activeCategory: Category;
  season: Season;
  weather?: WeatherKind;
  daylight?: DaylightPhase;
  isNight?: boolean;
  greeting: string;
  onCategoryChange: (cat: Category) => void;
  onOpenEssay: (essay: Essay) => void;
  onOpenRoom?: (cat: Category) => void;
  onOpenFrames?: () => void;
}

export function EssayArchive({
  essays,
  loading = false,
  pinterestPins = [],
  activeCategory,
  season,
  weather = "clear",
  daylight = "afternoon",
  isNight = false,
  greeting: _greeting,
  onCategoryChange,
  onOpenEssay,
  onOpenRoom,
  onOpenFrames
}: EssayArchiveProps) {
  const [query, setQuery] = useState("");
  const [rolledId, setRolledId] = useState<string | null>(null);
  const [isRolling, setIsRolling] = useState(false);
  const [idleEntryIdx, setIdleEntryIdx] = useState(0);
  const [listHovered, setListHovered] = useState(false);
  const [failedPinIds, setFailedPinIds] = useState<Record<string, true>>({});
  const [framesLimit, setFramesLimit] = useState(6);
  const barRef = useRef<HTMLDivElement>(null);
  const underlineRef = useRef<HTMLSpanElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchIconRef = useRef<SearchIconHandle>(null);
  const hasMounted = useRef(false);
  const rollTimersRef = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      rollTimersRef.current.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  // Periodically wake one article's icon + title when idle
  useEffect(() => {
    if (listHovered || isRolling) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;

    const id = window.setInterval(() => {
      if (document.hidden) return;
      setIdleEntryIdx((prev) => prev + 1);
    }, 4200);

    return () => window.clearInterval(id);
  }, [listHovered, isRolling]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return essays.filter((essay) => {
      // When searching, search across all rooms so the visitor always finds what they typed
      const catMatch = q.length > 0 || essay.category === activeCategory;
      const qMatch =
        !q ||
        essay.title.toLowerCase().includes(q) ||
        essay.excerpt.toLowerCase().includes(q) ||
        essay.category.toLowerCase().includes(q);
      return catMatch && qMatch;
    });
  }, [essays, activeCategory, query]);

  const positionUnderline = () => {
    const bar = barRef.current;
    const line = underlineRef.current;
    if (!bar || !line) return;
    const activeTab = bar.querySelector<HTMLButtonElement>(".filter-tab.is-active");
    if (!activeTab) return;
    const barRect = bar.getBoundingClientRect();
    const tabRect = activeTab.getBoundingClientRect();
    line.style.width = `${tabRect.width}px`;
    line.style.transform = `translate3d(${tabRect.left - barRect.left}px, 0, 0)`;
  };

  useEffect(() => {
    positionUnderline();
    window.addEventListener("resize", positionUnderline);
    if (document.fonts?.ready) {
      document.fonts.ready.then(positionUnderline);
    }
    return () => window.removeEventListener("resize", positionUnderline);
  }, [activeCategory]);

  useEffect(() => {
    if (!hasMounted.current) {
      hasMounted.current = true;
      return;
    }
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced || !listRef.current) return;
    const rows = listRef.current.querySelectorAll(".essay-row");
    if (rows.length > 0) {
      gsap.fromTo(
        rows,
        { y: 14, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.45,
          stagger: 0.04,
          ease: "power3.out",
          clearProps: "opacity,transform",
          overwrite: "auto"
        }
      );
    }
  }, [filtered]);

  const handleSurpriseRoll = () => {
    const pool = filtered.length > 0 ? filtered : essays;
    if (isRolling) return;
    if (pool.length === 0) {
      if (validPinterestPins.length > 0) {
        sound.playPageFlip();
        onOpenFrames?.();
      }
      return;
    }
    if (pool.length === 1) {
      sound.playPageFlip();
      onOpenEssay(pool[0]);
      return;
    }

    setIsRolling(true);
    rollTimersRef.current.forEach((id) => window.clearTimeout(id));
    rollTimersRef.current = [];

    const steps = Math.min(6, Math.max(3, pool.length));
    let lastIdx = -1;

    for (let i = 0; i < steps; i++) {
      const delay = i * 95;
      const timerId = window.setTimeout(() => {
        let nextIdx = Math.floor(Math.random() * pool.length);
        if (pool.length > 1 && nextIdx === lastIdx) {
          nextIdx = (nextIdx + 1) % pool.length;
        }
        lastIdx = nextIdx;
        const pick = pool[nextIdx];
        setRolledId(pick.id);
        sound.playTabTick();

        if (i === steps - 1) {
          const openId = window.setTimeout(() => {
            sound.playPageFlip();
            setIsRolling(false);
            setRolledId(null);
            onOpenEssay(pick);
          }, 260);
          rollTimersRef.current.push(openId);
        }
      }, delay);
      rollTimersRef.current.push(timerId);
    }
  };

  const validPinterestPins = pinterestPins.filter((p) => !failedPinIds[p.id]);
  const showFramesGrid =
    validPinterestPins.length > 0 &&
    query.trim().length === 0 &&
    activeCategory === "salt & frames.";
  const visibleFrames = showFramesGrid ? validPinterestPins.slice(0, framesLimit) : [];
  const remainingFrames = showFramesGrid
    ? Math.max(0, validPinterestPins.length - visibleFrames.length)
    : 0;
  const totalCount = essays.length + validPinterestPins.length;
  const shownCount =
    activeCategory === "salt & frames." && query.trim().length === 0
      ? filtered.length + validPinterestPins.length
      : filtered.length;
  const firstPopulatedCategory: Category =
    essays[0]?.category ?? (validPinterestPins.length > 0 ? "salt & frames." : "salt & ink.");

  return (
    <section className="section section-writing" id="writing">
      <div className="container">
        <div className="archive-top">
          <div className="archive-heading-with-greeter">
            <div>
              <p className="kicker kicker-with-pixel reveal-fade">
                <span>06</span>
                <span className="desk-status">
                  · {totalCount} {totalCount === 1 ? "entry" : "entries"}
                </span>
              </p>
              <DepixelHeading as="h2" text="Recents" className="display-heading" />
            </div>

            <SectionGreeter
              animal="dog"
              season={season}
              weather={weather}
              isSearching={query.trim().length > 0}
              daylight={daylight}
              isNight={isNight}
            />
          </div>

          <div className="archive-controls reveal-fade">
            <button
              type="button"
              className="surprise-btn icon-trigger"
              onClick={handleSurpriseRoll}
              disabled={isRolling}
            >
              <RandomSparkIcon size={15} />
              <span>{isRolling ? "Picking..." : "Surprise me"}</span>
            </button>

            <div className="search-field icon-trigger">
              <SearchIcon ref={searchIconRef} size={16} />
              <input
                type="search"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  searchIconRef.current?.startAnimation();
                }}
                placeholder="Find a note..."
                aria-label="Search essays"
              />
            </div>
          </div>
        </div>

        <div className="filter-row reveal-fade">
          <div ref={barRef} className="filter-bar" role="tablist" aria-label="Filter by topic">
            <span ref={underlineRef} className="filter-underline" aria-hidden="true" />
            {CATEGORY_TILES.map((tile) => {
              const cat = tile.name;
              return (
                <button
                  key={cat}
                  type="button"
                  role="tab"
                  data-hl={ENTRY_HL[cat]}
                  aria-selected={activeCategory === cat}
                  className={`filter-tab ${activeCategory === cat ? "is-active" : ""}`}
                  onClick={() => {
                    sound.playTabTick();
                    setQuery("");
                    setFramesLimit(6);
                    onCategoryChange(cat);
                  }}
                >
                  <span className="hl-swipe">
                    {cat.replace("salt & ", "").replace(".", "")}
                  </span>
                </button>
              );
            })}
          </div>

          <span className="filter-count" aria-live="polite">
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={`${activeCategory}-${shownCount}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              >
                {activeCategory === "salt & frames."
                  ? `${shownCount} ${shownCount === 1 ? "frame" : "frames"}`
                  : `${shownCount} ${shownCount === 1 ? "article" : "articles"}`}
              </motion.span>
            </AnimatePresence>
          </span>
        </div>

        <div
          ref={listRef}
          className={`essay-list writing-grid ${isRolling ? "is-rolling" : ""}`}
          aria-live="polite"
          onMouseEnter={() => setListHovered(true)}
          onMouseLeave={() => setListHovered(false)}
        >
          {loading && filtered.length === 0 && visibleFrames.length === 0 ? (
            <div className="px-skel-stack" aria-label="Loading articles" role="status">
              {[0, 1, 2].map((i) => (
                <div key={i} className="writing-entry px-skel-entry" aria-hidden="true">
                  <div className="px-skel-row">
                    <span className="px-skel" style={{ width: 26, height: 12 }} />
                    <span className="px-skel" style={{ width: 108, height: 12 }} />
                    <span className="px-skel" style={{ width: 84, height: 12, marginLeft: "auto" }} />
                  </div>
                  <span className="px-skel" style={{ width: i === 1 ? "62%" : "76%", height: 26 }} />
                  <span className="px-skel" style={{ width: "92%", height: 14 }} />
                  <span className="px-skel" style={{ width: "68%", height: 14 }} />
                </div>
              ))}
            </div>
          ) : filtered.length === 0 && visibleFrames.length === 0 ? (
            <EmptyStateIllustration
              query={query}
              onReset={() => {
                sound.playTabTick();
                if (query.trim()) {
                  setQuery("");
                } else {
                  onCategoryChange(firstPopulatedCategory);
                }
              }}
            />
          ) : (
            filtered.map((essay, idx) => (
              <WritingEntry
                key={essay.id}
                essay={essay}
                index={idx}
                isRolled={rolledId === essay.id}
                isIdleActive={!listHovered && !isRolling && idx === idleEntryIdx % filtered.length}
                onOpen={onOpenEssay}
              />
            ))
          )}
        </div>

        {visibleFrames.length > 0 && (
          <div className="recents-frames-block">
            <div className="recents-frames-grid">
              {visibleFrames.map((pin, idx) => (
                <motion.button
                  key={`recent-pin-${pin.id}`}
                  type="button"
                  className="recents-frame-tile"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.4, delay: Math.min(idx * 0.04, 0.2), ease: [0.22, 1, 0.36, 1] }}
                  onClick={() => {
                    sound.playPageFlip();
                    onOpenFrames?.();
                  }}
                  aria-label="View frame in salt and frames"
                >
                  <ProtectedPhoto
                    src={pin.imageUrl}
                    alt={pin.title || "Photograph"}
                    className="recents-frame-photo"
                    imgClassName="recents-frame-img"
                    onImageError={() =>
                      setFailedPinIds((prev) => (prev[pin.id] ? prev : { ...prev, [pin.id]: true }))
                    }
                  />
                </motion.button>
              ))}
            </div>
          </div>
        )}

        <div className="archive-footer" style={{ display: "flex", flexWrap: "wrap", gap: "18px", alignItems: "center" }}>
          {remainingFrames > 0 && (
            <button
              type="button"
              className="text-cta icon-trigger"
              onClick={() => {
                sound.playTabTick();
                setFramesLimit((n) => n + 6);
              }}
            >
              <ItalicGlide text={`View more frames (+${remainingFrames})`} />
              <ArrowIcon size={15} />
            </button>
          )}

          {onOpenRoom && (
            <button
              type="button"
              className="text-cta icon-trigger"
              onClick={() => {
                sound.playTabTick();
                onOpenRoom(activeCategory);
              }}
            >
              <ItalicGlide text={`Open ${activeCategory}`} />
              <ArrowIcon size={15} />
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
