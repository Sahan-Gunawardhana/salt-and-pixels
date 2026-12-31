import type { Essay } from "../../data/essays";
import { CategoryIcon } from "../SilkyIcons";
import { EssayShareButton } from "../EssayShareButton";
import { ItalicGlide } from "../ItalicGlide";
import { sound } from "../../utils/sound";
import { plainSnippet, RoomEmptyState } from "./roomShared";

export function SilenceHorizonRoom({
  essays,
  onOpenEssay
}: {
  essays: Essay[];
  onOpenEssay: (essay: Essay) => void;
}) {
  return (
    <div className="silence-gallery">
      <div className="silence-horizon-orb" aria-hidden="true" />

      <header className="silence-monument">
        <p className="room-eyebrow">
          <CategoryIcon category="salt & silence." size={15} />
          <span>salt &amp; silence.</span>
        </p>
        <h1 className="silence-monument-title">
          Slow mornings &amp; quiet rooms.
        </h1>
      </header>

      {essays.length === 0 ? (
        <RoomEmptyState category="salt & silence." />
      ) : (
      <div className="silence-chapters">
        {essays.map((essay, idx) => {
          const quote = essay.body.find((b) => b.startsWith("> "))?.slice(2) ?? essay.excerpt;
          return (
            <article
              key={essay.id}
              className="silence-band"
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
              <div className="silence-band-left">
                <span className="silence-band-num">0{idx + 1} · {essay.date}</span>
                <h2 className="silence-band-title">
                  <a
                    href={`/p/${encodeURIComponent(essay.id)}`}
                    className="seo-card-link"
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
                        e.stopPropagation();
                        return;
                      }
                      e.preventDefault();
                    }}
                  >
                    <ItalicGlide text={essay.title} />
                  </a>
                </h2>
                <p className="silence-band-body">{plainSnippet(essay.body, essay.excerpt)}</p>
                <div className="card-action-row">
                  <span className="room-read-more-btn">Read quietly →</span>
                  <EssayShareButton essay={essay} align="left" direction="up" />
                </div>
              </div>

              <blockquote className="silence-band-pull">
                <span className="rich-quote-mark" aria-hidden="true">
                  “
                </span>
                <span>{quote}</span>
              </blockquote>
            </article>
          );
        })}
      </div>
      )}
    </div>
  );
}

