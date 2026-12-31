import type { ArticleLayout, Category, Essay } from "../../data/essays";

export const SESSION_KEY = "salt-pixels-desk-session";

export const ROOM_DOT: Record<Category, string> = {
  "salt & ink.": "butter",
  "salt & stories.": "rose",
  "salt & silence.": "sky",
  "salt & curiosity.": "coral",
  "salt & frames.": "sage",
  "salt & static.": "lavender"
};

export const ROOM_GUIDE: Record<
  Category,
  {
    layoutName: string;
    hint: string;
    titlePlaceholder: string;
    excerptPlaceholder: string;
    bodyPlaceholder: string;
  }
> = {
  "salt & ink.": {
    layoutName: "Poetry gallery wall",
    hint: "Stanzas appear right on the wall, newest at the top. Blank line = new stanza.",
    titlePlaceholder: "Poem title...",
    excerptPlaceholder: "A small note under the title (optional)",
    bodyPlaceholder: "Drop lines here.\n\nLeave an empty line between stanzas."
  },
  "salt & stories.": {
    layoutName: "Short story folio",
    hint: "Reads like a quiet book chapter with numbered entries and an opening line preview.",
    titlePlaceholder: "Story title...",
    excerptPlaceholder: "One opening line or teaser (optional)",
    bodyPlaceholder: "Once upon a quiet evening...\n\nLeave an empty line between paragraphs, or use --- for scene breaks."
  },
  "salt & silence.": {
    layoutName: "Horizon band",
    hint: "Your first quote (> line) sits beside the piece on the shelf.",
    titlePlaceholder: "Title...",
    excerptPlaceholder: "One quiet line for the shelf (optional)",
    bodyPlaceholder:
      "Just start writing.\n\n> Start a line with > to highlight it as the pull quote."
  },
  "salt & curiosity.": {
    layoutName: "Margin atlas",
    hint: "Opens as a two-column encyclopedia spread with margin notes.",
    titlePlaceholder: "Entry title...",
    excerptPlaceholder: "Short dek under the heading (optional)",
    bodyPlaceholder:
      "Write what you found.\n\n## Add a section heading, or start a line with ! for a margin note."
  },
  "salt & frames.": {
    layoutName: "Frames",
    hint: "Handled through Pinterest — pin photos to your synced board.",
    titlePlaceholder: "",
    excerptPlaceholder: "",
    bodyPlaceholder: ""
  },
  "salt & static.": {
    layoutName: "Lab console",
    hint: "Tunes in as a channel on the dark workbench monitor. Code blocks look great here.",
    titlePlaceholder: "Experiment or build title...",
    excerptPlaceholder: "One-line summary for the monitor (optional)",
    bodyPlaceholder: "Write your workbench notes here.\n\nUse </> Code above for code blocks."
  }
};

export interface AdminCmsPageProps {
  isNight: boolean;
  onToggleNight: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onBackHome: () => void;
  onPostsChanged: () => void;
}

export interface DeskUser {
  email: string;
  name: string;
}

export interface CreatorMessage {
  id: string;
  sender: string;
  text: string;
  read: boolean;
  createdAt: number;
}

export interface JukeboxItem {
  id: string;
  provider: "spotify" | "youtube";
  url: string;
  title: string;
  artist: string;
  note: string;
  createdAt: number;
}

export interface DraftChapter {
  id: string;
  title: string;
  bodyText: string;
  published: boolean;
}

export interface DraftForm {
  id: string | null;
  category: Category;
  title: string;
  excerpt: string;
  bodyText: string;
  published: boolean;
  nsfw: boolean;
  coverImage: string;
  layout: ArticleLayout;
  chapters: DraftChapter[];
  activeChapterIdx: number;
}

export function emptyDraft(category: Category = "salt & silence."): DraftForm {
  return {
    id: null,
    category,
    title: "",
    excerpt: "",
    bodyText: "",
    published: true,
    nsfw: false,
    coverImage: "",
    layout: "classic",
    chapters: [],
    activeChapterIdx: 0
  };
}

export function essayToDraft(post: Essay): DraftForm {
  const chapters: DraftChapter[] = Array.isArray(post.chapters)
    ? post.chapters.map((ch, idx) => ({
        id: ch.id || `ch-${idx + 1}`,
        title: ch.title || `Chapter ${idx + 1}`,
        bodyText: Array.isArray(ch.body) ? ch.body.join("\n\n") : "",
        published: ch.published !== false
      }))
    : [];
  return {
    id: post.id,
    category: post.category,
    title: post.title,
    excerpt: post.excerpt,
    bodyText: post.body.join("\n\n"),
    published: post.published !== false,
    nsfw: Boolean(post.nsfw),
    coverImage: post.coverImage || "",
    layout: post.layout || "classic",
    chapters,
    activeChapterIdx: 0
  };
}

export function detectBlockKind(block: string): string {
  const t = block.trim();
  if (/^!\[[^\]]*\]\([^)]+\)$/.test(t)) return "Image";
  if (t.startsWith("## ")) return "Heading";
  if (t.startsWith("> ")) return "Pull quote";
  if (t.startsWith("! ")) return "Note";
  if (t.startsWith("```")) return "Code";
  if (/^[-*_]{3,}$/.test(t)) return "Divider";
  if (t.startsWith("- ")) return "List";
  return "Paragraph";
}

export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export function timeGreeting(name: string): string {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return `morning, ${name}`;
  if (h >= 12 && h < 17) return `hey ${name}`;
  if (h >= 17 && h < 21) return `evening, ${name}`;
  return `late night, ${name}`;
}

export function formatTodayLabel(): string {
  return new Date().toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric"
  });
}

