import { ArrowDownIcon as AnimateArrowDown } from "@animateicons/react/lucide/arrow-down-icon";
import { ArrowLeftIcon as AnimateArrowLeft } from "@animateicons/react/lucide/arrow-left-icon";
import { ArrowRightIcon as AnimateArrowRight } from "@animateicons/react/lucide/arrow-right-icon";
import { ArrowUpIcon as AnimateArrowUp } from "@animateicons/react/lucide/arrow-up-icon";
import { BookmarkIcon as AnimateBookmark } from "@animateicons/react/lucide/bookmark-icon";
import { BookOpenIcon as AnimateBookOpen } from "@animateicons/react/lucide/book-open-icon";
import { CameraIcon as AnimateCamera } from "@animateicons/react/lucide/camera-icon";
import { CheckIcon as AnimateCheck } from "@animateicons/react/lucide/check-icon";
import { CoffeeIcon as AnimateCoffee } from "@animateicons/react/lucide/coffee-icon";
import { CompassIcon as AnimateCompass } from "@animateicons/react/lucide/compass-icon";
import { FeatherIcon as AnimateFeather } from "@animateicons/react/lucide/feather-icon";
import { Maximize2Icon as AnimateMaximize2 } from "@animateicons/react/lucide/maximize-2-icon";
import { Minimize2Icon as AnimateMinimize2 } from "@animateicons/react/lucide/minimize-2-icon";
import { RssIcon as AnimateRss } from "@animateicons/react/lucide/rss-icon";
import { ScrollTextIcon as AnimateScrollText } from "@animateicons/react/lucide/scroll-text-icon";
import { SearchIcon as AnimateSearch } from "@animateicons/react/lucide/search-icon";
import { SparklesIcon as AnimateSparkles } from "@animateicons/react/lucide/sparkles-icon";
import { SunIcon as AnimateSun } from "@animateicons/react/lucide/sun-icon";
import { SunMoonIcon as AnimateSunMoon } from "@animateicons/react/lucide/sun-moon-icon";
import { TerminalIcon as AnimateTerminal } from "@animateicons/react/lucide/terminal-icon";
import { XIcon as AnimateX } from "@animateicons/react/lucide/x-icon";
import type { Category } from "../data/essays";

interface IconProps {
  size?: number;
  className?: string;
}

export function SunIcon({ size = 18, className = "" }: IconProps) {
  return <AnimateSun size={size} className={`motion-icon ${className}`} />;
}

export function DayNightIcon({ size = 16, className = "" }: IconProps) {
  return <AnimateSunMoon size={size} className={`motion-icon ${className}`} />;
}

export function CoffeeCupIcon({ size = 18, className = "" }: IconProps) {
  return <AnimateCoffee size={size} className={`motion-icon ${className}`} />;
}

export function CompassIcon({ size = 18, className = "" }: IconProps) {
  return <AnimateCompass size={size} className={`motion-icon ${className}`} />;
}

export function FeatherPenIcon({ size = 18, className = "" }: IconProps) {
  return <AnimateFeather size={size} className={`motion-icon ${className}`} />;
}

export function BookmarkIcon({ size = 18, className = "" }: IconProps) {
  return <AnimateBookmark size={size} className={`motion-icon ${className}`} />;
}

export function RssFeedIcon({ size = 16, className = "" }: IconProps) {
  return <AnimateRss size={size} className={`motion-icon ${className}`} />;
}

export function CheckMarkIcon({ size = 16, className = "" }: IconProps) {
  return <AnimateCheck size={size} className={`motion-icon ${className}`} />;
}

export function SearchIcon({ size = 16, className = "" }: IconProps) {
  return <AnimateSearch size={size} className={`motion-icon ${className}`} />;
}

export function ArrowIcon({
  size = 16,
  direction = "right",
  className = ""
}: IconProps & { direction?: "right" | "left" }) {
  return direction === "right" ? (
    <AnimateArrowRight size={size} className={`motion-icon ${className}`} />
  ) : (
    <AnimateArrowLeft size={size} className={`motion-icon ${className}`} />
  );
}

export function ArrowUpPixelIcon({ size = 15, className = "" }: IconProps) {
  return <AnimateArrowUp size={size} className={`motion-icon ${className}`} />;
}

export function ScrollDownIcon({ size = 18, className = "" }: IconProps) {
  return <AnimateArrowDown size={size} className={`motion-icon ${className}`} />;
}

export function FocusModeIcon({
  size = 15,
  active = false,
  className = ""
}: IconProps & { active?: boolean }) {
  return active ? (
    <AnimateMinimize2 size={size} className={`motion-icon ${className}`} />
  ) : (
    <AnimateMaximize2 size={size} className={`motion-icon ${className}`} />
  );
}

export function CloseIcon({ size = 16, className = "" }: IconProps) {
  return <AnimateX size={size} className={`motion-icon ${className}`} />;
}

export function RandomSparkIcon({ size = 15, className = "" }: IconProps) {
  return <AnimateSparkles size={size} className={`motion-icon ${className}`} />;
}

export function CategoryIcon({ category, size = 16 }: { category: Category; size?: number }) {
  switch (category) {
    case "salt & ink.":
      return <AnimateFeather size={size} className="motion-icon" />;
    case "salt & stories.":
      return <AnimateScrollText size={size} className="motion-icon" />;
    case "salt & silence.":
      return <AnimateSun size={size} className="motion-icon" />;
    case "salt & curiosity.":
      return <AnimateBookOpen size={size} className="motion-icon" />;
    case "salt & frames.":
      return <AnimateCamera size={size} className="motion-icon" />;
    case "salt & static.":
      return <AnimateTerminal size={size} className="motion-icon" />;
  }
}
