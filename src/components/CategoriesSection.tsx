import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { BookOpenIcon, type BookOpenIconHandle } from "@animateicons/react/lucide/book-open-icon";
import { CameraIcon, type CameraIconHandle } from "@animateicons/react/lucide/camera-icon";
import { FeatherIcon, type FeatherIconHandle } from "@animateicons/react/lucide/feather-icon";
import { ScrollTextIcon, type ScrollTextIconHandle } from "@animateicons/react/lucide/scroll-text-icon";
import { SunIcon, type SunIconHandle } from "@animateicons/react/lucide/sun-icon";
import { TerminalIcon, type TerminalIconHandle } from "@animateicons/react/lucide/terminal-icon";
import { CATEGORY_TILES, type Category, type Essay } from "../data/essays";
import { DepixelHeading } from "./DepixelHeading";
import { ItalicGlide } from "./ItalicGlide";
import { SectionGreeter, type DaylightPhase } from "./SectionGreeter";
import type { Season } from "./SeasonalAtmosphere";
import { sound } from "../utils/sound";

type TileHandle =
  | FeatherIconHandle
  | ScrollTextIconHandle
  | SunIconHandle
  | BookOpenIconHandle
  | CameraIconHandle
  | TerminalIconHandle;

const CATEGORY_HL: Record<Category, string> = {
  "salt & ink.": "butter",
  "salt & stories.": "rose",
  "salt & silence.": "sky",
  "salt & curiosity.": "coral",
  "salt & frames.": "sage",
  "salt & static.": "lavender"
};

interface ShelfWordProps {
  name: Category;
  count: number;
  isSelected: boolean;
  isIdleActive: boolean;
  isDimmed: boolean;
  onHoverStart: () => void;
  onSelect: () => void;
}

function ShelfWord({
  name,
  count,
  isSelected,
  isIdleActive,
  isDimmed,
  onHoverStart,
  onSelect
}: ShelfWordProps) {
  const iconRef = useRef<TileHandle>(null);
  const word = name.replace("salt & ", "");

  useEffect(() => {
    if (isIdleActive) {
      iconRef.current?.startAnimation();
      const t = window.setTimeout(() => iconRef.current?.stopAnimation(), 1100);
      return () => window.clearTimeout(t);
    }
  }, [isIdleActive]);

  const renderIcon = () => {
    switch (name) {
      case "salt & ink.":
        return <FeatherIcon ref={iconRef as React.RefObject<FeatherIconHandle>} size={17} />;
      case "salt & stories.":
        return <ScrollTextIcon ref={iconRef as React.RefObject<ScrollTextIconHandle>} size={17} />;
      case "salt & silence.":
        return <SunIcon ref={iconRef as React.RefObject<SunIconHandle>} size={17} />;
      case "salt & curiosity.":
        return <BookOpenIcon ref={iconRef as React.RefObject<BookOpenIconHandle>} size={17} />;
      case "salt & frames.":
        return <CameraIcon ref={iconRef as React.RefObject<CameraIconHandle>} size={17} />;
      case "salt & static.":
        return <TerminalIcon ref={iconRef as React.RefObject<TerminalIconHandle>} size={17} />;
    }
  };

  return (
    <button
      type="button"
      role="listitem"
      data-hl={CATEGORY_HL[name]}
      className={`shelf-word-btn ${isSelected ? "is-selected" : ""} ${
        isDimmed ? "is-dimmed" : ""
      }`}
      onMouseEnter={() => {
        iconRef.current?.startAnimation();
        onHoverStart();
      }}
      onMouseLeave={() => {
        iconRef.current?.stopAnimation();
      }}
      onFocus={() => {
        iconRef.current?.startAnimation();
        onHoverStart();
      }}
      onBlur={() => {
        iconRef.current?.stopAnimation();
      }}
      onClick={() => {
        sound.playTabTick();
        iconRef.current?.startAnimation();
        onSelect();
      }}
    >
      <span className="shelf-word-icon" aria-hidden="true">
        {renderIcon()}
      </span>
      <ItalicGlide text={word} className="shelf-word-text hl-swipe" />
      <sup className="shelf-word-count">{String(count).padStart(2, "0")}</sup>
    </button>
  );
}

interface CategoriesSectionProps {
  essays: Essay[];
  extraFramesCount?: number;
  activeCategory: Category;
  season?: Season;
  daylight?: DaylightPhase;
  isNight?: boolean;
  onSelectCategory: (category: Category) => void;
}

