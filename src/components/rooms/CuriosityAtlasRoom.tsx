import type { Essay } from "../../data/essays";
import { EssayShareButton } from "../EssayShareButton";
import { ItalicGlide } from "../ItalicGlide";
import { sound } from "../../utils/sound";
import { RoomEmptyState } from "./roomShared";

export function CuriosityAtlasRoom({
  essays,
  onOpenEssay
}: {
  essays: Essay[];
  onOpenEssay: (essay: Essay) => void;
}) {
  return (
    <div className="atlas-stage">
      <header className="atlas-header">
        <span className="atlas-stamp">ARCHIVE · VOL. 03</span>
        <h1 className="atlas-title">salt &amp; curiosity.</h1>
        <p className="atlas-sub">
          Marginalia, half-remembered trivia, and late-night rabbit holes.
        </p>
      </header>

      {essays.length === 0 ? (
        <RoomEmptyState category="salt & curiosity." />
      ) : (
      <div className="atlas-entries">
        {essays.map((essay, idx) => (
          <article
            key={essay.id}
            className="atlas-spread"
            tabIndex={0}
            role="button"
            onClick={() => {
              sound.playPageFlip();
              onOpenEssay(essay);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                sound.playPageFlip();
                onOpenEssay(essay);
              }
            }}
          >
            <aside className="atlas-gutter">
              <span className="atlas-index-fig">FIG. 0{idx + 1}</span>
              <span className="atlas-gutter-note">
                Filed {essay.date} · {essay.readTime}
              </span>
              <span className="atlas-gutter-scribble">← worth a detour</span>
            </aside>

            <div className="atlas-column">
              <h2 className="atlas-entry-title">
                <ItalicGlide text={essay.title} />
              </h2>
              <p className="atlas-entry-dek">{essay.excerpt}</p>
              <div className="atlas-two-col-copy">
                {essay.body
                  .filter((b) => !b.startsWith("```") && !/^[-*_]{3,}$/.test(b.trim()))
                  .slice(0, 2)
                  .map((p, i) => (
                    <p key={i}>{p.replace(/^(?:>|!|#{1,3}|[-*])\s+/gm, "")}</p>
                  ))}
              </div>
              <div className="card-action-row">
                <span className="room-read-more-btn">Open full entry →</span>
                <EssayShareButton essay={essay} align="left" direction="up" />
              </div>
            </div>
          </article>
        ))}
      </div>
      )}
    </div>
  );
}
