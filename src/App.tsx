import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { Volume2Icon } from "@animateicons/react/lucide/volume-2-icon";
import { VolumeXIcon } from "@animateicons/react/lucide/volume-x-icon";
import { ESSAYS, type Category, type Essay } from "./data/essays";
import { STATIC_FRAMES } from "./data/frames";
import { ChapterDock } from "./components/ChapterDock";
import { CursorBee } from "./components/CursorBee";
import { HeroMeadow } from "./components/HeroMeadow";
import { SeasonalAtmosphere, type Season, type WeatherKind } from "./components/SeasonalAtmosphere";
import { SectionGreeter } from "./components/SectionGreeter";
import { DepixelHeading } from "./components/DepixelHeading";
import { LatestTicket } from "./components/LatestTicket";
import { CategoriesSection } from "./components/CategoriesSection";
import { EssayArchive } from "./components/EssayArchive";
import { CATEGORY_SLUGS, categoryFromPathname } from "./utils/routes";
import {
  CloseIcon,
  SunIcon
} from "./components/SilkyIcons";
import { EclipseThemeToggle } from "./components/EclipseThemeToggle";
import { sound } from "./utils/sound";

const SiteFooter = lazy(() =>
  import("./components/SiteFooter").then((m) => ({ default: m.SiteFooter }))
);

const CommunityJukebox = lazy(() =>
  import("./components/CommunityJukebox").then((m) => ({ default: m.CommunityJukebox }))
);
const CreatorNoteSection = lazy(() =>
  import("./components/CreatorNoteSection").then((m) => ({ default: m.CreatorNoteSection }))
);
const ReaderSheet = lazy(() =>
  import("./components/ReaderSheet").then((m) => ({ default: m.ReaderSheet }))
);
const ShelfRoomPage = lazy(() =>
  import("./components/ShelfRoomPage").then((m) => ({ default: m.ShelfRoomPage }))
);
const AdminCmsPage = lazy(() =>
  import("./components/AdminCmsPage").then((m) => ({ default: m.AdminCmsPage }))
);
const StoryReaderPage = lazy(() =>
  import("./components/StoryReaderPage").then((m) => ({ default: m.StoryReaderPage }))
);

gsap.registerPlugin(ScrollTrigger);

type AppRoute = "home" | "admin" | "story" | Category;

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
const FEATURE_STORY_READER = import.meta.env.DEV;

function resolveRoute(): AppRoute {
  const clean = window.location.pathname.replace(/^\/+|\/+$/g, "").toLowerCase();
  if (clean === SECRET_DESK_SLUG) return "admin";
  if (FEATURE_STORY_READER && (clean === "story" || clean === "read")) return "story";
  const cat = categoryFromPathname(window.location.pathname);
  if (cat) return cat;
  return "home";
}

function getInitialLocalEnv(): {
  daylight: "morning" | "afternoon" | "evening" | "night";
  season: Season;
  greeting: string;
} {
  const now = new Date();
  const h = now.getHours();
  const daylight: "morning" | "afternoon" | "evening" | "night" =
    h >= 5 && h < 12 ? "morning" : h >= 12 && h < 17 ? "afternoon" : h >= 17 && h < 20 ? "evening" : "night";
  const greeting =
    h >= 5 && h < 12 ? "morning" : h >= 12 && h < 17 ? "afternoon" : h >= 17 && h < 20 ? "evening" : "late night";

  const start = new Date(now.getFullYear(), 0, 0);
  const doy = Math.floor((now.getTime() - start.getTime()) / 86_400_000);
  const northern: Season =
    doy >= 79 && doy < 172
      ? "spring"
      : doy >= 172 && doy < 265
        ? "summer"
        : doy >= 265 && doy < 355
          ? "autumn"
          : "winter";
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  const isSouthern = /^(Australia\/|Pacific\/Auckland|Pacific\/Fiji|America\/Argentina|America\/Sao_Paulo|America\/Santiago|Africa\/Johannesburg|Antarctica\/)/.test(
    tz
  );
  const flip: Record<Season, Season> = {
    spring: "autumn",
    summer: "winter",
    autumn: "spring",
    winter: "summer"
  };
  return { daylight, season: isSouthern ? flip[northern] : northern, greeting };
}

