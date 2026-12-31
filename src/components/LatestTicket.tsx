import { useEffect, useRef } from "react";
import { ArrowRightIcon, type ArrowRightIconHandle } from "@animateicons/react/lucide/arrow-right-icon";
import { FeatherIcon, type FeatherIconHandle } from "@animateicons/react/lucide/feather-icon";
import { type Essay } from "../data/essays";
import { DepixelHeading } from "./DepixelHeading";
import { EssayShareButton } from "./EssayShareButton";
import { ItalicGlide } from "./ItalicGlide";
import { sound } from "../utils/sound";

interface LatestTicketProps {
  essay?: Essay | null;
  onOpen: (essay: Essay) => void;
}

export function LatestTicket({ essay, onOpen }: LatestTicketProps) {
  const catIconRef = useRef<FeatherIconHandle>(null);
  const arrowRef = useRef<ArrowRightIconHandle>(null);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;

    const interval = window.setInterval(() => {
      if (document.hidden) return;
      catIconRef.current?.startAnimation();
      arrowRef.current?.startAnimation();
      window.setTimeout(() => {
        catIconRef.current?.stopAnimation();
        arrowRef.current?.stopAnimation();
      }, 1100);
    }, 5200);

    return () => window.clearInterval(interval);
  }, []);

  if (!essay) {
    return (
      <div className="sunlit-latest sunlit-latest-empty reveal-fade">
        <div
          className="latest-empty-icon"
          onMouseEnter={() => catIconRef.current?.startAnimation()}
          aria-hidden="true"
        >
          <FeatherIcon ref={catIconRef} size={28} />
        </div>
        <p className="latest-empty-title">Nothing up yet.</p>
        <p className="latest-empty-sub">We&apos;ll put our first note here soon — grab a tea in the meantime.</p>
      </div>
    );
  }

  return (
    <article className="sunlit-latest reveal-fade" data-hl="butter">
      <div className="sunlit-latest-meta">
        <span className="sunlit-meta-cat">
          <FeatherIcon ref={catIconRef} size={15} />
          <span>{essay.category}</span>
        </span>
        <span className="sunlit-meta-sep" aria-hidden="true">·</span>
        <span>{essay.date}</span>
        <span className="sunlit-meta-sep" aria-hidden="true">·</span>
        <span>{essay.readTime} read</span>
        <span className="margin-scribble" aria-hidden="true">← start here</span>
      </div>

      <DepixelHeading
        as="h3"
        text={essay.title}
        className="sunlit-latest-title"
        maxBlock={12}
      />

      <div className="sunlit-latest-columns">
        <p className="sunlit-latest-dek">{essay.excerpt}</p>

        <div className="sunlit-latest-body">
          <p className="sunlit-latest-lead">{essay.body[0]}</p>

          <div className="card-action-row">
            <a
              href={`/p/${encodeURIComponent(essay.id)}`}
              className="text-cta icon-trigger"
              onMouseEnter={() => arrowRef.current?.startAnimation()}
              onMouseLeave={() => arrowRef.current?.stopAnimation()}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                sound.playPageFlip();
                onOpen(essay);
              }}
            >
              <ItalicGlide text="Read article" className="hl-swipe" />
              <ArrowRightIcon ref={arrowRef} size={15} />
            </a>
            <EssayShareButton essay={essay} align="left" direction="up" />
          </div>
        </div>
      </div>
    </article>
  );
}
