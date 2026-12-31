import type { Category } from "../../data/essays";
import { RichBody } from "../RichBody";
import { formatTodayLabel } from "./cmsTypes";

export function RoomLayoutPreview({
  category,
  title,
  excerpt,
  blocks,
  estMins
}: {
  category: Category;
  title: string;
  excerpt: string;
  blocks: string[];
  estMins: number;
}) {
  const safeTitle = title.trim() || "Untitled";
  const today = formatTodayLabel();
  const readTime = `${estMins} min`;
  const firstPlain =
    blocks.find((b) => !b.startsWith("```") && !b.startsWith("---") && !b.startsWith("##")) || "";
  const safeExcerpt = excerpt.trim() || firstPlain.replace(/^[>!]\s*/, "").slice(0, 140);
  const quoteBlock = blocks.find((b) => b.startsWith("> "))?.replace(/^>\s*/, "") || safeExcerpt;

  if (category === "salt & ink.") {
    return (
      <div className="cms-room-preview cms-preview-ink">
        <span className="cms-room-preview-roman" aria-hidden="true">
          I
        </span>
        <p className="cms-room-preview-meta">
          <span>{today}</span>
          <span>·</span>
          <span>{readTime}</span>
        </p>
        <h2 className="cms-room-preview-title">{safeTitle}</h2>
        {safeExcerpt && <p className="cms-room-preview-dek">{safeExcerpt}</p>}
        <div className="cms-preview-stanzas">
          {blocks.length === 0 ? (
            <p className="cms-empty-note">Your stanzas will sit right here on the wall.</p>
          ) : (
            <RichBody blocks={blocks} className="reader-content" preserveLineBreaks />
          )}
        </div>
      </div>
    );
  }

  if (category === "salt & silence.") {
    return (
      <div className="cms-room-preview cms-preview-silence">
        <div className="cms-silence-left">
          <span className="cms-room-preview-meta">01 · {today}</span>
          <h2 className="cms-room-preview-title">{safeTitle}</h2>
          <p className="cms-room-preview-copy">
            {firstPlain.replace(/^[>!]\s*/, "") || "Your opening lines appear here."}
          </p>
          <span className="cms-preview-cta">Read quietly →</span>
        </div>
        <blockquote className="cms-silence-quote">
          <span className="rich-quote-mark" aria-hidden="true">
            “
          </span>
          <span>{quoteBlock || "A pull quote (> line) shows up here."}</span>
        </blockquote>
      </div>
    );
  }

  if (category === "salt & curiosity.") {
    return (
      <div className="cms-room-preview cms-preview-atlas">
        <aside className="cms-atlas-margin">
          <span className="cms-atlas-fig">FIG. 01</span>
          <span>
            Filed {today} · {readTime}
          </span>
          <span className="cms-atlas-scribble">← worth a detour</span>
        </aside>
        <div className="cms-atlas-main">
          <h2 className="cms-room-preview-title">{safeTitle}</h2>
          {safeExcerpt && <p className="cms-room-preview-dek">{safeExcerpt}</p>}
          <div className="cms-atlas-cols">
            {blocks.slice(0, 2).map((b, i) => (
              <p key={i}>{b.replace(/^[>!#-]\s*/, "")}</p>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (category === "salt & frames.") {
    const firstImgBlock = blocks.find((b) => /^!\[[^\]]*\]\(([^)]+)\)$/.test(b.trim()));
    const imgMatch = firstImgBlock?.trim().match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    return (
      <div className="cms-room-preview cms-preview-frames">
        {imgMatch?.[2] ? (
          <img src={imgMatch[2]} alt={imgMatch[1] || safeTitle} className="cms-frames-preview-img" />
        ) : (
          <div className="cms-frames-preview-empty">Upload or paste a photo to preview the frame</div>
        )}
        <div className="cms-frames-preview-meta">
          <h2 className="cms-room-preview-title">{safeTitle}</h2>
          {safeExcerpt && <p className="cms-room-preview-dek">{safeExcerpt}</p>}
          <span className="cms-frames-preview-date">{today}</span>
        </div>
      </div>
    );
  }

  // salt & static.
  return (
    <div className="cms-room-preview cms-preview-static">
      <div className="cms-static-top">
        <span>TUNED · CH.01</span>
        <span>
          {today} · {readTime}
        </span>
      </div>
      <h2 className="cms-room-preview-title">{safeTitle}</h2>
      {safeExcerpt && <p className="cms-room-preview-dek">{safeExcerpt}</p>}
      <p className="cms-room-preview-copy">
        {firstPlain.replace(/^[>!]\s*/, "") || "Workbench transmission preview."}
      </p>
      <span className="cms-preview-cta">Open full transmission →</span>
    </div>
  );
}

