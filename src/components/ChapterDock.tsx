import { useEffect, useRef, useState } from "react";
import { BookmarkIcon, type BookmarkIconHandle } from "@animateicons/react/lucide/bookmark-icon";
import { CompassIcon, type CompassIconHandle } from "@animateicons/react/lucide/compass-icon";
import { FeatherIcon, type FeatherIconHandle } from "@animateicons/react/lucide/feather-icon";
import { RssIcon, type RssIconHandle } from "@animateicons/react/lucide/rss-icon";
import { SunIcon, type SunIconHandle } from "@animateicons/react/lucide/sun-icon";
import { sound } from "../utils/sound";

interface Chapter {
  id: string;
  index: string;
  label: string;
}

const CHAPTERS: Chapter[] = [
  { id: "hero", index: "01", label: "Meadow" },
  { id: "featured", index: "02", label: "Latest" },
  { id: "categories", index: "03", label: "Rooms" },
  { id: "writing", index: "04", label: "Writing" },
  { id: "footer", index: "05", label: "Index" }
];

type AnyIconHandle =
  | SunIconHandle
  | BookmarkIconHandle
  | CompassIconHandle
  | FeatherIconHandle
  | RssIconHandle;

interface TabItemProps {
  chapter: Chapter;
  isActive: boolean;
  onClick: () => void;
}

function BookmarkPill({ chapter, isActive, onClick }: TabItemProps) {
  const iconRef = useRef<AnyIconHandle>(null);

  useEffect(() => {
    if (!isActive) return;
    iconRef.current?.startAnimation();

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;

    const id = window.setInterval(() => {
      if (document.hidden) return;
      iconRef.current?.stopAnimation();
      window.setTimeout(() => iconRef.current?.startAnimation(), 60);
    }, 5500);

    return () => window.clearInterval(id);
  }, [isActive]);

  const renderIcon = () => {
    switch (chapter.id) {
      case "hero":
        return <SunIcon ref={iconRef as React.RefObject<SunIconHandle>} size={16} />;
      case "featured":
        return <BookmarkIcon ref={iconRef as React.RefObject<BookmarkIconHandle>} size={16} />;
      case "categories":
        return <CompassIcon ref={iconRef as React.RefObject<CompassIconHandle>} size={16} />;
      case "writing":
        return <FeatherIcon ref={iconRef as React.RefObject<FeatherIconHandle>} size={16} />;
      default:
        return <RssIcon ref={iconRef as React.RefObject<RssIconHandle>} size={16} />;
    }
  };

  return (
    <button
      type="button"
      className={`book-tab ${isActive ? "is-active" : ""}`}
      onMouseEnter={() => iconRef.current?.startAnimation()}
      onMouseLeave={() => iconRef.current?.stopAnimation()}
      onFocus={() => iconRef.current?.startAnimation()}
      onBlur={() => iconRef.current?.stopAnimation()}
      onClick={() => {
        sound.playTabTick();
        iconRef.current?.startAnimation();
        onClick();
      }}
      aria-current={isActive ? "true" : undefined}
      aria-label={`Jump to ${chapter.label}`}
    >
      <span className="book-tab-icon" aria-hidden="true">
        {renderIcon()}
      </span>
      <span className="book-tab-reveal">
        <span className="book-tab-reveal-inner">
          <span className="book-tab-num">{chapter.index}</span>
          <span className="book-tab-label">{chapter.label}</span>
        </span>
      </span>
    </button>
  );
}

interface ChapterDockProps {
  onJump: (sectionId: string) => void;
}

export function ChapterDock({ onJump }: ChapterDockProps) {
  const [activeId, setActiveId] = useState<string>("hero");

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setActiveId(entry.target.id);
          }
        });
      },
      { rootMargin: "-40% 0px -45% 0px", threshold: 0 }
    );

    CHAPTERS.forEach(({ id }) => {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, []);

  return (
    <nav className="book-tabs" aria-label="Notebook page tabs">
      {CHAPTERS.map((chapter) => (
        <BookmarkPill
          key={chapter.id}
          chapter={chapter}
          isActive={activeId === chapter.id}
          onClick={() => {
            setActiveId(chapter.id);
            onJump(chapter.id);
          }}
        />
      ))}
    </nav>
  );
}
