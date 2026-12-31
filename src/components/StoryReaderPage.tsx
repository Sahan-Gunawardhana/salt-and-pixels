import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import "../styles/story-pad.css";
import { sound } from "../utils/sound";

const LEGACY_STORAGE_KEY = "salt-pixel-story-text";
const PAGES_STORAGE_KEY = "salt-pixel-story-pages";

interface StoryPage {
  id: string;
  text: string;
  updatedAt: number;
}

interface StoryReaderPageProps {
  onBackHome: () => void;
}

type StoryBlock =
  | { type: "paragraph"; text: string }
  | { type: "spacer"; lines: number };

interface MatchSpan {
  start: number;
  end: number;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildSearchRegex(query: string, caseSensitive: boolean, wholeWord: boolean): RegExp | null {
  if (!query) return null;
  const escaped = escapeRegExp(query);
  const pattern = wholeWord ? `\\b${escaped}\\b` : escaped;
  return new RegExp(pattern, caseSensitive ? "g" : "gi");
}

function findMatchesInText(text: string, regex: RegExp | null): MatchSpan[] {
  if (!regex || !text) return [];
  const cloned = new RegExp(regex.source, regex.flags);
  const out: MatchSpan[] = [];
  let m: RegExpExecArray | null;
  while ((m = cloned.exec(text)) !== null) {
    if (m[0].length === 0) {
      cloned.lastIndex += 1;
      continue;
    }
    out.push({ start: m.index, end: m.index + m[0].length });
  }
  return out;
}

function buildBlocks(raw: string): { title: string; blocks: StoryBlock[] } {
  const normalized = raw.replace(/\r\n?/g, "\n");
  if (!normalized.trim()) return { title: "", blocks: [] };

  let title = "";
  let body = normalized;

  const titleMatch = normalized.match(/^([^\n]{1,85})\n\n([\s\S]*)$/);
  if (titleMatch && !/[.!?]$/.test(titleMatch[1].trim())) {
    title = titleMatch[1].trim();
    body = titleMatch[2];
  }

  const parts = body.split(/(\n{2,})/);
  const blocks: StoryBlock[] = [];

  for (const part of parts) {
    if (!part) continue;
    if (/^\n{2,}$/.test(part)) {
      const extraBreaks = part.length - 2;
      if (extraBreaks > 0) {
        blocks.push({ type: "spacer", lines: extraBreaks });
      }
    } else if (part.trim().length > 0) {
      blocks.push({ type: "paragraph", text: part });
    }
  }

  return { title, blocks };
}

function makePage(text = ""): StoryPage {
  return {
    id: `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    text,
    updatedAt: Date.now()
  };
}

function loadInitialPages(): StoryPage[] {
  try {
    const raw = localStorage.getItem(PAGES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((p) => ({
          id: String(p.id || makePage().id),
          text: String(p.text || ""),
          updatedAt: Number(p.updatedAt) || Date.now()
        }));
      }
    }
    const legacy = localStorage.getItem(LEGACY_STORAGE_KEY) ?? "";
    return [makePage(legacy)];
  } catch {
    return [makePage("")];
  }
}

function getPageLabel(page: StoryPage, index: number): string {
  const firstLine = page.text.trim().split("\n")[0]?.trim() || "";
  if (firstLine && firstLine.length <= 28 && !/[.!?]$/.test(firstLine)) {
    return firstLine;
  }
  return `Page ${index + 1}`;
}

export function StoryReaderPage({ onBackHome }: StoryReaderPageProps) {
  const [pages, setPages] = useState<StoryPage[]>(loadInitialPages);
  const [activeIdx, setActiveIdx] = useState(0);
  const [pageDir, setPageDir] = useState<-1 | 1>(1);
  const [isReading, setIsReading] = useState(false);
  const [focusMode, setFocusMode] = useState(false);

  // Find & Replace state
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [replaceQuery, setReplaceQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [allPagesScope, setAllPagesScope] = useState(false);
  const [matchCursor, setMatchCursor] = useState(0);
  const [undoSnapshot, setUndoSnapshot] = useState<StoryPage[] | null>(null);
  const [replaceNotice, setReplaceNotice] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const findInputRef = useRef<HTMLInputElement>(null);

  const safeIdx = Math.min(activeIdx, Math.max(0, pages.length - 1));
  const currentPage = pages[safeIdx] ?? pages[0];
  const text = currentPage?.text ?? "";

  const searchRegex = useMemo(
    () => buildSearchRegex(findQuery, caseSensitive, wholeWord),
    [findQuery, caseSensitive, wholeWord]
  );

  const currentMatches = useMemo(
    () => (findOpen ? findMatchesInText(text, searchRegex) : []),
    [findOpen, text, searchRegex]
  );

  const totalAllPagesMatches = useMemo(() => {
    if (!findOpen || !searchRegex) return 0;
    return pages.reduce((acc, p) => acc + findMatchesInText(p.text, searchRegex).length, 0);
  }, [findOpen, pages, searchRegex]);

  const activeMatchIdx =
    currentMatches.length > 0 ? ((matchCursor % currentMatches.length) + currentMatches.length) % currentMatches.length : 0;

  // Hide browser scrollbars & site grain while on the zen /story page
  useEffect(() => {
    document.documentElement.classList.add("story-zen-mode");
    document.body.classList.add("story-zen-mode");
    return () => {
      document.documentElement.classList.remove("story-zen-mode");
      document.body.classList.remove("story-zen-mode");
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(PAGES_STORAGE_KEY, JSON.stringify(pages));
    } catch {
      // ignore storage errors
    }
  }, [pages]);

  useEffect(() => {
    if (!isReading && !findOpen) {
      textareaRef.current?.focus({ preventScroll: true });
    }
  }, [isReading, safeIdx, findOpen]);

  // Cmd/Ctrl+F opens Find & Replace, Esc closes it
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setFindOpen(true);
        window.setTimeout(() => findInputRef.current?.focus(), 20);
        return;
      }
      if (e.key === "Escape" && findOpen) {
        e.preventDefault();
        setFindOpen(false);
        return;
      }
      if (e.key === "Escape" && focusMode) {
        e.preventDefault();
        sound.playTabTick();
        setFocusMode(false);
        return;
      }
      if (isReading && !findOpen && pages.length > 1) {
        if (e.key === "ArrowRight" && safeIdx < pages.length - 1) {
          sound.playPageFlip();
          setPageDir(1);
          setActiveIdx((i) => Math.min(pages.length - 1, i + 1));
          window.scrollTo({ top: 0 });
        } else if (e.key === "ArrowLeft" && safeIdx > 0) {
          sound.playPageFlip();
          setPageDir(-1);
          setActiveIdx((i) => Math.max(0, i - 1));
          window.scrollTo({ top: 0 });
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [findOpen, focusMode, isReading, safeIdx, pages.length]);

  // Scroll highlighted match into view in Read mode
  useEffect(() => {
    if (!findOpen || !isReading || currentMatches.length === 0) return;
    const activeMark = document.querySelector<HTMLElement>(".story-find-mark.is-current");
    activeMark?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [findOpen, isReading, activeMatchIdx, findQuery, safeIdx, currentMatches.length]);

  const showNotice = (msg: string) => {
    setReplaceNotice(msg);
    window.setTimeout(() => setReplaceNotice((cur) => (cur === msg ? null : cur)), 2800);
  };

  const updateCurrentText = (nextText: string) => {
    setPages((prev) =>
      prev.map((p, idx) => (idx === safeIdx ? { ...p, text: nextText, updatedAt: Date.now() } : p))
    );
  };

  const stepMatch = (dir: -1 | 1) => {
    if (currentMatches.length === 0) return;
    sound.playTabTick();
    const nextIdx = (activeMatchIdx + dir + currentMatches.length) % currentMatches.length;
    setMatchCursor(nextIdx);
    if (!isReading && textareaRef.current) {
      const span = currentMatches[nextIdx];
      textareaRef.current.focus();
      textareaRef.current.setSelectionRange(span.start, span.end);
    }
  };

  const handleReplaceOne = () => {
    if (!findQuery || currentMatches.length === 0) return;
    const span = currentMatches[activeMatchIdx];
    if (!span) return;
    sound.playTabTick();
    setUndoSnapshot(pages);
    const nextText = text.slice(0, span.start) + replaceQuery + text.slice(span.end);
    updateCurrentText(nextText);
    showNotice("Replaced 1 match");
  };

  const handleReplaceAll = () => {
    if (!searchRegex) return;
    const count = allPagesScope ? totalAllPagesMatches : currentMatches.length;
    if (count === 0) return;

    sound.playCopyChime();
    setUndoSnapshot(pages);
    const now = Date.now();
    const freshRe = new RegExp(searchRegex.source, searchRegex.flags);

    if (allPagesScope) {
      setPages((prev) =>
        prev.map((p) => ({
          ...p,
          text: p.text.replace(freshRe, () => replaceQuery),
          updatedAt: now
        }))
      );
      showNotice(`Replaced ${count} ${count === 1 ? "match" : "matches"} across all pages`);
    } else {
      updateCurrentText(text.replace(freshRe, () => replaceQuery));
      showNotice(`Replaced ${count} ${count === 1 ? "match" : "matches"}`);
    }
    setMatchCursor(0);
  };

  const handleUndoReplace = () => {
    if (!undoSnapshot) return;
    sound.playTabTick();
    setPages(undoSnapshot);
    setUndoSnapshot(null);
    showNotice("Undone");
  };

  const handleAddPage = () => {
    sound.playTabTick();
    const fresh = makePage("");
    setPages((prev) => [...prev, fresh]);
    setPageDir(1);
    setActiveIdx(pages.length);
    setIsReading(false);
    window.scrollTo({ top: 0 });
  };

  const handleDeletePage = () => {
    if (pages.length <= 1) return;
    sound.playTabTick();
    setPages((prev) => prev.filter((_, idx) => idx !== safeIdx));
    setActiveIdx((prev) => Math.max(0, prev - 1));
  };

  const handleSelectPage = (idx: number) => {
    if (idx === safeIdx) return;
    sound.playPageFlip();
    setPageDir(idx > safeIdx ? 1 : -1);
    setActiveIdx(idx);
    setMatchCursor(0);
    window.scrollTo({ top: 0 });
  };

  const parsed = useMemo(() => buildBlocks(text), [text]);

  // Render highlighted matches inline in Read mode
  let runningMatchIndex = 0;
  const renderHighlighted = (str: string) => {
    if (!findOpen || !searchRegex || !str) return str;
    const re = new RegExp(searchRegex.source, searchRegex.flags);
    const nodes: React.ReactNode[] = [];
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(str)) !== null) {
      if (m[0].length === 0) {
        re.lastIndex += 1;
        continue;
      }
      if (m.index > last) nodes.push(str.slice(last, m.index));
      const idx = runningMatchIndex++;
      const isCurrent = idx === activeMatchIdx;
      nodes.push(
        <mark
          key={`${m.index}-${idx}`}
          className={`story-find-mark ${isCurrent ? "is-current" : ""}`}
        >
          {m[0]}
        </mark>
      );
      last = m.index + m[0].length;
    }
    if (last < str.length) nodes.push(str.slice(last));
    return nodes.length > 0 ? nodes : str;
  };

  return (
    <div className={`plain-story-page ${isReading ? "is-reading" : ""} ${focusMode ? "is-focus-mode" : ""}`}>
      <header className="plain-story-bar">
        <button type="button" className="plain-story-action" onClick={onBackHome}>
          ← salt &amp; pixels
        </button>

        <div className="plain-story-controls">
          <button
            type="button"
            className={`plain-story-action ${findOpen ? "is-active-tool" : ""}`}
            onClick={() => {
              sound.playTabTick();
              setFindOpen((v) => {
                const next = !v;
                if (next) window.setTimeout(() => findInputRef.current?.focus(), 30);
                return next;
              });
            }}
            title="Find & Replace (Cmd/Ctrl + F)"
          >
            Find &amp; Replace
          </button>

          {isReading && (
            <button
              type="button"
              className={`plain-story-action ${focusMode ? "is-active-tool" : ""}`}
              aria-pressed={focusMode}
              onClick={() => {
                sound.playTabTick();
                setFocusMode((v) => !v);
              }}
            >
              {focusMode ? "Exit focus" : "Focus"}
            </button>
          )}

          {!isReading && pages.length > 1 && (
            <button
              type="button"
              className="plain-story-action"
              onClick={handleDeletePage}
            >
              Remove page
            </button>
          )}

          {text.trim().length > 0 && !isReading && (
            <button
              type="button"
              className="plain-story-action"
              onClick={() => updateCurrentText("")}
            >
              Clear
            </button>
          )}

          {text.trim().length > 0 && (
            <button
              type="button"
              className="plain-story-action plain-story-primary"
              onClick={() => {
                sound.playTabTick();
                setIsReading((prev) => {
                  if (prev) setFocusMode(false);
                  return !prev;
                });
                window.scrollTo({ top: 0 });
              }}
            >
              {isReading ? "Edit" : "Read"}
            </button>
          )}
        </div>
      </header>

      {/* Collapsible Find & Replace Bar */}
      <AnimatePresence>
        {findOpen && (
          <motion.div
            className="story-find-wrap"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="story-find-bar">
              <div className="story-find-row">
                <input
                  ref={findInputRef}
                  type="text"
                  className="story-find-input"
                  placeholder="Find..."
                  value={findQuery}
                  onChange={(e) => {
                    setFindQuery(e.target.value);
                    setMatchCursor(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      stepMatch(e.shiftKey ? -1 : 1);
                    }
                  }}
                />
                <input
                  type="text"
                  className="story-find-input"
                  placeholder="Replace with..."
                  value={replaceQuery}
                  onChange={(e) => setReplaceQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleReplaceOne();
                    }
                  }}
                />
                <span className="story-find-count">
                  {!findQuery
                    ? "0"
                    : currentMatches.length > 0
                      ? `${activeMatchIdx + 1} / ${currentMatches.length}`
                      : "0 matches"}
                  {allPagesScope && pages.length > 1 && findQuery
                    ? ` (${totalAllPagesMatches} total)`
                    : ""}
                </span>
              </div>

              <div className="story-find-actions">
                <div className="story-find-toggles">
                  <button
                    type="button"
                    className={`story-find-chip ${caseSensitive ? "is-on" : ""}`}
                    onClick={() => setCaseSensitive((v) => !v)}
                    title="Match case"
                  >
                    Aa
                  </button>
                  <button
                    type="button"
                    className={`story-find-chip ${wholeWord ? "is-on" : ""}`}
                    onClick={() => setWholeWord((v) => !v)}
                    title="Match whole word"
                  >
                    Whole word
                  </button>
                  {pages.length > 1 && (
                    <button
                      type="button"
                      className={`story-find-chip ${allPagesScope ? "is-on" : ""}`}
                      onClick={() => setAllPagesScope((v) => !v)}
                      title="Replace across all pages"
                    >
                      All pages
                    </button>
                  )}
                </div>

                <div className="story-find-btns">
                  <button
                    type="button"
                    className="story-find-btn"
                    disabled={currentMatches.length === 0}
                    onClick={() => stepMatch(-1)}
                    aria-label="Previous match"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="story-find-btn"
                    disabled={currentMatches.length === 0}
                    onClick={() => stepMatch(1)}
                    aria-label="Next match"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className="story-find-btn"
                    disabled={currentMatches.length === 0}
                    onClick={handleReplaceOne}
                  >
                    Replace
                  </button>
                  <button
                    type="button"
                    className="story-find-btn is-primary"
                    disabled={allPagesScope ? totalAllPagesMatches === 0 : currentMatches.length === 0}
                    onClick={handleReplaceAll}
                  >
                    Replace all
                  </button>
                  {undoSnapshot && (
                    <button
                      type="button"
                      className="story-find-btn"
                      onClick={handleUndoReplace}
                    >
                      Undo
                    </button>
                  )}
                  <button
                    type="button"
                    className="story-find-btn"
                    onClick={() => setFindOpen(false)}
                    aria-label="Close find and replace"
                  >
                    ×
                  </button>
                </div>
              </div>

              {replaceNotice && <p className="story-find-notice">{replaceNotice}</p>}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Quiet Page Strip — switch pages or add a new page */}
      <nav className="story-pages-strip" aria-label="Story pages">
        <div className="story-pages-list">
          {pages.map((page, idx) => (
            <button
              key={page.id}
              type="button"
              className={`story-page-pill ${idx === safeIdx ? "is-active" : ""}`}
              onClick={() => handleSelectPage(idx)}
            >
              <span className="story-page-num">{String(idx + 1).padStart(2, "0")}</span>
              <span>{getPageLabel(page, idx)}</span>
            </button>
          ))}
          <button
            type="button"
            className="story-page-pill story-page-add"
            onClick={handleAddPage}
          >
            + Add page
          </button>
        </div>
      </nav>

      <main className="plain-story-canvas">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={`${currentPage.id}-${isReading ? "read" : "edit"}`}
            initial={{ opacity: 0, x: pageDir * 14 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: pageDir * -14 }}
            transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
          >
            {isReading ? (
              <article className="plain-story-article">
                {parsed.title && (
                  <h1 className="plain-story-title">{renderHighlighted(parsed.title)}</h1>
                )}
                {parsed.blocks.map((block, idx) =>
                  block.type === "spacer" ? (
                    <div
                      key={idx}
                      className="plain-story-spacer"
                      style={{ height: `${block.lines * 1.15}em` }}
                      aria-hidden="true"
                    />
                  ) : (
                    <p key={idx} className="plain-story-paragraph">
                      {renderHighlighted(block.text)}
                    </p>
                  )
                )}

                {pages.length > 1 && (
                  <div className="story-page-pager">
                    <button
                      type="button"
                      className="plain-story-action"
                      disabled={safeIdx === 0}
                      onClick={() => handleSelectPage(safeIdx - 1)}
                    >
                      ← Previous page
                    </button>
                    <span className="story-page-counter">
                      Page {safeIdx + 1} of {pages.length}
                    </span>
                    <button
                      type="button"
                      className="plain-story-action"
                      disabled={safeIdx === pages.length - 1}
                      onClick={() => handleSelectPage(safeIdx + 1)}
                    >
                      Next page →
                    </button>
                  </div>
                )}
              </article>
            ) : (
              <div className="plain-story-grow">
                <div className="plain-story-mirror" aria-hidden="true">
                  {text + "\n"}
                </div>
                <textarea
                  ref={textareaRef}
                  className="plain-story-input"
                  value={text}
                  onChange={(e) => updateCurrentText(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && text.trim()) {
                      e.preventDefault();
                      setIsReading(true);
                      window.scrollTo({ top: 0 });
                    }
                  }}
                  placeholder={`Write or paste Page ${safeIdx + 1} here...`}
                  aria-label={`Story page ${safeIdx + 1}`}
                />
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </main>
    </div>
  );
}
