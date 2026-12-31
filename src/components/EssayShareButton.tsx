import type { Category, Essay } from "../data/essays";
import { SharePopover } from "./SharePopover";

const CATEGORY_ACCENT: Record<Category, string> = {
  "salt & ink.": "butter",
  "salt & stories.": "rose",
  "salt & silence.": "sky",
  "salt & curiosity.": "coral",
  "salt & frames.": "sage",
  "salt & static.": "lavender"
};

interface EssayShareButtonProps {
  essay: Essay;
  align?: "left" | "right";
  direction?: "up" | "down";
  label?: string;
}

export function EssayShareButton({
  essay,
  align = "right",
  direction = "down",
  label = "Share"
}: EssayShareButtonProps) {
  const accent = CATEGORY_ACCENT[essay.category] || "butter";

  return (
    <span
      className="inline-share-stop"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <SharePopover
        variant="inline"
        align={align}
        direction={direction}
        label={label}
        filename={`salt-and-pixels-${essay.id}`}
        options={{
          theme: "editorial",
          eyebrow: essay.category,
          title: essay.title,
          subtitle: essay.excerpt,
          body: essay.body,
          meta: `${essay.date} · ${essay.readTime} read`,
          accent,
          coverImage: essay.coverImage || "",
          cleanPath: `/p/${essay.id}`
        }}
      />
    </span>
  );
}
