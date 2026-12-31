import { useEffect, useRef } from "react";
import { motion } from "motion/react";
import { BookOpenIcon, type BookOpenIconHandle } from "@animateicons/react/lucide/book-open-icon";
import { CameraIcon, type CameraIconHandle } from "@animateicons/react/lucide/camera-icon";
import { FeatherIcon, type FeatherIconHandle } from "@animateicons/react/lucide/feather-icon";
import { ScrollTextIcon, type ScrollTextIconHandle } from "@animateicons/react/lucide/scroll-text-icon";
import { SunIcon as AnimatedSunIcon, type SunIconHandle } from "@animateicons/react/lucide/sun-icon";
import { TerminalIcon, type TerminalIconHandle } from "@animateicons/react/lucide/terminal-icon";
import type { Category } from "../../data/essays";
import { ItalicGlide } from "../ItalicGlide";

export function plainSnippet(blocks: string[], fallback = ""): string {
  const first = blocks.find(
    (b) => !b.startsWith("```") && !b.trim().startsWith("![") && !/^[-*_]{3,}$/.test(b.trim())
  );
  if (!first) return fallback;
  return first.replace(/^(?:>|!|#{1,3}|[-*])\s+/gm, "").trim();
}

export function extractFirstPhoto(blocks: string[]): { src: string; alt: string } | null {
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

export const ROOM_ACCENT: Record<Category, string> = {
  "salt & ink.": "butter",
  "salt & stories.": "rose",
  "salt & silence.": "sky",
  "salt & curiosity.": "coral",
  "salt & frames.": "sage",
  "salt & static.": "lavender"
};

export function toRoman(num: number): string {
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

export function seasonLabelFromDate(dateStr: string): string {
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

export function RoomEmptyState({ category }: { category: Category }) {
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

