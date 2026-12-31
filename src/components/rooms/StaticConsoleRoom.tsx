import { useEffect, useState } from "react";
import { motion } from "motion/react";
import type { Essay } from "../../data/essays";
import { CategoryIcon } from "../SilkyIcons";
import { EssayShareButton } from "../EssayShareButton";
import { sound } from "../../utils/sound";
import { plainSnippet, RoomEmptyState } from "./roomShared";

export function StaticConsoleRoom({
  essays,
  onOpenEssay
}: {
  essays: Essay[];
  onOpenEssay: (essay: Essay) => void;
}) {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const active = essays[selectedIdx] ?? essays[0];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        sound.playTabTick();
        setSelectedIdx((i) => (i + 1) % essays.length);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        sound.playTabTick();
        setSelectedIdx((i) => (i - 1 + essays.length) % essays.length);
      } else if (e.key === "Enter" && active) {
        sound.playPageFlip();
        onOpenEssay(active);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [essays.length, active, onOpenEssay]);

  return (
    <div className="static-console-stage">
      <header className="static-console-head">
        <div>
          <p className="room-eyebrow">
            <CategoryIcon category="salt & static." size={15} />
            <span>FREQ 104.2 · WORKBENCH</span>
          </p>
          <h1 className="static-console-title">salt &amp; static.</h1>
        </div>

        <div className="signal-bars" aria-hidden="true">
          <span /><span /><span /><span /><span />
        </div>
      </header>

      {active ? (
        <div className="static-console-grid">
        <div className="static-channel-list" role="list">
          <span className="static-hint">USE ↑ ↓ OR CLICK A SIGNAL</span>
          {essays.map((essay, idx) => (
            <button
              key={essay.id}
              type="button"
              role="listitem"
              className={`static-channel-btn ${idx === selectedIdx ? "is-tuned" : ""}`}
              onClick={() => {
                sound.playTabTick();
                setSelectedIdx(idx);
              }}
            >
              <span className="channel-freq">CH.0{idx + 1}</span>
              <span className="channel-name">{essay.title}</span>
            </button>
          ))}
        </div>

        {active && (
          <motion.article
            key={active.id}
            className="static-monitor"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="monitor-top">
              <span>TUNED · CH.0{selectedIdx + 1}</span>
              <span>{active.date} · {active.readTime}</span>
            </div>
            <h2 className="monitor-title">{active.title}</h2>
            <p className="monitor-dek">{active.excerpt}</p>
            <p className="monitor-body">{plainSnippet(active.body)}</p>
            <div className="card-action-row">
              <button
                type="button"
                className="room-read-more-btn"
                onClick={() => {
                  sound.playPageFlip();
                  onOpenEssay(active);
                }}
              >
                Open full transmission →
              </button>
              <EssayShareButton essay={active} align="left" direction="up" />
            </div>
          </motion.article>
        )}
      </div>
      ) : (
        <RoomEmptyState category="salt & static." />
      )}
    </div>
  );
}