export function App() {
  const initialEnv = getInitialLocalEnv();
  const [route, setRoute] = useState<AppRoute>(resolveRoute);
  const [essays, setEssays] = useState<Essay[]>(ESSAYS);
  const [postsLoading, setPostsLoading] = useState<boolean>(true);
  const [pinterestPins, setPinterestPins] = useState<
    Array<{ id: string; title: string; imageUrl: string; date: string }>
  >(() =>
    STATIC_FRAMES.map((f) => ({
      id: f.id,
      title: f.title,
      imageUrl: f.imageUrl,
      date: f.date
    }))
  );
  const [activeEssay, setActiveEssay] = useState<Essay | null>(null);
  const [sheetDir, setSheetDir] = useState<-1 | 1>(1);
  const [activeCategory, setActiveCategory] = useState<Category>(
    () => ESSAYS[0]?.category ?? "salt & ink."
  );
  const storedTheme = readStoredTheme();
  const [isNight, setIsNight] = useState<boolean>(storedTheme ?? false);
  const [daylight, setDaylight] = useState<"morning" | "afternoon" | "evening" | "night">(
    initialEnv.daylight
  );
  const [season, setSeason] = useState<Season>(initialEnv.season);
  const [greeting, setGreeting] = useState(initialEnv.greeting);
  const [weather, setWeather] = useState<WeatherKind>("clear");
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
  const [contactEmail, setContactEmail] = useState<string | null>(null);
  const [contactLoading, setContactLoading] = useState(false);
  const [contactCopied, setContactCopied] = useState(false);
  const [contactError, setContactError] = useState<string | null>(null);
  const [visitorCount, setVisitorCount] = useState<number | null>(null);
  const userToggledTheme = useRef(storedTheme !== null);

  // Privacy-first human visitor count:
  // 1) Immediately GET current count so the footer displays without delay.
  // 2) Only POST an increment after real human engagement (scroll / tap / mouse move / key)
  //    plus >= 1.8s dwell on a visible tab, deduplicated per day in localStorage + D1.
  //    Headless bots, link expanders, and passive crawlers never trigger a count.
  useEffect(() => {
    let alive = true;
    fetch("/api/visitors", { method: "GET", cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { count?: number } | null) => {
        if (alive && typeof data?.count === "number") {
          setVisitorCount(data.count);
        }
      })
      .catch(() => {});

    const todayKey = new Date().toISOString().slice(0, 10);
    let skipCount =
      Boolean(navigator.webdriver) || window.location.pathname.startsWith("/_studio-9x4k2m");
    try {
      if (sessionStorage.getItem("salt-pixels-desk-session")) skipCount = true;
      if (localStorage.getItem("salt-pixels-visit-day") === todayKey) skipCount = true;
    } catch {
      // ignore storage restrictions
    }
    if (skipCount) {
      return () => {
        alive = false;
      };
    }

    let interacted = false;
    let dwellReady = false;
    let sent = false;

    const tryRecordHumanVisit = () => {
      if (sent || !alive || !interacted || !dwellReady || document.hidden) return;
      sent = true;
      cleanupListeners();
      try {
        localStorage.setItem("salt-pixels-visit-day", todayKey);
      } catch {
        // ignore
      }
      fetch("/api/visitors", { method: "POST", cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { count?: number } | null) => {
          if (alive && typeof data?.count === "number") {
            setVisitorCount(data.count);
          }
        })
        .catch(() => {});
    };

    const onHumanSignal = () => {
      interacted = true;
      tryRecordHumanVisit();
    };

    const cleanupListeners = () => {
      window.removeEventListener("scroll", onHumanSignal);
      window.removeEventListener("pointermove", onHumanSignal);
      window.removeEventListener("touchstart", onHumanSignal);
      window.removeEventListener("keydown", onHumanSignal);
    };

    window.addEventListener("scroll", onHumanSignal, { passive: true, once: true });
    window.addEventListener("pointermove", onHumanSignal, { passive: true, once: true });
    window.addEventListener("touchstart", onHumanSignal, { passive: true, once: true });
    window.addEventListener("keydown", onHumanSignal, { passive: true, once: true });

    const dwellTimer = window.setTimeout(() => {
      dwellReady = true;
      tryRecordHumanVisit();
    }, 1800);

    return () => {
      alive = false;
      window.clearTimeout(dwellTimer);
      cleanupListeners();
    };
  }, []);

  // Fetch live published posts from Cloudflare D1 (/api/posts)
  const fetchLivePosts = () => {
    fetch("/api/posts", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { posts?: Essay[] } | null) => {
        if (Array.isArray(data?.posts)) {
          setEssays(data.posts);
          if (data.posts.length > 0) {
            setActiveCategory((cur) =>
              data.posts!.some((p) => p.category === cur) ? cur : data.posts![0].category
            );
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        setPostsLoading(false);
      });
  };

  useEffect(() => {
    fetchLivePosts();
    fetch("/api/pinterest", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && Array.isArray(data.pins)) {
          const remotePins = data.pins.filter(
            (p: { imageUrl?: string }) => typeof p?.imageUrl === "string" && p.imageUrl
          );
          setPinterestPins([
            ...STATIC_FRAMES.map((f) => ({
              id: f.id,
              title: f.title,
              imageUrl: f.imageUrl,
              date: f.date
            })),
            ...remotePins
          ]);
        }
      })
      .catch(() => {});
  }, []);

  // Open an article directly when arriving via a clean shared link (/p/essay-id or /#essay-id)
  useEffect(() => {
    if (essays.length === 0) return;
    const pathMatch = window.location.pathname.match(/^\/p\/([^/]+)/);
    let targetId = "";
    if (pathMatch?.[1]) {
      try {
        targetId = decodeURIComponent(pathMatch[1]);
      } catch {
        targetId = pathMatch[1];
      }
    } else {
      targetId = window.location.hash.replace(/^#/, "");
    }
    if (!targetId) return;
    const match = essays.find((e) => e.id === targetId);
    if (match) setActiveEssay(match);
  }, [essays]);

  // Keep document.title and canonical URL synced on client-side navigation for search engines & bookmarks
  useEffect(() => {
    const origin = window.location.origin;
    let nextTitle = "salt & pixels";
    let nextCanonical = `${origin}/`;

    if (activeEssay) {
      nextTitle = `${activeEssay.title} · salt & pixels`;
      nextCanonical = `${origin}/p/${encodeURIComponent(activeEssay.id)}`;
    } else if (route !== "home" && route !== "admin" && route !== "story") {
      nextTitle = `${route} · salt & pixels`;
      nextCanonical = `${origin}/${CATEGORY_SLUGS[route]}`;
    }

    document.title = nextTitle;
    const canonEl = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (canonEl) canonEl.href = nextCanonical;
  }, [route, activeEssay]);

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
              weather?: WeatherKind;
            } | null
          ) => {
            if (!data) return;
            if (data.season) setSeason(data.season);
            if (data.daylight) setDaylight(data.daylight);
            if (data.greeting) setGreeting(data.greeting);
            if (data.weather) setWeather(data.weather);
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
          : target === "story"
            ? "/story"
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

  // Butter-smooth GPU-composited circular Day/Night spread from the exact button clicked
  const handleToggleDayNight = (e: React.MouseEvent<HTMLButtonElement>) => {
    sound.playTabTick();
    userToggledTheme.current = true;
    const nextNight = !isNight;

    const applyTheme = () => {
      document.documentElement.setAttribute("data-theme", nextNight ? "night" : "day");
      sound.setNightMode(nextNight);
      try {
        localStorage.setItem(THEME_STORAGE_KEY, nextNight ? "night" : "day");
      } catch {
        // ignore
      }
      flushSync(() => {
        setIsNight(nextNight);
      });
    };

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX || rect.left + rect.width / 2;
    const y = e.clientY || rect.top + rect.height / 2;
    const radius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    );

    const docWithVT = document as Document & {
      startViewTransition?: (cb: () => void) => {
        ready: Promise<void>;
        finished: Promise<void>;
      };
    };

    if (!reduced && typeof docWithVT.startViewTransition === "function") {
      document.documentElement.classList.add("theme-switching");
      const transition = docWithVT.startViewTransition(() => {
        applyTheme();
      });
      transition.ready
        .then(() => {
          document.documentElement.animate(
            {
              clipPath: [
                `circle(0px at ${x}px ${y}px)`,
                `circle(${radius}px at ${x}px ${y}px)`
              ]
            },
            {
              duration: 500,
              easing: "cubic-bezier(0.22, 1, 0.36, 1)",
              fill: "forwards",
              pseudoElement: "::view-transition-new(root)"
            }
          );
        })
        .catch(() => {});
      transition.finished
        .finally(() => {
          document.documentElement.classList.remove("theme-switching");
        })
        .catch(() => {});
      return;
    }

    // Fallback for browsers without View Transitions API
    applyTheme();
    if (reduced) return;

    const key = Date.now();
    setThemeRipple({ key, x, y, radius, toNight: nextNight });
    window.setTimeout(() => {
      setThemeRipple((cur) => (cur && cur.key === key ? null : cur));
    }, 440);
  };

  // Dynamic per-page SEO title, description & canonical URL for Google discovery
  useEffect(() => {
    const baseTitle = "salt & pixels";
    const baseDesc =
      "A quiet, sunlit corner of the internet — pull up a chair, wander around, and stay a while.";
    let nextTitle = baseTitle;
    let nextDesc = baseDesc;
    let canonicalPath = "/";

    if (route === "admin") {
      nextTitle = "salt & pixels";
      canonicalPath = "/_studio-9x4k2m";
    } else if (route === "story") {
      nextTitle = "salt & pixels";
      nextDesc = "A quiet, distraction-free space to paste and read stories.";
      canonicalPath = "/story";
    } else if (activeEssay) {
      nextTitle = `${activeEssay.title} · salt & pixels`;
      nextDesc = activeEssay.excerpt || baseDesc;
      canonicalPath = `/p/${encodeURIComponent(activeEssay.id)}`;
    } else if (route !== "home") {
      const roomLabels: Record<string, { title: string; desc: string }> = {
        ink: {
          title: "salt & ink. · salt & pixels",
          desc: "Short poems, stanzas, and quiet verse from salt & pixels."
        },
        stories: {
          title: "salt & stories. · salt & pixels",
          desc: "Short stories, quiet fiction, and little worlds from salt & pixels."
        },
        silence: {
          title: "salt & silence. · salt & pixels",
          desc: "Quiet essays, late-night thoughts, and personal reflections from salt & pixels."
        },
        curiosity: {
          title: "salt & curiosity. · salt & pixels",
          desc: "Deep dives, research notes, and curious rabbit holes from salt & pixels."
        },
        frames: {
          title: "salt & frames. · salt & pixels",
          desc: "Photographs, light, and small moments captured by salt & pixels."
        },
        static: {
          title: "salt & static. · salt & pixels",
          desc: "Notes on software, design, technology, and small web experiments from salt & pixels."
        }
      };
      const meta = roomLabels[route];
      if (meta) {
        nextTitle = meta.title;
        nextDesc = meta.desc;
        canonicalPath = `/${route}`;
      }
    }

    document.title = nextTitle;
    const descEl = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (descEl) descEl.content = nextDesc;

    let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement("link");
      canonical.rel = "canonical";
      document.head.appendChild(canonical);
    }
    canonical.href = `${window.location.origin}${canonicalPath}`;
  }, [route, activeEssay]);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced || route !== "home") return;

    const ctx = gsap.context(() => {
      document.querySelectorAll<HTMLElement>(".reveal-fade").forEach((el) => {
        gsap.fromTo(
          el,
          { y: 16, opacity: 0 },
          {
            y: 0,
            opacity: 1,
            duration: 0.65,
            ease: "power3.out",
            clearProps: "opacity,transform",
            scrollTrigger: { trigger: el, start: "top 92%", once: true }
          }
        );
      });

      document.querySelectorAll<HTMLElement>(".scroll-scale-card").forEach((card) => {
        gsap.fromTo(
          card,
          { y: 20, opacity: 0 },
          {
            y: 0,
            opacity: 1,
            duration: 0.65,
            ease: "power3.out",
            clearProps: "opacity,transform",
            scrollTrigger: { trigger: card, start: "top 92%", once: true }
          }
        );
      });

      gsap.fromTo(
        ".essay-row",
        { y: 16, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.55,
          stagger: 0.04,
          ease: "power3.out",
          clearProps: "opacity,transform",
          scrollTrigger: { trigger: ".essay-list", start: "top 92%", once: true }
        }
      );
    });

    return () => {
      ctx.revert();
    };
  }, [route]);

  // Gently recede desk behind open stacked paper sheet
  useEffect(() => {
    document.documentElement.toggleAttribute("data-sheet-open", Boolean(activeEssay));
    return () => {
      document.documentElement.removeAttribute("data-sheet-open");
    };
  }, [activeEssay]);

  const scrollToSection = (sectionId: string) => {
    const el = document.getElementById(sectionId);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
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

  const activeIdx = activeEssay ? essays.findIndex((e) => e.id === activeEssay.id) : -1;
  const prevEssay =
    activeIdx >= 0 && essays.length > 1
      ? essays[(activeIdx - 1 + essays.length) % essays.length]
      : null;
  const nextEssay =
    activeIdx >= 0 && essays.length > 1
      ? essays[(activeIdx + 1) % essays.length]
      : null;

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
        <Suspense fallback={null}>
          <AdminCmsPage
            isNight={isNight}
            onToggleNight={handleToggleDayNight}
            onBackHome={() => navigateTo("home")}
            onPostsChanged={fetchLivePosts}
          />
        </Suspense>
      </>
    );
  }

  if (FEATURE_STORY_READER && route === "story") {
    return (
      <Suspense fallback={null}>
        <StoryReaderPage onBackHome={() => navigateTo("home")} />
      </Suspense>
    );
  }

  if (route !== "home" && route !== "story") {
    return (
      <>
        <CursorBee />
        <SeasonalAtmosphere season={season} weather={weather} />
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
        <Suspense fallback={null}>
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
        </Suspense>
        {activeEssay && (
          <Suspense fallback={null}>
            <ReaderSheet
              essay={activeEssay}
              prevEssay={prevEssay}
              nextEssay={nextEssay}
              direction={sheetDir}
              onClose={() => setActiveEssay(null)}
              onPrev={() => handleStepEssay(-1)}
              onNext={() => handleStepEssay(1)}
            />
          </Suspense>
        )}
      </>
    );
  }

  return (
    <>
      <a href="#main-content" className="skip-to-content">
        Skip to content
      </a>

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
          <EclipseThemeToggle isNight={isNight} onToggle={handleToggleDayNight} />

          <button
            type="button"
            className="masthead-control"
            onClick={() => setSoundOn(sound.toggle())}
            aria-pressed={soundOn}
            aria-label={soundOn ? "Mute subtle site sounds" : "Enable subtle site sounds"}
            title={soundOn ? "Mute sounds" : "Enable subtle sounds"}
          >
            {soundOn ? <Volume2Icon size={16} /> : <VolumeXIcon size={16} />}
            <span>{soundOn ? "Sound on" : "Sound"}</span>
          </button>

          {FEATURE_STORY_READER && (
            <a
              href="/story"
              className="masthead-link"
              onClick={(e) => {
                e.preventDefault();
                sound.playTabTick();
                navigateTo("story");
              }}
            >
              Read
            </a>
          )}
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

      <main id="main-content" tabIndex={-1}>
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
          extraFramesCount={pinterestPins.length}
          activeCategory={activeCategory}
          season={season}
          daylight={daylight}
          isNight={isNight}
          onSelectCategory={(cat) => navigateTo(cat)}
        />

        {/* 04. Leave a song for someone (lazy-loaded) */}
        <Suspense fallback={null}>
          <CommunityJukebox />
        </Suspense>

        {/* 05. Letterbox — Private notes for the creator (lazy-loaded) */}
        <Suspense fallback={null}>
          <CreatorNoteSection />
        </Suspense>

        {/* 06. Recents — articles + responsive salt & frames photo grid */}
        <EssayArchive
          essays={essays}
          loading={postsLoading}
          pinterestPins={pinterestPins}
          activeCategory={activeCategory}
          season={season}
          weather={weather}
          daylight={daylight}
          isNight={isNight}
          greeting={greeting}
          onCategoryChange={setActiveCategory}
          onOpenEssay={setActiveEssay}
          onOpenRoom={(cat) => navigateTo(cat)}
          onOpenFrames={() => navigateTo("salt & frames.")}
        />

        {/* 07. Footer — Lazy-loaded below the fold */}
        <Suspense fallback={null}>
          <SiteFooter
            season={season}
            greeting={greeting}
            visitorCount={visitorCount}
            rssCopied={rssCopied}
            onScrollTo={scrollToSection}
            onSelectCategory={(cat) => navigateTo(cat)}
            onOpenAbout={() => setAboutOpen(true)}
            onOpenStory={FEATURE_STORY_READER ? () => navigateTo("story") : undefined}
            onCopyRss={handleRssClick}
            onRandomArticle={handleRandomArticle}
          />
        </Suspense>
      </main>

      {activeEssay && (
        <Suspense fallback={null}>
          <ReaderSheet
            essay={activeEssay}
            prevEssay={prevEssay}
            nextEssay={nextEssay}
            direction={sheetDir}
            onClose={() => setActiveEssay(null)}
            onPrev={() => handleStepEssay(-1)}
            onNext={() => handleStepEssay(1)}
          />
        </Suspense>
      )}

      {/* About Folio Drawer */}
      <AnimatePresence>
        {aboutOpen && (
          <motion.div
            className="folio-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                sound.playSheetClose();
                setAboutOpen(false);
              }
            }}
          >
            <motion.article
              className="folio-drawer folio-drawer-about"
              data-hl="butter"
              role="dialog"
              aria-modal="true"
              aria-labelledby="about-modal-title"
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", stiffness: 290, damping: 34, mass: 0.85 }}
            >
              <header className="folio-rail">
                <div className="folio-rail-left">
                  <span className="folio-room-pill">
                    <SunIcon size={14} />
                    <span>about</span>
                  </span>
                </div>
                <div className="folio-rail-right">
                  <motion.button
                    type="button"
                    className="folio-close-btn"
                    aria-label="Close about sheet"
                    whileHover={{ scale: 1.06 }}
                    whileTap={{ scale: 0.94 }}
                    onClick={() => {
                      sound.playSheetClose();
                      setAboutOpen(false);
                    }}
                  >
                    <CloseIcon size={16} />
                  </motion.button>
                </div>
              </header>

              <div className="folio-scroll" data-lenis-prevent>
                <div className="folio-top-wash" aria-hidden="true" />
                <div className="folio-body-wrap">
                  <div className="folio-hero">
                    <p className="folio-date-line">salt &amp; pixels</p>
                    <h2 className="folio-title" id="about-modal-title">
                      About
                    </h2>
                  </div>

                  <div className="folio-hairline" aria-hidden="true">
                    <span>·</span>
                    <span>·</span>
                    <span>·</span>
                  </div>

                  <div className="reader-content folio-prose">
                    <p>
                      This is a small hobby I started with another friend, so weird thoughts, opinions are not just mine.
                    </p>
                    <p>
                      Hope you enjoy the little peek into our lives. Have a blessed day &lt;3
                    </p>

                    <div style={{ marginTop: 28, paddingTop: 18, borderTop: "1px dashed var(--rule-strong)" }}>
                      <p style={{ margin: "0 0 10px", fontSize: "0.86rem", color: "var(--muted)" }}>
                        Want to say hello directly?
                      </p>
                      {contactEmail ? (
                        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
                          <a
                            href={`mailto:${contactEmail}`}
                            style={{
                              fontFamily: "var(--font-pixel)",
                              fontSize: "0.92rem",
                              color: "var(--ink)",
                              textDecoration: "underline",
                              textUnderlineOffset: "3px"
                            }}
                          >
                            {contactEmail}
                          </a>
                          <button
                            type="button"
                            className="share-inline-btn"
                            onClick={() => {
                              navigator.clipboard?.writeText(contactEmail).catch(() => {});
                              sound.playCopyChime();
                              setContactCopied(true);
                              window.setTimeout(() => setContactCopied(false), 2000);
                            }}
                          >
                            {contactCopied ? "Copied" : "Copy"}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="share-inline-btn"
                          disabled={contactLoading}
                          onClick={async () => {
                            sound.playTabTick();
                            setContactLoading(true);
                            setContactError(null);
                            try {
                              const res = await fetch("/api/contact", { cache: "no-store" });
                              const data = (await res.json().catch(() => ({}))) as {
                                email?: string;
                                error?: string;
                              };
                              if (!res.ok || !data.email) {
                                setContactError(data.error || "Try again in a moment.");
                              } else {
                                setContactEmail(data.email);
                                sound.playCopyChime();
                              }
                            } catch {
                              setContactError("Couldn't reach the server.");
                            } finally {
                              setContactLoading(false);
                            }
                          }}
                        >
                          {contactLoading ? "Loading..." : "Reveal email"}
                        </button>
                      )}
                      {contactError && (
                        <p style={{ margin: "8px 0 0", fontSize: "0.82rem", color: "var(--accent-coral)" }}>
                          {contactError}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </motion.article>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