export function CategoriesSection({
  essays,
  extraFramesCount = 0,
  activeCategory,
  season = "winter",
  daylight = "afternoon",
  isNight = false,
  onSelectCategory
}: CategoriesSectionProps) {
  const [hoveredCategory, setHoveredCategory] = useState<Category | null>(null);
  const populatedIndices = CATEGORY_TILES.reduce<number[]>((acc, tile, idx) => {
    const count =
      essays.filter((e) => e.category === tile.name).length +
      (tile.name === "salt & frames." ? extraFramesCount : 0);
    if (count > 0) acc.push(idx);
    return acc;
  }, []);

  const [spotlightIndex, setSpotlightIndex] = useState(() =>
    populatedIndices.length > 0 ? populatedIndices[0] : 0
  );

  // Keep spotlight on a populated shelf once posts/frames load
  useEffect(() => {
    if (populatedIndices.length === 0) return;
    if (!populatedIndices.includes(spotlightIndex)) {
      setSpotlightIndex(populatedIndices[0]);
    }
  }, [populatedIndices.join(","), spotlightIndex]);

  // Spotlight only shelves that actually have content (skip empty shelves).
  // Pauses on hover; when the pointer leaves, resumes cycling populated shelves.
  useEffect(() => {
    if (hoveredCategory !== null) return;
    if (populatedIndices.length <= 1) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;

    const id = window.setInterval(() => {
      if (document.hidden) return;
      setSpotlightIndex((prev) => {
        const choices = populatedIndices.filter((i) => i !== prev);
        if (choices.length === 0) return populatedIndices[0] ?? 0;
        return choices[Math.floor(Math.random() * choices.length)];
      });
    }, 3600);

    return () => window.clearInterval(id);
  }, [hoveredCategory, populatedIndices.join(",")]);

  const spotlightCategory = CATEGORY_TILES[spotlightIndex]?.name ?? CATEGORY_TILES[0].name;
  const focusedCategory: Category = hoveredCategory ?? spotlightCategory;
  const latestInCat = essays.find((e) => e.category === focusedCategory);

  return (
    <section className="section section-categories" id="categories">
      <div className="container">
        <div className="section-intro section-intro-row">
          <div>
            <p className="kicker kicker-with-pixel reveal-fade">
              <span>03</span>
              <svg className="pixel-doodle pixel-flower" width="15" height="15" viewBox="0 0 7 7" shapeRendering="crispEdges" aria-hidden="true">
                <rect x="3" y="0" width="1" height="2" fill="#e6a817" />
                <rect x="1" y="2" width="2" height="1" fill="#e6a817" />
                <rect x="4" y="2" width="2" height="1" fill="#e6a817" />
                <rect x="3" y="2" width="1" height="1" fill="#d95d39" />
                <rect x="3" y="3" width="1" height="4" fill="#4db862" />
                <rect x="2" y="5" width="1" height="1" fill="#4db862" />
              </svg>
            </p>
            <DepixelHeading as="h2" text="Categories" className="display-heading" />
          </div>

          <SectionGreeter animal="duck" season={season} daylight={daylight} isNight={isNight} />
        </div>

        <div
          className="sunlit-shelf reveal-fade"
          onMouseLeave={() => setHoveredCategory(null)}
        >
          <div className="sunlit-shelf-line" role="list" aria-label="Blog categories">
            <span className="sunlit-shelf-prefix" aria-hidden="true">
              salt &amp;
            </span>

            <div className="sunlit-shelf-words">
              {CATEGORY_TILES.map((tile) => {
                const count =
                  essays.filter((e) => e.category === tile.name).length +
                  (tile.name === "salt & frames." ? extraFramesCount : 0);
                const isFocused = focusedCategory === tile.name;
                return (
                  <ShelfWord
                    key={tile.name}
                    name={tile.name}
                    count={count}
                    isSelected={isFocused || activeCategory === tile.name}
                    isIdleActive={isFocused}
                    isDimmed={focusedCategory !== tile.name}
                    onHoverStart={() => setHoveredCategory(tile.name)}
                    onSelect={() => onSelectCategory(tile.name)}
                  />
                );
              })}
            </div>
          </div>

          <div className="sunlit-shelf-whisper" aria-live="polite">
            <AnimatePresence mode="wait" initial={false}>
              <motion.p
                key={focusedCategory}
                className="sunlit-whisper-line"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
              >
                <span className="sunlit-whisper-cat">{focusedCategory}</span>
                {latestInCat ? (
                  <>
                    <span className="sunlit-whisper-dash" aria-hidden="true">—</span>
                    <span className="sunlit-whisper-title">{latestInCat.title}</span>
                  </>
                ) : focusedCategory === "salt & frames." && extraFramesCount > 0 ? (
                  <>
                    <span className="sunlit-whisper-dash" aria-hidden="true">—</span>
                    <span className="sunlit-whisper-title">
                      {extraFramesCount} {extraFramesCount === 1 ? "frame" : "frames"}
                    </span>
                  </>
                ) : null}
              </motion.p>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </section>
  );
}
