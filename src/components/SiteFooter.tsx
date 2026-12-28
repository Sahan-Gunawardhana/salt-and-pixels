import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowUpIcon, type ArrowUpIconHandle } from "@animateicons/react/lucide/arrow-up-icon";
import { BookmarkIcon, type BookmarkIconHandle } from "@animateicons/react/lucide/bookmark-icon";
import { BookOpenIcon, type BookOpenIconHandle } from "@animateicons/react/lucide/book-open-icon";
import { CameraIcon, type CameraIconHandle } from "@animateicons/react/lucide/camera-icon";
import { CoffeeIcon, type CoffeeIconHandle } from "@animateicons/react/lucide/coffee-icon";
import { FeatherIcon, type FeatherIconHandle } from "@animateicons/react/lucide/feather-icon";
import { RssIcon, type RssIconHandle } from "@animateicons/react/lucide/rss-icon";
import { ScrollTextIcon, type ScrollTextIconHandle } from "@animateicons/react/lucide/scroll-text-icon";
import { SparklesIcon, type SparklesIconHandle } from "@animateicons/react/lucide/sparkles-icon";
import { SunIcon, type SunIconHandle } from "@animateicons/react/lucide/sun-icon";
import { TerminalIcon, type TerminalIconHandle } from "@animateicons/react/lucide/terminal-icon";
import { CATEGORY_TILES, type Category } from "../data/essays";
import { ItalicGlide } from "./ItalicGlide";
import { PixelDitherEdge } from "./PixelDitherEdge";
import { SharePopover } from "./SharePopover";
import { CheckMarkIcon } from "./SilkyIcons";
import { sound } from "../utils/sound";

type AnyIconHandle =
  | FeatherIconHandle
  | ScrollTextIconHandle
  | SunIconHandle
  | BookOpenIconHandle
  | CameraIconHandle
  | TerminalIconHandle
  | CoffeeIconHandle
  | BookmarkIconHandle
  | RssIconHandle
  | SparklesIconHandle
  | ArrowUpIconHandle;

const SHELF_HL: Record<Category, string> = {
  "salt & ink.": "butter",
  "salt & stories.": "rose",
  "salt & silence.": "sky",
  "salt & curiosity.": "coral",
  "salt & frames.": "sage",
  "salt & static.": "lavender"
};

function FooterShelfButton({
  name,
  isIdleActive,
  onClick
}: {
  name: Category;
  isIdleActive: boolean;
  onClick: () => void;
}) {
  const iconRef = useRef<AnyIconHandle>(null);

  useEffect(() => {
    if (isIdleActive) {
      iconRef.current?.startAnimation();
      const t = window.setTimeout(() => iconRef.current?.stopAnimation(), 1050);
      return () => window.clearTimeout(t);
    }
  }, [isIdleActive]);

  const renderIcon = () => {
    switch (name) {
      case "salt & ink.":
        return <FeatherIcon ref={iconRef as React.RefObject<FeatherIconHandle>} size={16} />;
      case "salt & stories.":
        return <ScrollTextIcon ref={iconRef as React.RefObject<ScrollTextIconHandle>} size={16} />;
      case "salt & silence.":
        return <SunIcon ref={iconRef as React.RefObject<SunIconHandle>} size={16} />;
      case "salt & curiosity.":
        return <BookOpenIcon ref={iconRef as React.RefObject<BookOpenIconHandle>} size={16} />;
      case "salt & frames.":
        return <CameraIcon ref={iconRef as React.RefObject<CameraIconHandle>} size={16} />;
      case "salt & static.":
        return <TerminalIcon ref={iconRef as React.RefObject<TerminalIconHandle>} size={16} />;
    }
  };

  return (
    <button
      type="button"
      data-hl={SHELF_HL[name]}
      className="footer-link-item footer-shelf-link"
      onMouseEnter={() => iconRef.current?.startAnimation()}
      onMouseLeave={() => iconRef.current?.stopAnimation()}
      onFocus={() => iconRef.current?.startAnimation()}
      onBlur={() => iconRef.current?.stopAnimation()}
      onClick={onClick}
    >
      <span className="footer-item-icon" aria-hidden="true">
        {renderIcon()}
      </span>
      <ItalicGlide text={name} className="hl-swipe" />
    </button>
  );
}

