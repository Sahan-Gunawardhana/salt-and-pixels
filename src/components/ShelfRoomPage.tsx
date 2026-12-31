import { lazy, Suspense, useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Volume2Icon } from "@animateicons/react/lucide/volume-2-icon";
import { VolumeXIcon } from "@animateicons/react/lucide/volume-x-icon";
import "../styles/rooms.css";
import { CATEGORY_TILES, type Category, type Essay } from "../data/essays";
import { ArrowIcon, DayNightIcon, SunIcon } from "./SilkyIcons";
import { ItalicGlide } from "./ItalicGlide";
import { sound } from "../utils/sound";
import { CATEGORY_SLUGS, categoryFromPathname, ROOM_ACCENT } from "./rooms/roomShared";

export { CATEGORY_SLUGS, categoryFromPathname };

const InkPoetryRoom = lazy(() => import("./rooms/InkPoetryRoom").then((m) => ({ default: m.InkPoetryRoom })));
const StoriesChapterRoom = lazy(() => import("./rooms/StoriesChapterRoom").then((m) => ({ default: m.StoriesChapterRoom })));
const SilenceHorizonRoom = lazy(() => import("./rooms/SilenceHorizonRoom").then((m) => ({ default: m.SilenceHorizonRoom })));
const CuriosityAtlasRoom = lazy(() => import("./rooms/CuriosityAtlasRoom").then((m) => ({ default: m.CuriosityAtlasRoom })));
const FramesGalleryRoom = lazy(() => import("./rooms/FramesGalleryRoom").then((m) => ({ default: m.FramesGalleryRoom })));
const StaticConsoleRoom = lazy(() => import("./rooms/StaticConsoleRoom").then((m) => ({ default: m.StaticConsoleRoom })));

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
              aria-label={isNight ? "Switch to day theme" : "Switch to night theme"}
            >
              <DayNightIcon size={15} />
              <span>{isNight ? "Night" : "Day"}</span>
            </button>
            <button
              type="button"
              className="room-control-btn"
              onClick={onToggleSound}
              aria-pressed={soundOn}
              aria-label={soundOn ? "Mute subtle site sounds" : "Enable subtle site sounds"}
            >
              {soundOn ? <Volume2Icon size={15} /> : <VolumeXIcon size={15} />}
              <span>{soundOn ? "On" : "Sound"}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="container room-main">
        <Suspense fallback={<div style={{ minHeight: "60vh" }} />}>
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
        </Suspense>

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
