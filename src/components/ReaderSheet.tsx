import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import "../styles/reader.css";
import type { Category, Essay } from "../data/essays";
import { SharePopover } from "./SharePopover";
import { RichBody } from "./RichBody";
import { ArrowIcon, CategoryIcon, CloseIcon, FocusModeIcon } from "./SilkyIcons";
import { WarmLavaCover } from "./WarmLavaCover";
import { sound } from "../utils/sound";

const CATEGORY_ACCENT: Record<Category, string> = {
  "salt & ink.": "butter",
  "salt & stories.": "rose",
  "salt & silence.": "sky",
  "salt & curiosity.": "coral",
  "salt & frames.": "sage",
  "salt & static.": "lavender"
};

type ReactionKey = "heart" | "coffee" | "spark" | "smile";

const REACTIONS: { key: ReactionKey; label: string }[] = [
  { key: "heart", label: "felt this" },
  { key: "coffee", label: "good read" },
  { key: "spark", label: "made me think" },
  { key: "smile", label: "smiled" }
];

function ReactionIcon({ kind, active }: { kind: ReactionKey; active: boolean }) {
  const fillTransition = { duration: 0.65, ease: [0.22, 1, 0.36, 1] as const };

  if (kind === "heart") {
    const d =
      "M19.5 12.572l-7.5 7.428l-7.5 -7.428a5 5 0 1 1 7.5 -6.566a5 5 0 1 1 7.5 6.572";
    return (
      <svg width={15} height={15} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <motion.path
          d={d}
          fill="currentColor"
          initial={false}
          animate={{ opacity: active ? 1 : 0, scale: active ? 1 : 0.35 }}
          style={{ transformOrigin: "12px 13px" }}
          transition={fillTransition}
        />
        <path
          d={d}
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (kind === "coffee") {
    return (
      <svg width={15} height={15} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <motion.path
          d="M5 10h11v4a5 5 0 0 1-5 5H10a5 5 0 0 1-5-5v-4z"
          fill="currentColor"
          initial={false}
          animate={{ opacity: active ? 0.9 : 0, scaleY: active ? 1 : 0 }}
          style={{ transformOrigin: "10.5px 19px" }}
          transition={fillTransition}
        />
        <path
          d="M5 8h11v6a5 5 0 0 1-5 5H10a5 5 0 0 1-5-5V8z"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M16 10h2a2.5 2.5 0 0 1 0 5h-2"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <motion.path
          d="M8.5 5c0-1 .8-1.5.8-2.5M12.5 5c0-1 .8-1.5.8-2.5"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          initial={false}
          animate={{ opacity: active ? 0.95 : 0.45, y: active ? -0.8 : 0 }}
          transition={fillTransition}
        />
      </svg>
    );
  }

  if (kind === "spark") {
    const d = "M12 2.5l2.3 6.2L20.5 11l-6.2 2.3L12 19.5l-2.3-6.2L3.5 11l6.2-2.3L12 2.5z";
    return (
      <svg width={15} height={15} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <motion.path
          d={d}
          fill="currentColor"
          initial={false}
          animate={{ opacity: active ? 1 : 0, scale: active ? 1 : 0.3 }}
          style={{ transformOrigin: "12px 11px" }}
          transition={fillTransition}
        />
        <path
          d={d}
          stroke="currentColor"
          strokeWidth={1.7}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  return (
    <svg width={15} height={15} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <motion.circle
        cx="12"
        cy="12"
        r="9"
        fill="currentColor"
        initial={false}
        animate={{ opacity: active ? 0.22 : 0, scale: active ? 1 : 0.4 }}
        style={{ transformOrigin: "12px 12px" }}
        transition={fillTransition}
      />
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth={1.75} />
      <circle cx="9" cy="10" r="1" fill="currentColor" />
      <circle cx="15" cy="10" r="1" fill="currentColor" />
      <path
        d="M8.8 14.5a4 4 0 0 0 6.4 0"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
      />
    </svg>
  );
}

const USER_REACTIONS_KEY = "salt-pixels-user-reactions";
const STORY_CHAPTER_KEY_PREFIX = "salt-pixels-story-ch:";

function readSavedChapter(storyId: string, maxLen: number): number {
  try {
    const raw = Number(localStorage.getItem(`${STORY_CHAPTER_KEY_PREFIX}${storyId}`));
    if (Number.isInteger(raw) && raw >= 0 && raw < maxLen) return raw;
  } catch {
    // ignore
  }
  return 0;
}

function readUserReactions(): Record<string, Partial<Record<ReactionKey, boolean>>> {
  try {
    return JSON.parse(localStorage.getItem(USER_REACTIONS_KEY) || "{}");
  } catch {
    return {};
  }
}

interface ReaderSheetProps {
  essay: Essay | null;
  prevEssay?: Essay | null;
  nextEssay?: Essay | null;
  direction: -1 | 1;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
}

export function ReaderSheet({
  essay,
  prevEssay = null,
  nextEssay = null,
  direction,
  onClose,
  onPrev,
  onNext
}: ReaderSheetProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLElement>(null);
  const progressRef = useRef<HTMLSpanElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [focusMode, setFocusMode] = useState(false);
  const [revealedNsfwIds, setRevealedNsfwIds] = useState<Record<string, true>>({});
  const [activeChapterIdx, setActiveChapterIdx] = useState(0);
  const [counts, setCounts] = useState<Partial<Record<ReactionKey, number>>>({});
  const [userPicked, setUserPicked] = useState(readUserReactions);
  const [burstKey, setBurstKey] = useState<{ key: ReactionKey; id: number } | null>(null);

  const chapters = essay?.chapters && essay.chapters.length > 0 ? essay.chapters : null;
  const safeChapterIdx = chapters ? Math.min(activeChapterIdx, chapters.length - 1) : 0;
  const activeChapter = chapters ? chapters[safeChapterIdx] : null;

  const handleSelectChapter = (idx: number) => {
    if (!essay || !chapters || idx < 0 || idx >= chapters.length || idx === safeChapterIdx) return;
    sound.playPageFlip();
    setActiveChapterIdx(idx);
    try {
      localStorage.setItem(`${STORY_CHAPTER_KEY_PREFIX}${essay.id}`, String(idx));
    } catch {
      // ignore
    }
    scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  };

  useEffect(() => {
    if (!essay) {
      setFocusMode(false);
      previousFocusRef.current?.focus();
      previousFocusRef.current = null;
      return;
    }
    if (!previousFocusRef.current && document.activeElement instanceof HTMLElement) {
      previousFocusRef.current = document.activeElement;
    }
    document.body.style.overflow = "hidden";
    closeBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Tab" && sheetRef.current) {
        const focusables = sheetRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusables.length > 0) {
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
            return;
          }
          if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
            return;
          }
        }
      }
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);

      if (e.key === "Escape") {
        if (focusMode) {
          sound.playTabTick();
          setFocusMode(false);
        } else {
          sound.playSheetClose();
          onClose();
        }
      } else if (!inInput && !e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        sound.playTabTick();
        setFocusMode((v) => !v);
      } else if (e.key === "ArrowLeft" && prevEssay) {
        sound.playPageFlip();
        onPrev();
      } else if (e.key === "ArrowRight" && nextEssay) {
        sound.playPageFlip();
        onNext();
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [essay, focusMode, prevEssay, nextEssay, onClose, onPrev, onNext]);

  useEffect(() => {
    if (!essay) return;
    if (essay.chapters && essay.chapters.length > 0) {
      setActiveChapterIdx(readSavedChapter(essay.id, essay.chapters.length));
    } else {
      setActiveChapterIdx(0);
    }
    fetch(`/api/reactions?id=${encodeURIComponent(essay.id)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { counts?: Partial<Record<ReactionKey, number>> } | null) => {
        if (data?.counts) setCounts(data.counts);
        else setCounts({});
      })
      .catch(() => setCounts({}));

    if (!scrollRef.current || !progressRef.current) return;
    scrollRef.current.scrollTop = 0;
    const max = scrollRef.current.scrollHeight - scrollRef.current.clientHeight;
    progressRef.current.style.transform = `scaleX(${max > 0 ? 0 : 1})`;
  }, [essay]);

  const accent = essay ? CATEGORY_ACCENT[essay.category] || "butter" : "butter";

  const shareOptions = essay
    ? {
        theme: "editorial" as const,
        eyebrow: essay.category,
        title: essay.title,
        subtitle: essay.excerpt,
        body: essay.body,
        meta: `${essay.date} · ${essay.readTime} read`,
        accent,
        coverImage: essay.coverImage || "",
        cleanPath: `/p/${essay.id}`
      }
    : null;

  const handleToggleReaction = (key: ReactionKey) => {
    if (!essay) return;
    const already = Boolean(userPicked[essay.id]?.[key]);
    const delta = already ? -1 : 1;

    sound.playCopyChime();
    if (!already) {
      const id = Date.now();
      setBurstKey({ key, id });
      window.setTimeout(() => {
        setBurstKey((cur) => (cur?.id === id ? null : cur));
      }, 650);
    }

    setCounts((prev) => ({
      ...prev,
      [key]: Math.max(0, (prev[key] ?? 0) + delta)
    }));

    setUserPicked((prev) => {
      const nextForEssay = { ...(prev[essay.id] || {}), [key]: !already };
      const next = { ...prev, [essay.id]: nextForEssay };
      try {
        localStorage.setItem(USER_REACTIONS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });

    fetch("/api/reactions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: essay.id, key, delta })
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { counts?: Partial<Record<ReactionKey, number>> } | null) => {
        if (data?.counts) setCounts(data.counts);
      })
      .catch(() => {});
  };

  const handleScroll = () => {
    if (!scrollRef.current || !progressRef.current) return;
    const max = scrollRef.current.scrollHeight - scrollRef.current.clientHeight;
    const ratio = max > 0 ? Math.min(1, scrollRef.current.scrollTop / max) : 1;
    progressRef.current.style.transform = `scaleX(${ratio})`;
  };

  return (
    <AnimatePresence>
      {essay && shareOptions && (
        <motion.div
          key="stack-backdrop"
          className={`stack-backdrop ${focusMode ? "is-focus-mode" : ""}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              sound.playSheetClose();
              onClose();
            }
          }}
        >
          <motion.div
            className={`stack-stage ${focusMode ? "is-focus-mode" : ""}`}
            data-hl={accent}
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", stiffness: 270, damping: 32, mass: 0.9 }}
          >
            {/* Physical Edge Tabs Resting on the Top Rim of the Stack */}
            <div className="stack-rim-tabs">
              <div className="stack-rim-left">
                {prevEssay && (
                  <button
                    type="button"
                    className="stack-edge-tab icon-trigger"
                    onClick={() => {
                      sound.playPageFlip();
                      onPrev();
                    }}
                    title={`Previous: ${prevEssay.title}`}
                  >
                    <ArrowIcon size={13} direction="left" />
                    <span className="stack-edge-tab-label">{prevEssay.title}</span>
                  </button>
                )}
              </div>

              <button
                type="button"
                className="stack-handle-pill"
                onClick={() => {
                  sound.playSheetClose();
                  onClose();
                }}
                aria-label="Put sheet back down"
                title="Click or press Esc to close"
              >
                <span className="stack-handle-bar" aria-hidden="true" />
              </button>

              <div className="stack-rim-right">
                {nextEssay && (
                  <button
                    type="button"
                    className="stack-edge-tab icon-trigger"
                    onClick={() => {
                      sound.playPageFlip();
                      onNext();
                    }}
                    title={`Next: ${nextEssay.title}`}
                  >
                    <span className="stack-edge-tab-label">{nextEssay.title}</span>
                    <ArrowIcon size={13} direction="right" />
                  </button>
                )}
              </div>
            </div>

            {/* Subtle Peeking Stacked Paper Layers Behind the Active Sheet */}
            <div className="stack-layer stack-layer-back-2" aria-hidden="true" />
            <div className="stack-layer stack-layer-back-1" aria-hidden="true" />

            {/* Active Front Paper Sheet */}
            <motion.article
              ref={sheetRef}
              className="stack-sheet"
              role="dialog"
              aria-modal="true"
              aria-labelledby="stack-sheet-title"
            >
              {/* Hairline reading progress along top edge of paper */}
              <div className="stack-progress" aria-hidden="true">
                <span ref={progressRef} />
              </div>

              {/* Paper Header Rail */}
              <header className="stack-header">
                <div className="stack-header-left">
                  <span className="reading-room-tag">
                    <CategoryIcon category={essay.category} size={14} />
                    <span>{essay.category}</span>
                  </span>
                  <span className="folio-issue-stamp">
                    {essay.issue} · {essay.date}
                  </span>
                </div>

                <div className="stack-header-right">
                  <button
                    type="button"
                    className={`folio-focus-btn ${focusMode ? "is-active" : ""}`}
                    aria-pressed={focusMode}
                    aria-label={focusMode ? "Exit focus mode" : "Enter focus mode"}
                    title={focusMode ? "Exit focus mode (F)" : "Focus mode (F)"}
                    onClick={() => {
                      sound.playTabTick();
                      setFocusMode((v) => !v);
                    }}
                  >
                    <FocusModeIcon size={14} active={focusMode} />
                    <span>{focusMode ? "Exit focus" : "Focus"}</span>
                  </button>

                  <SharePopover
                    variant="editorial"
                    align="right"
                    direction="down"
                    filename={`salt-and-pixels-${essay.id}`}
                    options={shareOptions}
                  />

                  <motion.button
                    ref={closeBtnRef}
                    type="button"
                    className="folio-close-btn"
                    aria-label="Close sheet"
                    whileHover={{ scale: 1.06 }}
                    whileTap={{ scale: 0.94 }}
                    onClick={() => {
                      sound.playSheetClose();
                      onClose();
                    }}
                  >
                    <CloseIcon size={16} />
                  </motion.button>
                </div>
              </header>

              {/* Scrollable Tactile Paper Sheet with Page-Flip Transitions */}
              <div ref={scrollRef} className="stack-scroll" data-lenis-prevent onScroll={handleScroll}>
                <div className="stack-top-wash" aria-hidden="true" />

                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={essay.id}
                    className={`stack-article is-layout-${essay.layout || "classic"}`}
                    initial={{ opacity: 0, y: 24, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{
                      opacity: 0,
                      x: direction * -56,
                      rotate: direction * -1.2
                    }}
                    transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <div className="stack-hero">
                      <div className="stack-hero-copy">
                        <p className="reading-kicker">
                          <span>{essay.readTime} read</span>
                          <span>·</span>
                          <span>{essay.date}</span>
                          {chapters && (
                            <>
                              <span>·</span>
                              <span>
                                {chapters.length} {chapters.length === 1 ? "chapter" : "chapters"}
                              </span>
                            </>
                          )}
                          {essay.nsfw && (
                            <>
                              <span>·</span>
                              <span className="nsfw-tag">18+ · Mature themes</span>
                            </>
                          )}
                        </p>
                        <h1 className="stack-title" id="stack-sheet-title">
                          {essay.title}
                        </h1>
                        {essay.excerpt && <p className="reading-dek">{essay.excerpt}</p>}
                      </div>
                    </div>

                    {chapters && chapters.length > 1 && (
                      <nav className="story-chapter-rail" aria-label="Story chapters">
                        {chapters.map((ch, idx) => {
                          const active = idx === safeChapterIdx;
                          return (
                            <button
                              key={ch.id}
                              type="button"
                              className={`story-chapter-pill ${active ? "is-active" : ""}`}
                              aria-current={active ? "page" : undefined}
                              onClick={() => handleSelectChapter(idx)}
                            >
                              <span className="story-chapter-pill-num">
                                {String(idx + 1).padStart(2, "0")}
                              </span>
                              <span className="story-chapter-pill-title">{ch.title}</span>
                            </button>
                          );
                        })}
                      </nav>
                    )}

                    <div className="reading-ornament" aria-hidden="true">
                      <span>·</span>
                      <span>·</span>
                      <span>·</span>
                    </div>

                    {essay.nsfw && !revealedNsfwIds[essay.id] ? (
                      <div className="nsfw-gate-card">
                        <span className="nsfw-tag">18+ · Content note</span>
                        <p className="nsfw-gate-copy">
                          This piece includes mature themes or adult language.
                        </p>
                        <button
                          type="button"
                          className="nsfw-gate-btn"
                          onClick={() => {
                            sound.playTabTick();
                            setRevealedNsfwIds((prev) => ({ ...prev, [essay.id]: true }));
                          }}
                        >
                          Continue reading
                        </button>
                      </div>
                    ) : (
                      <>
                        {activeChapter && (
                          <div className="story-chapter-heading">
                            <span className="story-chapter-kicker">
                              Chapter {String(safeChapterIdx + 1).padStart(2, "0")} of{" "}
                              {String(chapters!.length).padStart(2, "0")}
                            </span>
                            <h2 className="story-chapter-name">{activeChapter.title}</h2>
                          </div>
                        )}
                        <RichBody
                          blocks={activeChapter ? activeChapter.body : essay.body}
                          className="reader-content reading-prose"
                          preserveLineBreaks={essay.category === "salt & ink."}
                        />
                        {chapters && chapters.length > 1 && (
                          <nav className="story-chapter-nav" aria-label="Chapter navigation">
                            <button
                              type="button"
                              className="story-chapter-nav-btn icon-trigger"
                              disabled={safeChapterIdx === 0}
                              onClick={() => handleSelectChapter(safeChapterIdx - 1)}
                            >
                              <ArrowIcon size={13} direction="left" />
                              <span>
                                {safeChapterIdx > 0
                                  ? chapters[safeChapterIdx - 1].title
                                  : "First chapter"}
                              </span>
                            </button>
                            <span className="story-chapter-nav-pos">
                              {String(safeChapterIdx + 1).padStart(2, "0")} /{" "}
                              {String(chapters.length).padStart(2, "0")}
                            </span>
                            <button
                              type="button"
                              className="story-chapter-nav-btn is-next icon-trigger"
                              disabled={safeChapterIdx >= chapters.length - 1}
                              onClick={() => handleSelectChapter(safeChapterIdx + 1)}
                            >
                              <span>
                                {safeChapterIdx < chapters.length - 1
                                  ? chapters[safeChapterIdx + 1].title
                                  : "The end"}
                              </span>
                              <ArrowIcon size={13} direction="right" />
                            </button>
                          </nav>
                        )}
                        {(!chapters || safeChapterIdx === chapters.length - 1) && (
                          essay.coverImage ? (
                            <figure className="stack-cover-figure stack-cover-figure--bottom">
                              <img
                                src={essay.coverImage}
                                alt={essay.title}
                                className="stack-cover-img"
                                loading="lazy"
                                referrerPolicy="no-referrer"
                              />
                            </figure>
                          ) : (
                            <figure className="stack-cover-figure stack-cover-figure--bottom">
                              <WarmLavaCover
                                seedText={essay.title || essay.id}
                                category={essay.category}
                                className="stack-cover-lava"
                              />
                            </figure>
                          )
                        )}
                      </>
                    )}

                    {/* Reactions & Share Colophon */}
                    <div className="reading-colophon">
                      <div className="reader-reactions-row" role="group" aria-label="Reactions">
                        {REACTIONS.map((rx) => {
                          const active = Boolean(userPicked[essay.id]?.[rx.key]);
                          const count = counts[rx.key] ?? 0;
                          const isBursting = burstKey?.key === rx.key;
                          return (
                            <motion.button
                              key={rx.key}
                              type="button"
                              className={`reaction-pill is-tone-${rx.key} ${active ? "is-active" : ""}`}
                              aria-pressed={active}
                              whileHover={{ y: -2 }}
                              whileTap={{ scale: 0.95 }}
                              transition={{ type: "spring", stiffness: 200, damping: 20, mass: 1.15 }}
                              onClick={() => handleToggleReaction(rx.key)}
                            >
                              <AnimatePresence>
                                {isBursting && (
                                  <motion.span
                                    key={`halo-${burstKey.id}`}
                                    className="reaction-halo"
                                    aria-hidden="true"
                                    initial={{ opacity: 0.55, scale: 0.65 }}
                                    animate={{ opacity: 0, scale: 1.7 }}
                                    exit={{ opacity: 0 }}
                                    transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
                                  />
                                )}
                              </AnimatePresence>

                              <motion.span
                                className="reaction-glyph"
                                aria-hidden="true"
                                animate={
                                  isBursting
                                    ? { scale: [1, 1.24, 1], rotate: [0, -7, 4, 0] }
                                    : { scale: 1, rotate: 0 }
                                }
                                transition={{ duration: 0.72, ease: [0.22, 1, 0.36, 1] }}
                              >
                                <ReactionIcon kind={rx.key} active={active} />
                              </motion.span>

                              <AnimatePresence>
                                {isBursting && (
                                  <span key={`motes-${burstKey.id}`} className="reaction-motes" aria-hidden="true">
                                    <motion.span
                                      className="reaction-burst"
                                      initial={{ opacity: 0.85, y: 0, scale: 0.75 }}
                                      animate={{ opacity: 0, y: -30, scale: 1.15 }}
                                      exit={{ opacity: 0 }}
                                      transition={{ duration: 1.15, ease: [0.16, 1, 0.3, 1] }}
                                    >
                                      <ReactionIcon kind={rx.key} active={true} />
                                    </motion.span>
                                    <motion.span
                                      className="reaction-mote"
                                      initial={{ opacity: 0.85, x: 0, y: 0, scale: 0.6 }}
                                      animate={{ opacity: 0, x: -14, y: -24, scale: 1 }}
                                      exit={{ opacity: 0 }}
                                      transition={{ duration: 1.05, delay: 0.06, ease: [0.16, 1, 0.3, 1] }}
                                    />
                                    <motion.span
                                      className="reaction-mote"
                                      initial={{ opacity: 0.85, x: 0, y: 0, scale: 0.6 }}
                                      animate={{ opacity: 0, x: 15, y: -22, scale: 0.9 }}
                                      exit={{ opacity: 0 }}
                                      transition={{ duration: 1.12, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
                                    />
                                  </span>
                                )}
                              </AnimatePresence>

                              <span className="reaction-label">{rx.label}</span>

                              <AnimatePresence mode="popLayout" initial={false}>
                                <motion.span
                                  key={count}
                                  className="reaction-count"
                                  initial={{ opacity: 0, y: 8 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  exit={{ opacity: 0, y: -8 }}
                                  transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
                                >
                                  {count}
                                </motion.span>
                              </AnimatePresence>
                            </motion.button>
                          );
                        })}
                      </div>

                      <SharePopover
                        variant="pill"
                        align="left"
                        direction="up"
                        label="Share postcard"
                        filename={`salt-and-pixels-${essay.id}`}
                        options={shareOptions}
                      />
                    </div>

                    {/* Bottom Flip Cards */}
                    {(prevEssay || nextEssay) && (
                      <nav className="reading-pager" aria-label="Previous and next sheet">
                        {prevEssay ? (
                          <button
                            type="button"
                            className="reading-pager-card is-prev icon-trigger"
                            onClick={() => {
                              sound.playPageFlip();
                              onPrev();
                            }}
                          >
                            <span className="reading-pager-dir">
                              <ArrowIcon size={13} direction="left" />
                              <span>Previous sheet</span>
                            </span>
                            <strong className="reading-pager-title">{prevEssay.title}</strong>
                          </button>
                        ) : (
                          <div />
                        )}

                        {nextEssay ? (
                          <button
                            type="button"
                            className="reading-pager-card is-next icon-trigger"
                            onClick={() => {
                              sound.playPageFlip();
                              onNext();
                            }}
                          >
                            <span className="reading-pager-dir">
                              <span>Next sheet</span>
                              <ArrowIcon size={13} direction="right" />
                            </span>
                            <strong className="reading-pager-title">{nextEssay.title}</strong>
                          </button>
                        ) : (
                          <div />
                        )}
                      </nav>
                    )}
                  </motion.div>
                </AnimatePresence>
              </div>
            </motion.article>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
