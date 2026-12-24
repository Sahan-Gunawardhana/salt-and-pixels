import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import { Volume2Icon } from "@animateicons/react/lucide/volume-2-icon";
import { VolumeXIcon } from "@animateicons/react/lucide/volume-x-icon";
import { ESSAYS, type Category, type Essay } from "./data/essays";
import { ChapterDock } from "./components/ChapterDock";
import { CursorBee } from "./components/CursorBee";
import { HeroMeadow } from "./components/HeroMeadow";
import { SeasonalAtmosphere, type Season } from "./components/SeasonalAtmosphere";
import { SectionGreeter } from "./components/SectionGreeter";
import { DepixelHeading } from "./components/DepixelHeading";
import { LatestTicket } from "./components/LatestTicket";
import { CategoriesSection } from "./components/CategoriesSection";
import { EssayArchive } from "./components/EssayArchive";
import { ReaderSheet } from "./components/ReaderSheet";
import { ShelfRoomPage, CATEGORY_SLUGS, categoryFromPathname } from "./components/ShelfRoomPage";
import { AdminCmsPage } from "./components/AdminCmsPage";
import { SiteFooter } from "./components/SiteFooter";
import {
  CloseIcon,
  DayNightIcon,
  SunIcon
} from "./components/SilkyIcons";
import { sound } from "./utils/sound";

gsap.registerPlugin(ScrollTrigger);

type AppRoute = "home" | "admin" | Category;

const THEME_STORAGE_KEY = "salt-pixels-theme";

function readStoredTheme(): boolean | null {
  try {
    const val = localStorage.getItem(THEME_STORAGE_KEY);
    if (val === "night") return true;
    if (val === "day") return false;
  } catch {
    // ignore
  }
  return null;
}

const SECRET_DESK_SLUG = "_studio-9x4k2m";

function resolveRoute(): AppRoute {
  const clean = window.location.pathname.replace(/^\/+|\/+$/g, "").toLowerCase();
  if (clean === SECRET_DESK_SLUG) return "admin";
  const cat = categoryFromPathname(window.location.pathname);
  if (cat) return cat;
  return "home";
}

