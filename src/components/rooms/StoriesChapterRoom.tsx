import { motion } from "motion/react";
import type { Essay } from "../../data/essays";
import { ArrowIcon, CategoryIcon } from "../SilkyIcons";
import { EssayShareButton } from "../EssayShareButton";
import { ItalicGlide } from "../ItalicGlide";
import { sound } from "../../utils/sound";
import { plainSnippet, RoomEmptyState, toRoman } from "./roomShared";

export function StoriesChapterRoom({
  essays,
  onOpenEssay
}: {
  essays: Essay[];
  onOpenEssay: (essay: Essay) => void;
}) {
  return (
    <div className="stories-room">
      <header className="room-hero">
        <p className="room-eyebrow">
          <CategoryIcon category="salt & stories." size={15} />
          <span>SHORT FICTION · SALT &amp; STORIES.</span>
        </p>
        <h1 className="room-title">Stories &amp; little worlds</h1>
        <p className="room-tagline">
          Short stories, half-true fictions, and chapters best read slowly.
        </p>
      </header>

      {essays.length === 0 ? (
        <RoomEmptyState category="salt & stories." />
      ) : (
        <div className="stories-chapter-list">
          {essays.map((story, idx) => {
            const opening = story.excerpt || plainSnippet(story.body);
            return (
              <motion.article
                key={story.id}
                className="stories-chapter-row icon-trigger"
                data-hl="rose"
                role="button"
                tabIndex={0}
                initial={{ opacity: 0, y: 16 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.15 }}
                transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                onClick={() => {
                  sound.playPageFlip();
                  onOpenEssay(story);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    sound.playPageFlip();
                    onOpenEssay(story);
                  }
                }}
              >
                <span className="stories-chapter-num" aria-hidden="true">
                  {toRoman(idx + 1)}
                </span>
                <div className="stories-chapter-body">
                  <p className="stories-chapter-meta">
                    <span>{story.date}</span>
                    <span>·</span>
                    <span>{story.readTime} read</span>
                    {story.chapters && story.chapters.length > 0 && (
                      <>
                        <span>·</span>
                        <span>
                          {story.chapters.length}{" "}
                          {story.chapters.length === 1 ? "chapter" : "chapters"}
                        </span>
                      </>
                    )}
                  </p>
                  <h2 className="stories-chapter-title">
                    <a
                      href={`/p/${encodeURIComponent(story.id)}`}
                      className="seo-card-link"
                      onClick={(e) => {
                        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
                          e.stopPropagation();
                          return;
                        }
                        e.preventDefault();
                      }}
                    >
                      <ItalicGlide text={story.title} className="hl-swipe" />
                    </a>
                  </h2>
                  {opening && <p className="stories-chapter-opening">{opening}</p>}
                  <div style={{ marginTop: 10 }}>
                    <EssayShareButton essay={story} align="left" direction="up" />
                  </div>
                </div>
                <span className="stories-chapter-arrow" aria-hidden="true">
                  <ArrowIcon size={16} />
                </span>
              </motion.article>
            );
          })}
        </div>
      )}
    </div>
  );
}