interface SiteFooterProps {
  season: string;
  greeting: string;
  visitorCount: number | null;
  rssCopied: boolean;
  onScrollTo: (sectionId: string) => void;
  onSelectCategory: (cat: "Everything" | Category) => void;
  onOpenAbout: () => void;
  onOpenStory?: () => void;
  onCopyRss: () => void;
  onRandomArticle: () => void;
}

export function SiteFooter({
  season,
  greeting,
  visitorCount,
  rssCopied,
  onScrollTo,
  onSelectCategory,
  onOpenAbout,
  onOpenStory,
  onCopyRss,
  onRandomArticle
}: SiteFooterProps) {
  const [idleStep, setIdleStep] = useState(0);
  const [hovered, setHovered] = useState(false);

  const brandSunRef = useRef<SunIconHandle>(null);
  const upRef = useRef<ArrowUpIconHandle>(null);
  const aboutRef = useRef<CoffeeIconHandle>(null);
  const storyRef = useRef<BookOpenIconHandle>(null);
  const archiveRef = useRef<BookmarkIconHandle>(null);
  const rssRef = useRef<RssIconHandle>(null);
  const sparkRef = useRef<SparklesIconHandle>(null);

  useEffect(() => {
    if (hovered) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;

    const exploreRefs = [aboutRef, archiveRef, rssRef, sparkRef];

    const id = window.setInterval(() => {
      if (document.hidden) return;
      setIdleStep((prev) => {
        const next = (prev + 1) % 4;
        const target = exploreRefs[next]?.current;
        target?.startAnimation();
        window.setTimeout(() => target?.stopAnimation(), 1050);

        if (next === 0) {
          brandSunRef.current?.startAnimation();
          window.setTimeout(() => brandSunRef.current?.stopAnimation(), 1100);
        } else if (next === 2) {
          upRef.current?.startAnimation();
          window.setTimeout(() => upRef.current?.stopAnimation(), 1000);
        }
        return next;
      });
    }, 2800);

    return () => window.clearInterval(id);
  }, [hovered]);

  return (
    <footer
      className="site-footer"
      id="footer"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {/* Crisp 4×4 Bayer pixel-art dithering dissolving the page into the footer */}
      <PixelDitherEdge direction="down" className="footer-dither-edge" />

      <div className="container footer-inner">
        <div className="footer-grid">
          <div className="footer-brand-col">
            <a
              href="#hero"
              className="footer-brand-large"
              onMouseEnter={() => brandSunRef.current?.startAnimation()}
              onMouseLeave={() => brandSunRef.current?.stopAnimation()}
              onClick={(e) => {
                e.preventDefault();
                sound.playTabTick();
                onScrollTo("hero");
              }}
            >
              <span className="footer-brand-icon" aria-hidden="true">
                <SunIcon ref={brandSunRef} size={28} />
              </span>
              <span>salt &amp; pixels</span>
            </a>

            <p className="footer-blurb">
              Things I wanted to put somewhere.
            </p>

            <button
              type="button"
              className="footer-top-btn icon-trigger"
              onMouseEnter={() => upRef.current?.startAnimation()}
              onMouseLeave={() => upRef.current?.stopAnimation()}
              onClick={() => {
                sound.playTabTick();
                onScrollTo("hero");
              }}
            >
              <ArrowUpIcon ref={upRef} size={15} />
              <ItalicGlide text="Back to the meadow" />
            </button>

            <img
              src="/assets/all-three-napping.gif"
              alt="Ginger, Duckie, and Sunny napping together"
              className="footer-napping-pets"
              width={148}
              height={88}
              loading="lazy"
              decoding="async"
            />
          </div>

          <div className="footer-col">
            <p className="footer-col-heading">Shelves</p>
            <div className="footer-col-links">
              {CATEGORY_TILES.map((tile, idx) => (
                <FooterShelfButton
                  key={tile.name}
                  name={tile.name}
                  isIdleActive={!hovered && idleStep === idx}
                  onClick={() => {
                    sound.playTabTick();
                    onSelectCategory(tile.name);
                    onScrollTo("writing");
                  }}
                />
              ))}
            </div>
          </div>

          <nav className="footer-col" aria-label="Footer navigation">
            <p className="footer-col-heading">Explore</p>
            <div className="footer-col-links">
              <button
                type="button"
                data-hl="butter"
                className="footer-link-item"
                onMouseEnter={() => aboutRef.current?.startAnimation()}
                onMouseLeave={() => aboutRef.current?.stopAnimation()}
                onClick={() => {
                  sound.playPageFlip();
                  onOpenAbout();
                }}
              >
                <span className="footer-item-icon" aria-hidden="true">
                  <CoffeeIcon ref={aboutRef} size={16} />
                </span>
                <ItalicGlide text="About" className="hl-swipe" />
              </button>

              <a
                href="#writing"
                data-hl="sky"
                className="footer-link-item"
                onMouseEnter={() => archiveRef.current?.startAnimation()}
                onMouseLeave={() => archiveRef.current?.stopAnimation()}
                onClick={(e) => {
                  e.preventDefault();
                  sound.playTabTick();
                  onSelectCategory("Everything");
                  onScrollTo("writing");
                }}
              >
                <span className="footer-item-icon" aria-hidden="true">
                  <BookmarkIcon ref={archiveRef} size={16} />
                </span>
                <ItalicGlide text="Archive" className="hl-swipe" />
              </a>

              {onOpenStory && (
                <a
                  href="/story"
                  data-hl="butter"
                  className="footer-link-item"
                  onMouseEnter={() => storyRef.current?.startAnimation()}
                  onMouseLeave={() => storyRef.current?.stopAnimation()}
                  onClick={(e) => {
                    e.preventDefault();
                    sound.playTabTick();
                    onOpenStory();
                  }}
                >
                  <span className="footer-item-icon" aria-hidden="true">
                    <BookOpenIcon ref={storyRef} size={16} />
                  </span>
                  <ItalicGlide text="Read a story" className="hl-swipe" />
                </a>
              )}

              <button
                type="button"
                data-hl="coral"
                className="footer-link-item"
                onMouseEnter={() => rssRef.current?.startAnimation()}
                onMouseLeave={() => rssRef.current?.stopAnimation()}
                onClick={onCopyRss}
              >
                <span className="footer-item-icon" aria-hidden="true">
                  {rssCopied ? <CheckMarkIcon size={16} /> : <RssIcon ref={rssRef} size={16} />}
                </span>
                <span className="animated-label-slot">
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.span
                      key={rssCopied ? "copied" : "rss"}
                      initial={{ opacity: 0, y: 7 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -7 }}
                      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                    >
                      {rssCopied ? "Copied" : "RSS"}
                    </motion.span>
                  </AnimatePresence>
                </span>
              </button>

              <button
                type="button"
                data-hl="lavender"
                className="footer-link-item"
                onMouseEnter={() => sparkRef.current?.startAnimation()}
                onMouseLeave={() => sparkRef.current?.stopAnimation()}
                onClick={onRandomArticle}
              >
                <span className="footer-item-icon" aria-hidden="true">
                  <SparklesIcon ref={sparkRef} size={16} />
                </span>
                <ItalicGlide text="Random article" className="hl-swipe" />
              </button>

              <SharePopover
                variant="footer"
                align="right"
                direction="up"
                label="Share"
                filename="salt-and-pixels"
                options={{
                  theme: "editorial",
                  eyebrow: "salt & pixels",
                  title: "salt & pixels",
                  subtitle: "Things I wanted to put somewhere.",
                  meta: `${season} · ${greeting}`,
                  accent: "butter",
                  cleanPath: "/"
                }}
              />
            </div>
          </nav>
        </div>

        <div className="footer-bottom">
          <p className="copyright">© 2026 salt &amp; pixels</p>
          <p className="footer-colophon-note">
            {season} · {greeting}
            {visitorCount !== null && (
              <>
                {" · "}
                <span className="footer-visitor-count">
                  {visitorCount.toLocaleString()} {visitorCount === 1 ? "visitor" : "visitors"}
                </span>
              </>
            )}
          </p>
        </div>
      </div>

      <img
        src="/assets/duck-family-and-cat.gif"
        alt=""
        className="footer-duck-parade"
        width={270}
        height={58}
        loading="lazy"
        decoding="async"
        aria-hidden="true"
      />
      <div className="pixel-grass-strip" aria-hidden="true" />
    </footer>
  );
}