export function App() {
  const [route, setRoute] = useState<AppRoute>(resolveRoute);
  const [essays, setEssays] = useState<Essay[]>(ESSAYS);
  const [activeEssay, setActiveEssay] = useState<Essay | null>(null);
  const [sheetDir, setSheetDir] = useState<-1 | 1>(1);
  const [activeCategory, setActiveCategory] = useState<"Everything" | Category>("Everything");
  const storedTheme = readStoredTheme();
  const [isNight, setIsNight] = useState<boolean>(storedTheme ?? false);
  const [daylight, setDaylight] = useState<"morning" | "afternoon" | "evening" | "night">("afternoon");
  const [season, setSeason] = useState<Season>("winter");
  const [greeting, setGreeting] = useState("slow afternoon");
  const [themeRipple, setThemeRipple] = useState<{
    key: number;
    x: number;
    y: number;
    radius: number;
    toNight: boolean;
  } | null>(null);
  const [soundOn, setSoundOn] = useState(false);
  const [rssCopied, setRssCopied] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [visitorCount, setVisitorCount] = useState<number | null>(null);
  const lenisRef = useRef<Lenis | null>(null);
  const userToggledTheme = useRef(storedTheme !== null);

  // Privacy-first visitor count (zero cookies, zero tracking)
  useEffect(() => {
    fetch("/api/visitors", { method: "POST", cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { count?: number } | null) => {
        if (typeof data?.count === "number") {
          setVisitorCount(data.count);
        }
      })
      .catch(() => {});
  }, []);

  // Fetch live published posts from Cloudflare D1 (/api/posts)
  const fetchLivePosts = () => {
    fetch("/api/posts", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { posts?: Essay[] } | null) => {
        if (Array.isArray(data?.posts)) {
          setEssays(data.posts);
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    fetchLivePosts();
  }, []);

  // Open an article directly when arriving via a clean shared link (e.g. /#essay-id)
  useEffect(() => {
    const hashId = window.location.hash.replace(/^#/, "");
    if (!hashId || essays.length === 0) return;
    const match = essays.find((e) => e.id === hashId);
    if (match) setActiveEssay(match);
  }, [essays]);

  // Sync current season, daylight & greeting from the server using the user's timezone (re-checks every 15 mins)
  useEffect(() => {
    const syncEnvironment = () => {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      fetch(`/api/server-time?tz=${encodeURIComponent(tz)}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then(
          (
            data: {
              isNight?: boolean;
              daylight?: "morning" | "afternoon" | "evening" | "night";
              season?: Season;
              greeting?: string;
            } | null
          ) => {
            if (!data) return;
            if (data.season) setSeason(data.season);
            if (data.daylight) setDaylight(data.daylight);
            if (data.greeting) setGreeting(data.greeting);
          }
        )
        .catch(() => {});
    };

    syncEnvironment();
    const id = window.setInterval(syncEnvironment, 15 * 60 * 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setRoute(resolveRoute());
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const navigateTo = (target: AppRoute) => {
    if (target === route) return;
    const nextPath =
      target === "home"
        ? "/"
        : target === "admin"
          ? `/${SECRET_DESK_SLUG}`
          : `/${CATEGORY_SLUGS[target]}`;
    window.history.pushState({}, "", nextPath);
    setRoute(target);
    window.scrollTo({ top: 0 });
  };

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", isNight ? "night" : "day");
    sound.setNightMode(isNight);
  }, [isNight]);

  useEffect(() => {
    document.documentElement.setAttribute("data-daylight", daylight);
  }, [daylight]);

  useEffect(() => {
    document.documentElement.setAttribute("data-season", season);
  }, [season]);

  // Instant, smooth Day/Night toggle with subtle translucent radial pulse & localStorage persistence
  const handleToggleDayNight = (e: React.MouseEvent<HTMLButtonElement>) => {
    sound.playTabTick();
    userToggledTheme.current = true;
    const nextNight = !isNight;
    setIsNight(nextNight);

    try {
      localStorage.setItem(THEME_STORAGE_KEY, nextNight ? "night" : "day");
    } catch {
      // ignore
    }

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const radius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    );

    const key = Date.now();
    setThemeRipple({ key, x, y, radius, toNight: nextNight });

    window.setTimeout(() => {
      setThemeRipple((cur) => (cur && cur.key === key ? null : cur));
    }, 440);
  };

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;

    const lenis = new Lenis({
      lerp: 0.068,
      wheelMultiplier: 0.85,
      smoothWheel: true
    });
    lenisRef.current = lenis;

    lenis.on("scroll", ScrollTrigger.update);
    const tick = (time: number) => lenis.raf(time * 1000);
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);

    const ctx = route === "home" ? gsap.context(() => {
      document.querySelectorAll<HTMLElement>(".reveal-fade").forEach((el) => {
        gsap.fromTo(
          el,
          { y: 18, opacity: 0 },
          {
            y: 0,
            opacity: 1,
            duration: 0.8,
            ease: "power3.out",
            clearProps: "opacity,transform",
            scrollTrigger: { trigger: el, start: "top 92%", once: true }
          }
        );
      });

      document.querySelectorAll<HTMLElement>(".scroll-scale-card").forEach((card) => {
        gsap.fromTo(
          card,
          { scale: 0.94, y: 34, opacity: 0.4 },
          {
            scale: 1,
            y: 0,
            opacity: 1,
            ease: "none",
            scrollTrigger: { trigger: card, start: "top 95%", end: "clamp(top 50%)", scrub: true }
          }
        );
      });

      gsap.fromTo(
        ".essay-row",
        { y: 20, opacity: 0.2, filter: "blur(3px)" },
        {
          y: 0,
          opacity: 1,
          filter: "blur(0px)",
          stagger: 0.05,
          ease: "none",
          clearProps: "filter,opacity,transform",
          scrollTrigger: { trigger: ".essay-list", start: "top 94%", end: "clamp(top 46%)", scrub: true }
        }
      );
    }) : null;

    return () => {
      ctx?.revert();
      gsap.ticker.remove(tick);
      lenis.destroy();
      lenisRef.current = null;
    };
  }, [route]);

  // Pause Lenis smooth-scroll while a sheet is open so native wheel/touch scrolling inside the sheet works
  useEffect(() => {
    if (activeEssay || aboutOpen) {
      lenisRef.current?.stop();
    } else {
      lenisRef.current?.start();
    }
  }, [activeEssay, aboutOpen]);

  const scrollToSection = (sectionId: string) => {
    const el = document.getElementById(sectionId);
    if (!el) return;
    if (lenisRef.current) {
      lenisRef.current.scrollTo(el, { offset: 0 });
    } else {
      el.scrollIntoView({ behavior: "smooth" });
    }
  };

  const handleStepEssay = (dir: -1 | 1) => {
    if (!activeEssay || essays.length === 0) return;
    setSheetDir(dir);
    const idx = essays.findIndex((e) => e.id === activeEssay.id);
    const nextIdx = (idx + dir + essays.length) % essays.length;
    setActiveEssay(essays[nextIdx]);
  };

  const handleRandomArticle = () => {
    if (essays.length === 0) return;
    sound.playPageFlip();
    const pick = essays[Math.floor(Math.random() * essays.length)];
    setActiveEssay(pick);
  };

  const handleRssClick = () => {
    navigator.clipboard?.writeText(`${window.location.origin}/rss.xml`).catch(() => {});
    sound.playCopyChime();
    setRssCopied(true);
    window.setTimeout(() => setRssCopied(false), 2200);
  };

  const lead = essays[0] ?? null;

  if (route === "admin") {
    return (
      <>
        {themeRipple && (
          <div
            key={themeRipple.key}
            className={`theme-ripple-wave ${themeRipple.toNight ? "to-night" : "to-day"}`}
            style={{
              left: `${themeRipple.x - themeRipple.radius}px`,
              top: `${themeRipple.y - themeRipple.radius}px`,
              width: `${themeRipple.radius * 2}px`,
              height: `${themeRipple.radius * 2}px`
            }}
            aria-hidden="true"
          />
        )}
        <AdminCmsPage
          isNight={isNight}
          onToggleNight={handleToggleDayNight}
          onBackHome={() => navigateTo("home")}
          onPostsChanged={fetchLivePosts}
        />
      </>
    );
  }

  if (route !== "home") {
    return (
      <>
        <CursorBee />
        <SeasonalAtmosphere season={season} />
        {themeRipple && (
          <div
            key={themeRipple.key}
            className={`theme-ripple-wave ${themeRipple.toNight ? "to-night" : "to-day"}`}
            style={{
              left: `${themeRipple.x - themeRipple.radius}px`,
              top: `${themeRipple.y - themeRipple.radius}px`,
              width: `${themeRipple.radius * 2}px`,
              height: `${themeRipple.radius * 2}px`
            }}
            aria-hidden="true"
          />
        )}
        <ShelfRoomPage
          category={route}
          essays={essays}
          isNight={isNight}
          onToggleNight={handleToggleDayNight}
          soundOn={soundOn}
          onToggleSound={() => setSoundOn(sound.toggle())}
          onBackHome={() => navigateTo("home")}
          onSwitchRoom={(cat) => navigateTo(cat)}
          onOpenEssay={setActiveEssay}
        />
        <ReaderSheet
          essay={activeEssay}
          direction={sheetDir}
          onClose={() => setActiveEssay(null)}
          onPrev={() => handleStepEssay(-1)}
          onNext={() => handleStepEssay(1)}
        />
      </>
    );
  }

  return (
    <>
      {/* Minimal Top Masthead with Day/Night & Sound Toggles */}
      <header className="masthead">
        <a
          href="#hero"
          className="wordmark icon-trigger"
          onClick={(e) => {
            e.preventDefault();
            scrollToSection("hero");
          }}
        >
          <SunIcon size={19} />
          <span>salt &amp; pixels</span>
        </a>
        <div className="masthead-right">
          <button
            type="button"
            className="masthead-control"
            onClick={handleToggleDayNight}
            aria-pressed={isNight}
            title="Switch between day and night"
          >
            <DayNightIcon size={16} />
            <span>{isNight ? "Night" : "Day"}</span>
          </button>

          <button
            type="button"
            className="masthead-control"
            onClick={() => setSoundOn(sound.toggle())}
            aria-pressed={soundOn}
            title={soundOn ? "Mute sounds" : "Enable subtle sounds"}
          >
            {soundOn ? <Volume2Icon size={16} /> : <VolumeXIcon size={16} />}
            <span>{soundOn ? "Sound on" : "Sound"}</span>
          </button>

          <a
            href="#writing"
            className="masthead-link"
            onClick={(e) => {
              e.preventDefault();
              sound.playTabTick();
              scrollToSection("writing");
            }}
          >
            Writing
          </a>
        </div>
      </header>

      {/* Right-Edge Reactive Notebook Tabs */}
      <ChapterDock onJump={scrollToSection} />

      {/* 16-bit Pixel Bee Trailing Behind Cursor */}
      <CursorBee />

      {/* Current Season Atmospheric Effect (snowfall in winter, petals in spring, leaves in autumn) */}
      <SeasonalAtmosphere season={season} />

      {/* Fast GPU-Composited Day/Night Spread Ripple */}
      {themeRipple && (
        <div
          key={themeRipple.key}
          className={`theme-ripple-wave ${themeRipple.toNight ? "to-night" : "to-day"}`}
          style={{
            left: `${themeRipple.x - themeRipple.radius}px`,
            top: `${themeRipple.y - themeRipple.radius}px`,
            width: `${themeRipple.radius * 2}px`,
            height: `${themeRipple.radius * 2}px`
          }}
          aria-hidden="true"
        />
      )}

      <main>
        {/* 01. Hero — Live pixel-by-pixel meadow reacting to day/night & season */}
        <HeroMeadow
          isNight={isNight}
          season={season}
          daylight={daylight}
          onScrollDown={() => scrollToSection("featured")}
        />

        {/* Welcome strip */}
        <div className="desk-welcome reveal-fade">
          <div className="container desk-welcome-inner">
            <p className="desk-welcome-line">
              Hey, glad you stopped by.
            </p>
            <span className="desk-welcome-season">
              {season} · {greeting}
            </span>
          </div>
        </div>

        {/* 02. Latest — Borderless Sunlit Editorial Spread */}
        <section className="section section-sunlit" id="featured">
          <div className="container">
            <div className="section-intro section-intro-row">
              <div>
                <p className="kicker kicker-with-pixel reveal-fade">
                  <span>02</span>
                  {/* Tiny 16-bit Pixel Steaming Mug (animated rising steam) */}
                  <svg className="pixel-doodle pixel-mug" width="15" height="15" viewBox="0 0 8 8" shapeRendering="crispEdges" aria-hidden="true">
                    <rect className="mug-steam mug-steam-1" x="2" y="0" width="1" height="1" fill="currentColor" />
                    <rect className="mug-steam mug-steam-2" x="4" y="0" width="1" height="1" fill="currentColor" />
                    <rect x="1" y="2" width="5" height="5" fill="currentColor" opacity="0.72" />
                    <rect x="2" y="3" width="3" height="1" fill="#e6a817" />
                    <rect x="6" y="3" width="1" height="3" fill="currentColor" opacity="0.72" />
                  </svg>
                </p>
                <DepixelHeading as="h2" text="Latest" className="display-heading" />
              </div>

              <SectionGreeter animal="cat" season={season} daylight={daylight} isNight={isNight} />
            </div>

            <LatestTicket essay={lead} onOpen={setActiveEssay} />
          </div>
        </section>

        {/* 03. Categories — Click any salt & shelf to enter its dedicated themed room */}
        <CategoriesSection
          essays={essays}
          activeCategory={activeCategory}
          season={season}
          daylight={daylight}
          isNight={isNight}
          onSelectCategory={(cat) => navigateTo(cat)}
        />

        {/* 04. Recent writing — 8 most recent articles with search, filter & view all */}
        <EssayArchive
          essays={essays}
          activeCategory={activeCategory}
          season={season}
          daylight={daylight}
          isNight={isNight}
          greeting={greeting}
          onCategoryChange={setActiveCategory}
          onOpenEssay={setActiveEssay}
        />

        {/* 05. Footer — Animated Icons, Shelves, Explore & Pixel Grass */}
        <SiteFooter
          isNight={isNight}
          season={season}
          visitorCount={visitorCount}
          rssCopied={rssCopied}
          onScrollTo={scrollToSection}
          onSelectCategory={(cat) => {
            if (cat === "Everything") {
              setActiveCategory("Everything");
              scrollToSection("writing");
            } else {
              navigateTo(cat);
            }
          }}
          onOpenAbout={() => setAboutOpen(true)}
          onCopyRss={handleRssClick}
          onRandomArticle={handleRandomArticle}
        />
      </main>

      <ReaderSheet
        essay={activeEssay}
        direction={sheetDir}
        onClose={() => setActiveEssay(null)}
        onPrev={() => handleStepEssay(-1)}
        onNext={() => handleStepEssay(1)}
      />

      {/* About Sheet */}
      <AnimatePresence>
        {aboutOpen && (
          <motion.div
            className="reader-backdrop is-open"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                sound.playSheetClose();
                setAboutOpen(false);
              }
            }}
          >
            <motion.article
              className="reader-sheet about-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="about-modal-title"
              initial={{ opacity: 0, y: 28, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 18, scale: 0.97 }}
              transition={{ duration: 0.52, ease: [0.22, 1, 0.36, 1] }}
            >
              <div className="reader-header">
                <span className="reader-issue">About</span>
                <button
                  type="button"
                  className="reader-close icon-trigger"
                  onClick={() => {
                    sound.playSheetClose();
                    setAboutOpen(false);
                  }}
                >
                  <span>Close</span>
                  <CloseIcon size={15} />
                </button>
              </div>
              <div className="reader-scroll" data-lenis-prevent>
                <h2 className="reader-title" id="about-modal-title">
                  About
                </h2>
                <div className="reader-content">
                  <p>
                    Just a personal blog for random thoughts, short poems, trip notes, things I looked up, and small side projects.
                  </p>
                  <p>No accounts, no cookies, no tracking.</p>
                </div>
              </div>
            </motion.article>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
