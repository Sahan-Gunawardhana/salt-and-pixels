import { useEffect, useMemo, useRef, useState } from "react";

const STORAGE_KEY_TEXT = "salt-pixel-story-text";

interface StoryReaderPageProps {
  onBackHome: () => void;
}

type StoryBlock =
  | { type: "paragraph"; text: string }
  | { type: "spacer"; lines: number };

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

export function StoryReaderPage({ onBackHome }: StoryReaderPageProps) {
  const [text, setText] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEY_TEXT) ?? "";
    } catch {
      return "";
    }
  });
  const [isReading, setIsReading] = useState(false);
  const [fontSize, setFontSize] = useState(18);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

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
      localStorage.setItem(STORAGE_KEY_TEXT, text);
    } catch {
      // ignore storage errors
    }
  }, [text]);

  useEffect(() => {
    if (!isReading) {
      textareaRef.current?.focus({ preventScroll: true });
    }
  }, [isReading]);

  const parsed = useMemo(() => buildBlocks(text), [text]);

  return (
    <div className={`plain-story-page ${isReading ? "is-reading" : ""}`}>
      <header className="plain-story-bar">
        <button type="button" className="plain-story-action" onClick={onBackHome}>
          ← salt &amp; pixels
        </button>

        <div className="plain-story-controls">
          {isReading && (
            <>
              <button
                type="button"
                className="plain-story-action"
                onClick={() => setFontSize((s) => Math.max(14, s - 2))}
                aria-label="Decrease text size"
              >
                A-
              </button>
              <button
                type="button"
                className="plain-story-action"
                onClick={() => setFontSize((s) => Math.min(26, s + 2))}
                aria-label="Increase text size"
              >
                A+
              </button>
            </>
          )}

          {text.trim().length > 0 && !isReading && (
            <button
              type="button"
              className="plain-story-action"
              onClick={() => setText("")}
            >
              Clear
            </button>
          )}

          {text.trim().length > 0 && (
            <button
              type="button"
              className="plain-story-action plain-story-primary"
              onClick={() => {
                setIsReading((prev) => !prev);
                window.scrollTo({ top: 0 });
              }}
            >
              {isReading ? "Edit" : "Read"}
            </button>
          )}
        </div>
      </header>

      <main className="plain-story-canvas">
        {isReading ? (
          <article className="plain-story-article" style={{ fontSize: `${fontSize}px` }}>
            {parsed.title && <h1 className="plain-story-title">{parsed.title}</h1>}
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
                  {block.text}
                </p>
              )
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
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && text.trim()) {
                  e.preventDefault();
                  setIsReading(true);
                  window.scrollTo({ top: 0 });
                }
              }}
              placeholder="Paste your text here..."
              aria-label="Paste text to read as a story"
            />
          </div>
        )}
      </main>
    </div>
  );
}
