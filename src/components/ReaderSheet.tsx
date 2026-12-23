import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { Category, Essay } from "../data/essays";
import { SharePopover } from "./SharePopover";
import { ArrowIcon, CategoryIcon, CloseIcon } from "./SilkyIcons";
import { sound } from "../utils/sound";

const CATEGORY_ACCENT: Record<Category, string> = {
  "salt & ink.": "butter",
  "salt & silence.": "sky",
  "salt & curiosity.": "coral",
  "salt & elsewhere.": "sage",
  "salt & static.": "lavender"
};

type ReactionKey = "heart" | "coffee" | "spark" | "smile";

const REACTIONS: { key: ReactionKey; glyph: string; label: string }[] = [
  { key: "heart", glyph: "♡", label: "felt this" },
  { key: "coffee", glyph: "☕", label: "good read" },
  { key: "spark", glyph: "✦", label: "made me think" },
  { key: "smile", glyph: "☺", label: "smiled" }
];

const USER_REACTIONS_KEY = "salt-pixels-user-reactions";

function readUserReactions(): Record<string, Partial<Record<ReactionKey, boolean>>> {
  try {
    return JSON.parse(localStorage.getItem(USER_REACTIONS_KEY) || "{}");
  } catch {
    return {};
  }
}

interface ReaderSheetProps {
  essay: Essay | null;
  direction: -1 | 1;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
}

export function ReaderSheet({ essay, direction, onClose, onPrev, onNext }: ReaderSheetProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLSpanElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const [fontSize, setFontSize] = useState(17);
  const [counts, setCounts] = useState<Partial<Record<ReactionKey, number>>>({});
  const [userPicked, setUserPicked] = useState(readUserReactions);

  useEffect(() => {
    if (!essay) return;
    document.body.style.overflow = "hidden";
    closeBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        sound.playSheetClose();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [essay, onClose]);

  useEffect(() => {
    if (!essay) return;
    // Fetch live server reaction counts for this essay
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

  const shareOptions = essay
    ? {
        theme: "editorial" as const,
        eyebrow: essay.category,
        title: essay.title,
        subtitle: essay.excerpt,
        body: essay.body,
        meta: `${essay.date} · ${essay.readTime} read`,
        accent: CATEGORY_ACCENT[essay.category] || "butter",
        cleanPath: `/#${essay.id}`
      }
    : null;

  const handleToggleReaction = (key: ReactionKey) => {
    if (!essay) return;
    const already = Boolean(userPicked[essay.id]?.[key]);
    const delta = already ? -1 : 1;

    sound.playCopyChime();

    // Optimistic UI update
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
          key="reader-backdrop"
          className="reader-backdrop is-open"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              sound.playSheetClose();
              onClose();
            }
          }}
        >
          <motion.article
            className="reader-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="reader-title"
            initial={{ opacity: 0, y: 28, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 18, scale: 0.97 }}
            transition={{ duration: 0.52, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="reader-header">
              <span className="reader-issue">{essay.issue}</span>
              <div className="reader-header-actions">
                <div className="reader-size-controls" role="group" aria-label="Text size">
                  <button
                    type="button"
                    className="reader-close"
                    onClick={() => {
                      sound.playTabTick();
                      setFontSize((s) => Math.max(14, s - 2));
                    }}
                    aria-label="Decrease reading text size"
                  >
                    A-
                  </button>
                  <button
                    type="button"
                    className="reader-close"
                    onClick={() => {
                      sound.playTabTick();
                      setFontSize((s) => Math.min(23, s + 2));
                    }}
                    aria-label="Increase reading text size"
                  >
                    A+
                  </button>
                </div>

                <SharePopover
                  variant="editorial"
                  align="right"
                  direction="down"
                  filename={`salt-and-pixels-${essay.id}`}
                  options={shareOptions}
                />
                <button
                  ref={closeBtnRef}
                  type="button"
                  className="reader-close icon-trigger"
                  onClick={() => {
                    sound.playSheetClose();
                    onClose();
                  }}
                >
                  <span>Close</span>
                  <CloseIcon size={15} />
                </button>
              </div>
            </div>

            <div className="reader-progress" aria-hidden="true">
              <span ref={progressRef} />
            </div>

            <div ref={scrollRef} className="reader-scroll" data-lenis-prevent onScroll={handleScroll}>
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={essay.id}
                  initial={{ opacity: 0, x: direction * 24 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: direction * -24 }}
                  transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
                >
                  <p className="reader-meta">
                    <CategoryIcon category={essay.category} size={15} />
                    <span>
                      {essay.category} · {essay.date} · {essay.readTime} read
                    </span>
                  </p>
                  <h2 className="reader-title" id="reader-title">
                    {essay.title}
                  </h2>
                  <p className="reader-dek">{essay.excerpt}</p>

                  <div className="reader-content" style={{ fontSize: `${fontSize}px` }}>
                    {essay.body.map((block, i) =>
                      block.startsWith("> ") ? (
                        <blockquote key={i}>{block.slice(2)}</blockquote>
                      ) : (
                        <p key={i}>{block}</p>
                      )
                    )}
                  </div>

                  {/* Live Server-Backed Reaction Bar */}
                  <div className="reader-reactions-block">
                    <div className="reader-reactions-row" role="group" aria-label="Reactions">
                      {REACTIONS.map((rx) => {
                        const active = Boolean(userPicked[essay.id]?.[rx.key]);
                        const count = counts[rx.key] ?? 0;
                        return (
                          <motion.button
                            key={rx.key}
                            type="button"
                            className={`reaction-pill ${active ? "is-active" : ""}`}
                            aria-pressed={active}
                            whileHover={{ y: -2 }}
                            whileTap={{ scale: 0.92 }}
                            onClick={() => handleToggleReaction(rx.key)}
                          >
                            <span className="reaction-glyph" aria-hidden="true">
                              {rx.glyph}
                            </span>
                            <span className="reaction-label">{rx.label}</span>
                            <AnimatePresence mode="popLayout" initial={false}>
                              <motion.span
                                key={count}
                                className="reaction-count"
                                initial={{ opacity: 0, y: -6 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: 6 }}
                                transition={{ duration: 0.18 }}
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
                </motion.div>
              </AnimatePresence>

              <div className="reader-footer">
                <button
                  type="button"
                  className="text-cta icon-trigger"
                  onClick={() => {
                    sound.playPageFlip();
                    onPrev();
                  }}
                >
                  <ArrowIcon size={15} direction="left" />
                  <span>Previous</span>
                </button>
                <button
                  type="button"
                  className="text-cta icon-trigger"
                  onClick={() => {
                    sound.playPageFlip();
                    onNext();
                  }}
                >
                  <span>Next</span>
                  <ArrowIcon size={15} direction="right" />
                </button>
              </div>
            </div>
          </motion.article>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
