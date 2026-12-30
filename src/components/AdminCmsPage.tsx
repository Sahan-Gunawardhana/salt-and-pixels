import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  CATEGORY_TILES,
  type ArticleLayout,
  type Category,
  type Essay,
  type StoryChapter
} from "../data/essays";
import { ArrowIcon, CategoryIcon, DayNightIcon, SunIcon } from "./SilkyIcons";
import { RichBody, splitRichBlocks } from "./RichBody";
import { WarmLavaCover } from "./WarmLavaCover";
import { extractSafeLinkPreviews } from "../utils/noteSafety";
import { sound } from "../utils/sound";

const SESSION_KEY = "salt-pixels-desk-session";

const ROOM_DOT: Record<Category, string> = {
  "salt & ink.": "butter",
  "salt & stories.": "rose",
  "salt & silence.": "sky",
  "salt & curiosity.": "coral",
  "salt & frames.": "sage",
  "salt & static.": "lavender"
};

const ROOM_GUIDE: Record<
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

interface AdminCmsPageProps {
  isNight: boolean;
  onToggleNight: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onBackHome: () => void;
  onPostsChanged: () => void;
}

interface DeskUser {
  email: string;
  name: string;
}

interface CreatorMessage {
  id: string;
  sender: string;
  text: string;
  read: boolean;
  createdAt: number;
}

interface JukeboxItem {
  id: string;
  provider: "spotify" | "youtube";
  url: string;
  title: string;
  artist: string;
  note: string;
  createdAt: number;
}

interface DraftChapter {
  id: string;
  title: string;
  bodyText: string;
  published: boolean;
}

interface DraftForm {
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

function emptyDraft(category: Category = "salt & silence."): DraftForm {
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

function essayToDraft(post: Essay): DraftForm {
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

function detectBlockKind(block: string): string {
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

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function timeGreeting(name: string): string {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return `morning, ${name}`;
  if (h >= 12 && h < 17) return `hey ${name}`;
  if (h >= 17 && h < 21) return `evening, ${name}`;
  return `late night, ${name}`;
}

function formatTodayLabel(): string {
  return new Date().toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric"
  });
}

function RoomLayoutPreview({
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

export function AdminCmsPage({
  isNight,
  onToggleNight,
  onBackHome,
  onPostsChanged
}: AdminCmsPageProps) {
  const [token, setToken] = useState<string>(() => {
    try {
      return sessionStorage.getItem(SESSION_KEY) || "";
    } catch {
      return "";
    }
  });
  const [user, setUser] = useState<DeskUser | null>(null);
  const [emailInput, setEmailInput] = useState<string>("");
  const [passInput, setPassInput] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [checkingAuth, setCheckingAuth] = useState(Boolean(token));
  const [shakeKey, setShakeKey] = useState(0);

  const [posts, setPosts] = useState<Essay[]>([]);
  const [messages, setMessages] = useState<CreatorMessage[]>([]);
  const [jukeboxTracks, setJukeboxTracks] = useState<JukeboxItem[]>([]);
  const [deskTab, setDeskTab] = useState<"pages" | "inbox" | "mixtape">("pages");
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [filterCat, setFilterCat] = useState<"All" | Category>("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [draft, setDraft] = useState<DraftForm>(() => emptyDraft());
  const [mode, setMode] = useState<"write" | "arrange" | "preview">("write");
  const [previewScope, setPreviewScope] = useState<"room" | "sheet">("room");
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [inlineUrlOpen, setInlineUrlOpen] = useState(false);
  const [inlineUrlInput, setInlineUrlInput] = useState("");
  const [visitorCount, setVisitorCount] = useState<number | null>(null);
  const [confirmResetVisitors, setConfirmResetVisitors] = useState(false);
  const [resettingVisitors, setResettingVisitors] = useState(false);
  const [pinterestSource, setPinterestSource] = useState("");
  const [savingPinterest, setSavingPinterest] = useState(false);
  const [proofreading, setProofreading] = useState(false);
  const [undoSnapshot, setUndoSnapshot] = useState<{
    title: string;
    excerpt: string;
    bodyText: string;
    chapterIdx?: number;
  } | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ key: number; kind: "ok" | "err"; text: string } | null>(
    null
  );
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);

  const hasChapters = draft.category === "salt & stories." && draft.chapters.length > 0;
  const safeChapterIdx = hasChapters
    ? Math.min(draft.activeChapterIdx, draft.chapters.length - 1)
    : 0;
  const activeChapter = hasChapters ? draft.chapters[safeChapterIdx] : null;
  const activeBodyText = activeChapter ? activeChapter.bodyText : draft.bodyText;

  const setActiveBodyText = (updater: (prev: string) => string) => {
    setDraft((d) => {
      if (d.category === "salt & stories." && d.chapters.length > 0) {
        const idx = Math.min(d.activeChapterIdx, d.chapters.length - 1);
        return {
          ...d,
          chapters: d.chapters.map((ch, i) =>
            i === idx ? { ...ch, bodyText: updater(ch.bodyText) } : ch
          )
        };
      }
      return { ...d, bodyText: updater(d.bodyText) };
    });
  };

  const handleEnableChapters = () => {
    sound.playTabTick();
    setDraft((d) => {
      const hasText = d.bodyText.trim().length > 0;
      return {
        ...d,
        chapters: [
          { id: "ch-1", title: "Chapter 1", bodyText: d.bodyText, published: true },
          { id: "ch-2", title: "Chapter 2", bodyText: "", published: true }
        ],
        activeChapterIdx: hasText ? 1 : 0
      };
    });
  };

  const handleAddChapter = () => {
    sound.playTabTick();
    setDraft((d) => {
      const nextNum = d.chapters.length + 1;
      const newCh: DraftChapter = {
        id: `ch-${Date.now().toString(36)}`,
        title: `Chapter ${nextNum}`,
        bodyText: "",
        published: true
      };
      return {
        ...d,
        chapters: [...d.chapters, newCh],
        activeChapterIdx: d.chapters.length
      };
    });
  };

  const handleUpdateChapter = (patch: Partial<DraftChapter>) => {
    setDraft((d) => {
      const idx = Math.min(d.activeChapterIdx, d.chapters.length - 1);
      return {
        ...d,
        chapters: d.chapters.map((ch, i) => (i === idx ? { ...ch, ...patch } : ch))
      };
    });
  };

  const handleMoveChapter = (delta: -1 | 1) => {
    setDraft((d) => {
      const idx = Math.min(d.activeChapterIdx, d.chapters.length - 1);
      const nextIdx = idx + delta;
      if (nextIdx < 0 || nextIdx >= d.chapters.length) return d;
      sound.playTabTick();
      const next = [...d.chapters];
      [next[idx], next[nextIdx]] = [next[nextIdx], next[idx]];
      return { ...d, chapters: next, activeChapterIdx: nextIdx };
    });
  };

  const handleRemoveChapter = () => {
    sound.playTabTick();
    setDraft((d) => {
      if (d.chapters.length <= 1) {
        return {
          ...d,
          bodyText: d.chapters[0]?.bodyText || d.bodyText,
          chapters: [],
          activeChapterIdx: 0
        };
      }
      const idx = Math.min(d.activeChapterIdx, d.chapters.length - 1);
      const next = d.chapters.filter((_, i) => i !== idx);
      return {
        ...d,
        chapters: next,
        activeChapterIdx: Math.max(0, Math.min(idx, next.length - 1))
      };
    });
  };

  const showStatus = (kind: "ok" | "err", text: string) => {
    const key = Date.now();
    setStatusMsg({ key, kind, text });
    window.setTimeout(() => {
      setStatusMsg((cur) => (cur?.key === key ? null : cur));
    }, 3200);
  };

  const loadAdminSession = async (authToken: string) => {
    setLoadingPosts(true);
    try {
      const [meRes, postsRes, msgsRes, jukeRes, visitorsRes, pinRes] = await Promise.all([
        fetch("/api/admin/me", {
          headers: { Authorization: `Bearer ${authToken}` },
          cache: "no-store"
        }),
        fetch("/api/admin/posts", {
          headers: { Authorization: `Bearer ${authToken}` },
          cache: "no-store"
        }),
        fetch("/api/admin/messages", {
          headers: { Authorization: `Bearer ${authToken}` },
          cache: "no-store"
        }),
        fetch("/api/jukebox", { cache: "no-store" }),
        fetch("/api/visitors", { cache: "no-store" }),
        fetch("/api/admin/pinterest", {
          headers: { Authorization: `Bearer ${authToken}` },
          cache: "no-store"
        })
      ]);

      if (meRes.status === 401 || meRes.status === 503 || postsRes.status === 401) {
        const data = (await meRes.json().catch(() => ({}))) as {
          error?: string;
          needsSetup?: boolean;
        };
        setUser(null);
        setToken("");
        try {
          sessionStorage.removeItem(SESSION_KEY);
        } catch {
          // ignore
        }
        setAuthError(data.error || null);
        setNeedsSetup(Boolean(data.needsSetup));
        return false;
      }

      const meData = (await meRes.json()) as { user?: DeskUser };
      const postsData = (await postsRes.json()) as { posts?: Essay[] };
      const msgsData = msgsRes.ok
        ? ((await msgsRes.json()) as { messages?: CreatorMessage[] })
        : { messages: [] };
      const jukeData = jukeRes.ok
        ? ((await jukeRes.json()) as { tracks?: JukeboxItem[] })
        : { tracks: [] };
      const visitorsData = visitorsRes.ok
        ? ((await visitorsRes.json()) as { count?: number })
        : null;
      const pinData = pinRes.ok
        ? ((await pinRes.json()) as { source?: string })
        : null;
      if (meData.user) setUser(meData.user);
      setPosts(Array.isArray(postsData.posts) ? postsData.posts : []);
      setMessages(Array.isArray(msgsData.messages) ? msgsData.messages : []);
      setJukeboxTracks(Array.isArray(jukeData.tracks) ? jukeData.tracks : []);
      if (typeof visitorsData?.count === "number") setVisitorCount(visitorsData.count);
      if (typeof pinData?.source === "string") setPinterestSource(pinData.source);
      setAuthError(null);
      setNeedsSetup(false);
      return true;
    } catch {
      setAuthError("Couldn't reach the server.");
      return false;
    } finally {
      setLoadingPosts(false);
      setCheckingAuth(false);
    }
  };

  useEffect(() => {
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex, nofollow";
    document.head.appendChild(meta);
    return () => {
      document.head.removeChild(meta);
    };
  }, []);

  useEffect(() => {
    if (token) {
      loadAdminSession(token);
    } else {
      setCheckingAuth(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSavePinterest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || savingPinterest) return;
    setSavingPinterest(true);
    try {
      const res = await fetch("/api/admin/pinterest", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ source: pinterestSource.trim() })
      });
      const data = (await res.json().catch(() => ({}))) as { source?: string; error?: string };
      if (!res.ok) {
        showStatus("err", data.error || "Couldn't save Pinterest board.");
        return;
      }
      setPinterestSource(data.source || "");
      sound.playCopyChime();
      showStatus(
        "ok",
        data.source ? "Pinterest board synced to salt & frames." : "Pinterest sync cleared."
      );
    } catch {
      showStatus("err", "Couldn't reach the server.");
    } finally {
      setSavingPinterest(false);
    }
  };

  const handleProofread = async () => {
    if (!token || proofreading) return;
    const targetTitle = activeChapter ? activeChapter.title : draft.title;
    const targetBody = activeBodyText;
    if (!targetTitle.trim() && !draft.excerpt.trim() && !targetBody.trim()) {
      showStatus("err", "Write something first to proofread.");
      return;
    }
    setProofreading(true);
    sound.playTabTick();
    try {
      const res = await fetch("/api/admin/proofread", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          title: targetTitle,
          excerpt: draft.excerpt,
          bodyText: targetBody
        })
      });
      const data = (await res.json().catch(() => ({}))) as {
        title?: string;
        excerpt?: string;
        bodyText?: string;
        error?: string;
      };
      if (!res.ok) {
        showStatus("err", data.error || "Couldn't proofread right now.");
        return;
      }
      const nextTitle = typeof data.title === "string" ? data.title : targetTitle;
      const nextExcerpt = typeof data.excerpt === "string" ? data.excerpt : draft.excerpt;
      const nextBody = typeof data.bodyText === "string" ? data.bodyText : targetBody;

      if (
        nextTitle === targetTitle &&
        nextExcerpt === draft.excerpt &&
        nextBody === targetBody
      ) {
        showStatus("ok", "Looks clean already!");
        return;
      }

      if (activeChapter) {
        setUndoSnapshot({
          title: activeChapter.title,
          excerpt: draft.excerpt,
          bodyText: activeChapter.bodyText,
          chapterIdx: safeChapterIdx
        });
        setDraft((d) => ({
          ...d,
          excerpt: nextExcerpt,
          chapters: d.chapters.map((ch, i) =>
            i === safeChapterIdx ? { ...ch, title: nextTitle, bodyText: nextBody } : ch
          )
        }));
      } else {
        setUndoSnapshot({
          title: draft.title,
          excerpt: draft.excerpt,
          bodyText: draft.bodyText
        });
        setDraft((d) => ({
          ...d,
          title: nextTitle,
          excerpt: nextExcerpt,
          bodyText: nextBody
        }));
      }
      sound.playCopyChime();
      showStatus("ok", "Proofread done — click Undo to revert anytime.");
    } catch {
      showStatus("err", "Couldn't reach the server.");
    } finally {
      setProofreading(false);
    }
  };

  const handleUndoProofread = () => {
    if (!undoSnapshot) return;
    sound.playTabTick();
    if (typeof undoSnapshot.chapterIdx === "number") {
      const idx = undoSnapshot.chapterIdx;
      setDraft((d) => ({
        ...d,
        excerpt: undoSnapshot.excerpt,
        chapters: d.chapters.map((ch, i) =>
          i === idx
            ? { ...ch, title: undoSnapshot.title, bodyText: undoSnapshot.bodyText }
            : ch
        )
      }));
    } else {
      setDraft((d) => ({
        ...d,
        title: undoSnapshot.title,
        excerpt: undoSnapshot.excerpt,
        bodyText: undoSnapshot.bodyText
      }));
    }
    setUndoSnapshot(null);
    showStatus("ok", "Restored original draft.");
  };

  const handleResetVisitors = async () => {
    if (!token || resettingVisitors) return;
    if (!confirmResetVisitors) {
      sound.playTabTick();
      setConfirmResetVisitors(true);
      window.setTimeout(() => setConfirmResetVisitors(false), 4000);
      return;
    }
    setResettingVisitors(true);
    try {
      const res = await fetch("/api/admin/visitors/reset", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: "{}"
      });
      if (!res.ok) {
        showStatus("err", "Couldn't reset visitor counter.");
        return;
      }
      setVisitorCount(0);
      setConfirmResetVisitors(false);
      sound.playCopyChime();
      showStatus("ok", "Visitor counter reset to 0.");
    } catch {
      showStatus("err", "Couldn't reach the server.");
    } finally {
      setResettingVisitors(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = emailInput.trim().toLowerCase();
    const password = passInput.trim();
    if (!email || !password) return;

    setCheckingAuth(true);
    setAuthError(null);
    setNeedsSetup(false);

    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password })
      });
      const data = (await res.json().catch(() => ({}))) as {
        token?: string;
        user?: DeskUser;
        error?: string;
        needsSetup?: boolean;
      };
      if (!res.ok || !data.token || !data.user) {
        setAuthError(data.error || "Didn't match. Try again.");
        setNeedsSetup(Boolean(data.needsSetup));
        setShakeKey((k) => k + 1);
        setCheckingAuth(false);
        return;
      }

      sound.playCopyChime();
      try {
        sessionStorage.setItem(SESSION_KEY, data.token);
      } catch {
        // ignore
      }
      setToken(data.token);
      setUser(data.user);
      setPassInput("");
      await loadAdminSession(data.token);
    } catch {
      setAuthError("Couldn't reach the server.");
      setCheckingAuth(false);
    }
  };

  const handleLock = () => {
    sound.playTabTick();
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // ignore
    }
    setToken("");
    setUser(null);
    setPosts([]);
    setDraft(emptyDraft());
  };

  const handleSelectPost = (post: Essay) => {
    sound.playTabTick();
    setDraft(essayToDraft(post));
    setConfirmDelete(false);
    setMode("write");
  };

  const handleNewPost = () => {
    sound.playPageFlip();
    setDraft(emptyDraft(filterCat === "All" ? "salt & silence." : filterCat));
    setConfirmDelete(false);
    setMode("write");
  };

  const handleSave = async (publishNow: boolean) => {
    if (draft.category === "salt & frames.") {
      showStatus("err", "salt & frames. is handled through Pinterest.");
      return;
    }
    if (!draft.title.trim()) {
      showStatus("err", "Needs a title first.");
      return;
    }
    let blocks = splitRichBlocks(draft.bodyText);
    let chaptersPayload: StoryChapter[] = [];
    if (draft.category === "salt & stories." && draft.chapters.length > 0) {
      chaptersPayload = draft.chapters
        .map((ch, idx) => ({
          id: ch.id || `ch-${idx + 1}`,
          title: ch.title.trim() || `Chapter ${idx + 1}`,
          body: splitRichBlocks(ch.bodyText),
          published: ch.published
        }))
        .filter((ch) => ch.body.length > 0);
      if (chaptersPayload.length === 0) {
        showStatus("err", "Write a line or two in at least one chapter before saving.");
        return;
      }
      blocks = chaptersPayload[0].body;
    } else if (blocks.length === 0) {
      showStatus("err", "Write a line or two before saving.");
      return;
    }

    setSaving(true);
    setConfirmDelete(false);
    try {
      const isEditing = Boolean(draft.id);
      const endpoint = isEditing ? `/api/admin/posts/${draft.id}` : "/api/admin/posts";
      const method = isEditing ? "PUT" : "POST";

      const res = await fetch(endpoint, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          category: draft.category,
          title: draft.title.trim(),
          excerpt: draft.excerpt.trim(),
          body: blocks,
          published: publishNow,
          nsfw: draft.nsfw,
          coverImage: draft.coverImage.trim(),
          layout: draft.layout,
          chapters: chaptersPayload
        })
      });

      const data = (await res.json().catch(() => ({}))) as { post?: Essay; error?: string };
      if (!res.ok || !data.post) {
        showStatus("err", data.error || "Couldn't save that right now.");
        return;
      }

      const saved = data.post;
      setPosts((prev) => {
        const exists = prev.some((p) => p.id === saved.id);
        return exists ? prev.map((p) => (p.id === saved.id ? saved : p)) : [saved, ...prev];
      });
      setDraft(essayToDraft(saved));
      onPostsChanged();
      sound.playCopyChime();
      showStatus(
        "ok",
        publishNow
          ? isEditing
            ? "Saved changes."
            : `Up on ${saved.category}`
          : "Tucked away as a draft."
      );
    } catch {
      showStatus("err", "Lost connection while saving.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!draft.id) return;
    if (!confirmDelete) {
      sound.playTabTick();
      setConfirmDelete(true);
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(`/api/admin/posts/${draft.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) {
        showStatus("err", "Couldn't remove that right now.");
        return;
      }
      const deletedId = draft.id;
      setPosts((prev) => prev.filter((p) => p.id !== deletedId));
      setDraft(emptyDraft());
      setConfirmDelete(false);
      onPostsChanged();
      showStatus("ok", "Removed.");
    } catch {
      showStatus("err", "Lost connection while removing.");
    } finally {
      setSaving(false);
    }
  };

  const handleAddInlineImageUrl = () => {
    const cleanUrl = inlineUrlInput.trim();
    if (!cleanUrl.startsWith("https://") && !cleanUrl.startsWith("/frames/")) {
      showStatus("err", "Paste a valid https:// image URL.");
      return;
    }
    sound.playCopyChime();
    const md = `![](${cleanUrl})`;
    setActiveBodyText((prev) => (prev.trim() ? `${prev.trimEnd()}\n\n${md}` : md));
    setInlineUrlInput("");
    setInlineUrlOpen(false);
    showStatus("ok", "Image URL added.");
  };

  const handleMoveBlock = (index: number, delta: -1 | 1) => {
    const blocks = splitRichBlocks(activeBodyText);
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= blocks.length) return;
    sound.playTabTick();
    const copy = [...blocks];
    [copy[index], copy[nextIdx]] = [copy[nextIdx], copy[index]];
    setActiveBodyText(() => copy.join("\n\n"));
  };

  const handleDeleteBlock = (index: number) => {
    const blocks = splitRichBlocks(activeBodyText);
    sound.playTabTick();
    blocks.splice(index, 1);
    setActiveBodyText(() => blocks.join("\n\n"));
  };

  const insertBlock = (snippet: string, cursorBackOffset = 0) => {
    sound.playTabTick();
    const el = bodyRef.current;
    const prefix = activeBodyText.trim().length > 0 ? "\n\n" : "";
    const full = `${prefix}${snippet}`;
    if (!el) {
      setActiveBodyText((prev) => prev + full);
      return;
    }
    const start = el.selectionStart ?? activeBodyText.length;
    const end = el.selectionEnd ?? activeBodyText.length;
    const next = activeBodyText.slice(0, start) + full + activeBodyText.slice(end);
    setActiveBodyText(() => next);
    window.requestAnimationFrame(() => {
      el.focus();
      const pos = start + full.length - cursorBackOffset;
      el.setSelectionRange(pos, pos);
    });
  };

  // Keyboard shortcuts: Cmd/Ctrl+S saves, Cmd/Ctrl+Enter puts it up
  useEffect(() => {
    if (!user) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (!saving) handleSave(draft.published);
      } else if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        if (!saving) handleSave(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, draft, saving, token]);

  const filteredPosts = useMemo(() => {
    const byCat = filterCat === "All" ? posts : posts.filter((p) => p.category === filterCat);
    const q = searchQuery.trim().toLowerCase();
    if (!q) return byCat;
    return byCat.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.excerpt.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
    );
  }, [posts, filterCat, searchQuery]);

  const handleMarkMessageRead = async (id: string) => {
    sound.playTabTick();
    setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, read: true } : m)));
    fetch(`/api/admin/messages/${id}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token}` }
    }).catch(() => {});
  };

  const handleDeleteMessage = async (id: string) => {
    sound.playTabTick();
    setMessages((prev) => prev.filter((m) => m.id !== id));
    fetch(`/api/admin/messages/${id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` }
    }).catch(() => {});
  };

  const handleDeleteTrack = async (id: string) => {
    sound.playTabTick();
    setJukeboxTracks((prev) => prev.filter((t) => t.id !== id));
    fetch(`/api/admin/jukebox/${id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` }
    }).catch(() => {});
  };

  const unreadMsgCount = useMemo(() => messages.filter((m) => !m.read).length, [messages]);

  const liveCount = useMemo(() => posts.filter((p) => p.published !== false).length, [posts]);
  const draftCount = posts.length - liveCount;
  const previewBlocks = useMemo(() => splitRichBlocks(activeBodyText), [activeBodyText]);
  const words = countWords(activeBodyText);
  const estMins = Math.max(1, Math.round(words / 200));
  const roomGuide = ROOM_GUIDE[draft.category];

  if (!user) {
    return (
      <div className="cms-shell cms-shell-locked">
        <div className="cms-ambient-glow" aria-hidden="true" />

        <header className="cms-topbar">
          <button type="button" className="room-back-btn icon-trigger" onClick={onBackHome}>
            <ArrowIcon direction="left" size={15} />
            <SunIcon size={16} />
            <span>salt &amp; pixels</span>
          </button>
          <button type="button" className="room-control-btn" onClick={onToggleNight}>
            <DayNightIcon size={15} />
            <span>{isNight ? "Night" : "Day"}</span>
          </button>
        </header>

        <main className="cms-lock-wrap">
          <motion.form
            key={shakeKey}
            className="cms-lock-card"
            onSubmit={handleLogin}
            initial={{ opacity: 0, y: 20, scale: 0.97 }}
            animate={
              shakeKey > 0
                ? { opacity: 1, y: 0, scale: 1, x: [0, -8, 8, -5, 5, 0] }
                : { opacity: 1, y: 0, scale: 1 }
            }
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="cms-lock-head">
              <span className="cms-kicker">the backroom</span>
              <h1 className="cms-lock-title">Hey, come on in.</h1>
            </div>

            <div className="cms-field-stack">
              <label className="cms-field-label">
                <span>Email</span>
                <input
                  type="email"
                  className="cms-input"
                  placeholder="you@example.com"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  autoComplete="email"
                  autoFocus
                  disabled={checkingAuth}
                />
              </label>

              <label className="cms-field-label">
                <span>Password</span>
                <input
                  type="password"
                  className="cms-input"
                  placeholder="••••••••"
                  value={passInput}
                  onChange={(e) => setPassInput(e.target.value)}
                  autoComplete="current-password"
                  disabled={checkingAuth}
                />
              </label>
            </div>

            <AnimatePresence>
              {authError && (
                <motion.div
                  className={`cms-alert ${needsSetup ? "cms-alert-info" : "cms-alert-err"}`}
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.22 }}
                >
                  <p>{authError}</p>
                </motion.div>
              )}
            </AnimatePresence>

            <motion.button
              type="submit"
              className="cms-btn cms-btn-primary cms-btn-lg"
              disabled={checkingAuth || !emailInput.trim() || !passInput.trim()}
              whileTap={{ scale: 0.985 }}
            >
              {checkingAuth ? "Opening..." : "Open the desk →"}
            </motion.button>
          </motion.form>
        </main>
      </div>
    );
  }

  return (
    <div className="cms-shell">
      <header className="cms-topbar">
        <div className="cms-topbar-left">
          <button type="button" className="room-back-btn icon-trigger" onClick={onBackHome}>
            <ArrowIcon direction="left" size={15} />
            <SunIcon size={16} />
            <span>Back to site</span>
          </button>
          <span className="cms-greeting-note">{timeGreeting(user.name)}</span>
        </div>

        <div className="cms-topbar-right">
          <div className="cms-mode-tabs">
            <button
              type="button"
              className={`cms-mode-btn ${deskTab === "pages" ? "is-active" : ""}`}
              onClick={() => {
                sound.playTabTick();
                setDeskTab("pages");
              }}
            >
              {deskTab === "pages" && (
                <motion.span
                  layoutId="cms-desk-tab-bg"
                  className="cms-mode-btn-bg"
                  transition={{ type: "spring", stiffness: 460, damping: 34 }}
                />
              )}
              <span className="cms-mode-label">Pages</span>
            </button>
            <button
              type="button"
              className={`cms-mode-btn ${deskTab === "inbox" ? "is-active" : ""}`}
              onClick={() => {
                sound.playTabTick();
                setDeskTab("inbox");
              }}
            >
              {deskTab === "inbox" && (
                <motion.span
                  layoutId="cms-desk-tab-bg"
                  className="cms-mode-btn-bg"
                  transition={{ type: "spring", stiffness: 460, damping: 34 }}
                />
              )}
              <span className="cms-mode-label">
                Letterbox{unreadMsgCount > 0 ? ` (${unreadMsgCount})` : ""}
              </span>
            </button>
            <button
              type="button"
              className={`cms-mode-btn ${deskTab === "mixtape" ? "is-active" : ""}`}
              onClick={() => {
                sound.playTabTick();
                setDeskTab("mixtape");
              }}
            >
              {deskTab === "mixtape" && (
                <motion.span
                  layoutId="cms-desk-tab-bg"
                  className="cms-mode-btn-bg"
                  transition={{ type: "spring", stiffness: 460, damping: 34 }}
                />
              )}
              <span className="cms-mode-label">Mixtape</span>
            </button>
          </div>
          <button type="button" className="room-control-btn" onClick={onToggleNight}>
            <DayNightIcon size={15} />
            <span>{isNight ? "Night" : "Day"}</span>
          </button>
          <button type="button" className="room-control-btn" onClick={handleLock}>
            Lock up
          </button>
        </div>
      </header>

      {/* Floating Animated Toast */}
      <AnimatePresence>
        {statusMsg && (
          <motion.div
            key={statusMsg.key}
            className={`cms-floating-toast ${statusMsg.kind === "err" ? "is-err" : "is-ok"}`}
            initial={{ opacity: 0, y: -14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 420, damping: 30 }}
          >
            {statusMsg.text}
          </motion.div>
        )}
      </AnimatePresence>

      {deskTab === "mixtape" ? (
        <main className="cms-inbox-wrap">
          <div className="cms-inbox-head">
            <h1 className="cms-inbox-title">Shared mixtape</h1>
            <p className="cms-inbox-sub">
              Songs visitors dropped on the jukebox. Remove any track here if needed.
            </p>
          </div>

          {jukeboxTracks.length === 0 ? (
            <div className="cms-empty-box">
              <p className="cms-empty-note">No tracks on the mixtape yet.</p>
            </div>
          ) : (
            <div className="cms-inbox-list">
              <AnimatePresence initial={false}>
                {jukeboxTracks.map((t) => (
                  <motion.article
                    key={t.id}
                    layout
                    className="cms-msg-card"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96 }}
                    transition={{ duration: 0.24 }}
                  >
                    <div className="cms-msg-top">
                      <span className="cms-msg-sender">{t.title}</span>
                      <span className="cms-msg-time">{t.provider}</span>
                    </div>
                    <p className="cms-msg-text">
                      {t.artist}
                      {t.note ? ` · “${t.note}”` : ""}
                    </p>
                    <div className="cms-msg-actions">
                      <a
                        href={t.url}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        className="cms-tool-btn"
                      >
                        Open ↗
                      </a>
                      <button
                        type="button"
                        className="cms-tool-btn"
                        onClick={() => handleDeleteTrack(t.id)}
                      >
                        Remove
                      </button>
                    </div>
                  </motion.article>
                ))}
              </AnimatePresence>
            </div>
          )}
        </main>
      ) : deskTab === "inbox" ? (
        <main className="cms-inbox-wrap">
          <div className="cms-inbox-head">
            <h1 className="cms-inbox-title">Letterbox</h1>
            <p className="cms-inbox-sub">
              Private notes visitors dropped on the desk. Only you and Senali can see these.
            </p>
          </div>

          {messages.length === 0 ? (
            <div className="cms-empty-box">
              <p className="cms-empty-note">No notes in the letterbox yet.</p>
            </div>
          ) : (
            <div className="cms-inbox-list">
              <AnimatePresence initial={false}>
                {messages.map((msg) => (
                  <motion.article
                    key={msg.id}
                    layout
                    className={`cms-msg-card ${msg.read ? "is-read" : "is-unread"}`}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96 }}
                    transition={{ duration: 0.25 }}
                  >
                    <div className="cms-msg-top">
                      <span className="cms-msg-sender">{msg.sender || "Anonymous"}</span>
                      <span className="cms-msg-time">
                        {new Date(msg.createdAt).toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                          hour: "numeric",
                          minute: "2-digit"
                        })}
                      </span>
                    </div>
                    <p className="cms-msg-text">{msg.text}</p>
                    {(() => {
                      const links = extractSafeLinkPreviews(msg.text);
                      if (links.length === 0) return null;
                      return (
                        <div className="letterbox-link-previews">
                          {links.map((link) => (
                            <a
                              key={link.url}
                              href={link.url}
                              target="_blank"
                              rel="noopener noreferrer nofollow"
                              className="link-preview-card is-clickable"
                            >
                              <span className="link-preview-badge" aria-hidden="true">
                                {link.badge}
                              </span>
                              <div className="link-preview-meta">
                                <span className="link-preview-site">
                                  {link.siteName} · {link.kindLabel}
                                </span>
                                <span className="link-preview-path">{link.pathLabel}</span>
                              </div>
                            </a>
                          ))}
                        </div>
                      );
                    })()}
                    <div className="cms-msg-actions">
                      {!msg.read && (
                        <button
                          type="button"
                          className="cms-tool-btn"
                          onClick={() => handleMarkMessageRead(msg.id)}
                        >
                          Mark read
                        </button>
                      )}
                      <button
                        type="button"
                        className="cms-tool-btn"
                        onClick={() => handleDeleteMessage(msg.id)}
                      >
                        Remove
                      </button>
                    </div>
                  </motion.article>
                ))}
              </AnimatePresence>
            </div>
          )}
        </main>
      ) : (
      <div className="cms-layout">
        {/* Left Sidebar — Notebook Pages */}
        <aside className="cms-sidebar">
          <div className="cms-sidebar-head">
            <span className="cms-sidebar-count">
              {liveCount} up{draftCount > 0 ? ` · ${draftCount} in drafts` : ""}
            </span>
            <motion.button
              type="button"
              className="cms-btn cms-btn-primary cms-btn-sm"
              onClick={handleNewPost}
              whileTap={{ scale: 0.96 }}
            >
              + New page
            </motion.button>
          </div>

          <input
            type="search"
            className="cms-input cms-input-sm cms-search"
            placeholder="Search your pages..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />

          <div className="cms-filter-row" role="tablist" aria-label="Filter pages by shelf">
            <button
              type="button"
              className={`cms-chip ${filterCat === "All" ? "is-active" : ""}`}
              onClick={() => {
                sound.playTabTick();
                setFilterCat("All");
              }}
            >
              {filterCat === "All" && (
                <motion.span
                  layoutId="cms-filter-pill"
                  className="cms-chip-bg"
                  transition={{ type: "spring", stiffness: 440, damping: 32 }}
                />
              )}
              <span className="cms-chip-label">All</span>
            </button>
            {CATEGORY_TILES.map((tile) => {
              const short = tile.name.replace("salt & ", "").replace(".", "");
              const active = filterCat === tile.name;
              return (
                <button
                  key={tile.name}
                  type="button"
                  className={`cms-chip ${active ? "is-active" : ""}`}
                  onClick={() => {
                    sound.playTabTick();
                    setFilterCat(tile.name);
                  }}
                >
                  {active && (
                    <motion.span
                      layoutId="cms-filter-pill"
                      className="cms-chip-bg"
                      transition={{ type: "spring", stiffness: 440, damping: 32 }}
                    />
                  )}
                  <span className="cms-chip-label">{short}</span>
                </button>
              );
            })}
          </div>

          <div className="cms-post-list">
            {loadingPosts ? (
              <p className="cms-empty-note">Opening the notebook...</p>
            ) : filteredPosts.length === 0 ? (
              <motion.div
                className="cms-empty-box"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
              >
                <p className="cms-empty-note">
                  {posts.length === 0
                    ? "Blank notebook. Start something on the right whenever you're ready."
                    : "Nothing on this shelf yet."}
                </p>
              </motion.div>
            ) : (
              <AnimatePresence initial={false}>
                {filteredPosts.map((post, idx) => {
                  const isSelected = draft.id === post.id;
                  return (
                    <motion.button
                      key={post.id}
                      layout
                      type="button"
                      className={`cms-post-item ${isSelected ? "is-selected" : ""}`}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.96 }}
                      transition={{
                        duration: 0.28,
                        delay: Math.min(idx * 0.03, 0.18),
                        ease: [0.22, 1, 0.36, 1]
                      }}
                      whileHover={{ y: -1 }}
                      onClick={() => handleSelectPost(post)}
                    >
                      <div className="cms-post-item-top">
                        <span className="cms-post-room">
                          <span className={`cms-room-dot dot-${ROOM_DOT[post.category]}`} />
                          {post.category}
                        </span>
                        <span className={`cms-badge ${post.published === false ? "is-draft" : "is-live"}`}>
                          {post.published === false ? "Draft" : "Up"}
                        </span>
                      </div>
                      <strong className="cms-post-item-title">{post.title}</strong>
                      <span className="cms-post-item-meta">
                        {post.date} · {post.readTime}
                        {post.chapters && post.chapters.length > 0
                          ? ` · ${post.chapters.length} ch.`
                          : ""}
                      </span>
                    </motion.button>
                  );
                })}
              </AnimatePresence>
            )}
          </div>

          <form
            onSubmit={handleSavePinterest}
            style={{
              padding: "10px 12px",
              borderTop: "1px solid var(--rule)",
              display: "flex",
              flexDirection: "column",
              gap: "6px"
            }}
          >
            <label
              htmlFor="cms-pinterest-source"
              style={{
                fontFamily: "var(--font-pixel)",
                fontSize: "0.72rem",
                color: "var(--muted)",
                letterSpacing: "0.03em"
              }}
            >
              Pinterest → salt &amp; frames.
            </label>
            <div style={{ display: "flex", gap: "6px" }}>
              <input
                id="cms-pinterest-source"
                type="text"
                value={pinterestSource}
                onChange={(e) => setPinterestSource(e.target.value)}
                placeholder="pinterest.com/you/board"
                style={{
                  flex: 1,
                  minWidth: 0,
                  fontSize: "0.78rem",
                  padding: "6px 8px",
                  borderRadius: "6px",
                  border: "1px solid var(--rule)",
                  background: "var(--paper)",
                  color: "var(--ink)"
                }}
              />
              <button
                type="submit"
                disabled={savingPinterest}
                style={{
                  fontFamily: "var(--font-pixel)",
                  fontSize: "0.72rem",
                  padding: "6px 10px",
                  borderRadius: "6px",
                  border: "1px solid var(--rule)",
                  background: "var(--ink)",
                  color: "var(--paper)",
                  cursor: "pointer"
                }}
              >
                {savingPinterest ? "..." : "Sync"}
              </button>
            </div>
          </form>

          <div className="cms-sidebar-foot">
            <a href="/rss.xml" target="_blank" rel="noreferrer" className="cms-foot-link">
              RSS feed ↗
            </a>
            <a href="/sitemap.xml" target="_blank" rel="noreferrer" className="cms-foot-link">
              Sitemap ↗
            </a>
            <button
              type="button"
              className="cms-foot-link"
              onClick={handleResetVisitors}
              disabled={resettingVisitors}
              style={{
                background: "none",
                border: "none",
                padding: 0,
                cursor: "pointer",
                color: confirmResetVisitors ? "var(--accent-coral)" : undefined
              }}
              title="Reset the public site visitor counter to 0"
            >
              {resettingVisitors
                ? "Resetting..."
                : confirmResetVisitors
                  ? "Confirm reset?"
                  : `Reset visitors${visitorCount !== null ? ` (${visitorCount})` : ""}`}
            </button>
          </div>
        </aside>

        {/* Right Column — Room-Aware Writing Sheet & Live Preview */}
        <main className="cms-editor">
          <div className="cms-editor-bar">
            <div className="cms-room-picker" role="radiogroup" aria-label="Pick a shelf">
              {CATEGORY_TILES.map((tile) => {
                const active = draft.category === tile.name;
                return (
                  <button
                    key={tile.name}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={`cms-room-pill ${active ? "is-active" : ""}`}
                    onClick={() => {
                      sound.playTabTick();
                      setDraft((d) => ({ ...d, category: tile.name }));
                    }}
                  >
                    {active && (
                      <motion.span
                        layoutId="cms-room-active-bg"
                        className={`cms-room-pill-bg bg-${ROOM_DOT[tile.name]}`}
                        transition={{ type: "spring", stiffness: 420, damping: 32 }}
                      />
                    )}
                    <span className="cms-room-pill-inner">
                      <CategoryIcon category={tile.name} size={13} />
                      <span>{tile.name}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="cms-mode-tabs">
              {(["write", "arrange", "preview"] as const).map((tab) => {
                const active = mode === tab;
                const label = tab === "write" ? "Write" : tab === "arrange" ? "Arrange" : "Read back";
                return (
                  <button
                    key={tab}
                    type="button"
                    className={`cms-mode-btn ${active ? "is-active" : ""}`}
                    onClick={() => {
                      sound.playTabTick();
                      setMode(tab);
                    }}
                  >
                    {active && (
                      <motion.span
                        layoutId="cms-mode-pill"
                        className="cms-mode-btn-bg"
                        transition={{ type: "spring", stiffness: 460, damping: 34 }}
                      />
                    )}
                    <span className="cms-mode-label">{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <p className="cms-room-hint">
            <strong>{roomGuide.layoutName}</strong> — {roomGuide.hint}
          </p>

          <AnimatePresence mode="wait">
            {draft.category === "salt & frames." ? (
              <motion.div
                key="frames-pinterest-lock"
                className="cms-form"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                style={{
                  padding: "36px 28px",
                  borderRadius: "14px",
                  border: "1px dashed var(--rule-strong)",
                  background: "var(--paper-warm)",
                  textAlign: "center"
                }}
              >
                <p
                  style={{
                    margin: "0 0 8px",
                    fontFamily: "var(--font-serif)",
                    fontStyle: "italic",
                    fontSize: "1.45rem",
                    color: "var(--ink)"
                  }}
                >
                  salt &amp; frames. is handled through Pinterest.
                </p>
                <p
                  style={{
                    margin: 0,
                    fontSize: "0.92rem",
                    color: "var(--muted)",
                    maxWidth: "440px",
                    marginInline: "auto",
                    lineHeight: 1.6
                  }}
                >
                  Direct image uploads are disabled here to keep database storage lean. Pin photos to
                  your synced Pinterest board and they&apos;ll appear on salt &amp; frames.
                  automatically — you can change the board link in the left sidebar anytime.
                </p>
              </motion.div>
            ) : mode === "write" ? (
              <motion.div
                key={`write-${draft.id ?? "new"}`}
                className="cms-form"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              >
                <input
                  type="text"
                  className="cms-title-input"
                  placeholder={roomGuide.titlePlaceholder}
                  value={draft.title}
                  onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
                />

                <input
                  type="text"
                  className="cms-excerpt-input"
                  placeholder={roomGuide.excerptPlaceholder}
                  value={draft.excerpt}
                  onChange={(e) => setDraft((d) => ({ ...d, excerpt: e.target.value }))}
                />

                {/* Cover URL Bar (zero D1 storage — paste a copyright-free URL or leave empty for auto lava-lamp design) */}
                <div className="cms-cover-bar">
                  {draft.coverImage ? (
                    <img
                      src={draft.coverImage}
                      alt="Cover preview"
                      className="cms-cover-thumb"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <WarmLavaCover
                      seedText={draft.title || draft.id || "draft"}
                      category={draft.category}
                      className="cms-cover-thumb"
                    />
                  )}
                  <div className="cms-cover-meta">
                    <span className="cms-cover-label">Cover image</span>
                    <div className="cms-stock-search-row">
                      <input
                        type="url"
                        className="cms-input"
                        placeholder="Paste an image URL (optional)"
                        value={draft.coverImage}
                        onChange={(e) => setDraft((d) => ({ ...d, coverImage: e.target.value }))}
                      />
                      {draft.coverImage && (
                        <button
                          type="button"
                          className="cms-tool-btn"
                          onClick={() => {
                            sound.playTabTick();
                            setDraft((d) => ({ ...d, coverImage: "" }));
                          }}
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {inlineUrlOpen && (
                  <div className="cms-stock-search-row" style={{ marginBottom: "12px" }}>
                    <input
                      type="url"
                      className="cms-input"
                      placeholder="https://... (paste copyright-free image URL to insert in body)"
                      value={inlineUrlInput}
                      onChange={(e) => setInlineUrlInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleAddInlineImageUrl();
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="cms-btn cms-btn-primary"
                      onClick={handleAddInlineImageUrl}
                    >
                      Insert
                    </button>
                    <button
                      type="button"
                      className="cms-tool-btn"
                      onClick={() => setInlineUrlOpen(false)}
                    >
                      Cancel
                    </button>
                  </div>
                )}

                <div className="cms-toolbar">
                  <button
                    type="button"
                    className="cms-tool-btn"
                    onClick={() => {
                      sound.playTabTick();
                      setInlineUrlOpen((v) => !v);
                    }}
                    title="Insert a copyright-free image URL into the article"
                  >
                    + Image URL
                  </button>
                  <button type="button" className="cms-tool-btn" onClick={() => insertBlock("> ")}>
                    “ Quote
                  </button>
                  <button
                    type="button"
                    className="cms-tool-btn"
                    onClick={() => insertBlock("```js\n\n```", 4)}
                  >
                    &lt;/&gt; Code
                  </button>
                  <button type="button" className="cms-tool-btn" onClick={() => insertBlock("## ")}>
                    H2 Heading
                  </button>
                  <button type="button" className="cms-tool-btn" onClick={() => insertBlock("- ")}>
                    • List
                  </button>
                  <button type="button" className="cms-tool-btn" onClick={() => insertBlock("! ")}>
                    Note
                  </button>
                  <button type="button" className="cms-tool-btn" onClick={() => insertBlock("---")}>
                    · · ·
                  </button>
                  <button
                    type="button"
                    className={`cms-tool-btn ${draft.nsfw ? "is-nsfw-active" : ""}`}
                    aria-pressed={draft.nsfw}
                    onClick={() => {
                      sound.playTabTick();
                      setDraft((d) => ({ ...d, nsfw: !d.nsfw }));
                    }}
                    title="Tag this piece as containing mature themes or adult language"
                  >
                    {draft.nsfw ? "18+ Mature ✓" : "18+ Mature"}
                  </button>
                  <button
                    type="button"
                    className="cms-tool-btn is-photo-btn"
                    disabled={proofreading}
                    onClick={handleProofread}
                    title="Fix typos & contractions without changing your voice"
                  >
                    {proofreading ? "Proofreading..." : "✦ Proofread"}
                  </button>
                  {undoSnapshot && (
                    <button
                      type="button"
                      className="cms-tool-btn"
                      onClick={handleUndoProofread}
                      title="Restore draft before proofreading"
                    >
                      Undo
                    </button>
                  )}
                  <span className="cms-tool-hint">
                    {words > 0 ? `${words} words · ~${estMins} min` : "Date & issue auto-set"}
                  </span>
                </div>

                {/* Story Chapters Bar (salt & stories. only) */}
                {draft.category === "salt & stories." && (
                  <div className="cms-chapters-panel">
                    {draft.chapters.length === 0 ? (
                      <div className="cms-chapters-empty">
                        <span className="cms-chapters-label">Chapters</span>
                        <button
                          type="button"
                          className="cms-tool-btn"
                          onClick={handleEnableChapters}
                        >
                          + Split into chapters
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="cms-chapters-tabs" role="tablist" aria-label="Story chapters">
                          {draft.chapters.map((ch, idx) => {
                            const active = idx === safeChapterIdx;
                            return (
                              <button
                                key={ch.id}
                                type="button"
                                role="tab"
                                aria-selected={active}
                                className={`cms-chapter-tab ${active ? "is-active" : ""}`}
                                onClick={() => {
                                  sound.playTabTick();
                                  setDraft((d) => ({ ...d, activeChapterIdx: idx }));
                                }}
                              >
                                <span className="cms-chapter-tab-num">
                                  {String(idx + 1).padStart(2, "0")}
                                </span>
                                <span className="cms-chapter-tab-title">
                                  {ch.title.trim() || `Chapter ${idx + 1}`}
                                </span>
                                {!ch.published && (
                                  <span className="cms-chapter-draft-dot" title="Draft chapter">
                                    draft
                                  </span>
                                )}
                              </button>
                            );
                          })}
                          <button
                            type="button"
                            className="cms-chapter-tab cms-chapter-add"
                            onClick={handleAddChapter}
                          >
                            + Add chapter
                          </button>
                        </div>

                        {activeChapter && (
                          <div className="cms-chapter-controls">
                            <input
                              type="text"
                              className="cms-input cms-chapter-title-input"
                              placeholder={`Chapter ${safeChapterIdx + 1} title...`}
                              value={activeChapter.title}
                              onChange={(e) => handleUpdateChapter({ title: e.target.value })}
                            />
                            <div className="cms-chapter-btns">
                              <button
                                type="button"
                                className={`cms-tool-btn ${activeChapter.published ? "" : "is-nsfw-active"}`}
                                onClick={() => {
                                  sound.playTabTick();
                                  handleUpdateChapter({ published: !activeChapter.published });
                                }}
                                title="Toggle whether this chapter is live or hidden as a draft"
                              >
                                {activeChapter.published ? "Live" : "Draft"}
                              </button>
                              <button
                                type="button"
                                className="cms-tool-btn"
                                disabled={safeChapterIdx === 0}
                                onClick={() => handleMoveChapter(-1)}
                                aria-label="Move chapter earlier"
                                title="Move chapter earlier"
                              >
                                ←
                              </button>
                              <button
                                type="button"
                                className="cms-tool-btn"
                                disabled={safeChapterIdx >= draft.chapters.length - 1}
                                onClick={() => handleMoveChapter(1)}
                                aria-label="Move chapter later"
                                title="Move chapter later"
                              >
                                →
                              </button>
                              <button
                                type="button"
                                className="cms-tool-btn"
                                onClick={handleRemoveChapter}
                                title={
                                  draft.chapters.length <= 1
                                    ? "Convert back to a single-part story"
                                    : "Remove this chapter"
                                }
                              >
                                Remove
                              </button>
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}

                <textarea
                  ref={bodyRef}
                  className="cms-body-input"
                  placeholder={
                    activeChapter
                      ? `Write ${activeChapter.title || `Chapter ${safeChapterIdx + 1}`}...`
                      : roomGuide.bodyPlaceholder
                  }
                  value={activeBodyText}
                  onChange={(e) => {
                    const val = e.target.value;
                    setActiveBodyText(() => val);
                  }}
                />
              </motion.div>
            ) : mode === "arrange" ? (
              <motion.div
                key={`arrange-${draft.id ?? "new"}`}
                className="cms-arrange-wrap"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
              >
                <div className="cms-arrange-head">
                  <p className="cms-empty-note" style={{ margin: 0 }}>
                    Rearrange your paragraphs, quotes, headings, and images in any order.
                  </p>
                  <button
                    type="button"
                    className="cms-tool-btn"
                    onClick={() => {
                      setMode("write");
                      setInlineUrlOpen(true);
                    }}
                  >
                    + Add image URL
                  </button>
                </div>

                {previewBlocks.length === 0 ? (
                  <p className="cms-empty-note">Write a block first in Write mode to rearrange it here.</p>
                ) : (
                  <div className="cms-arrange-list">
                    {previewBlocks.map((block, idx) => {
                      const kind = detectBlockKind(block);
                      const imgMatch = block.trim().match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
                      return (
                        <div key={`${idx}-${block.slice(0, 16)}`} className="cms-arrange-card">
                          <span className="cms-arrange-kind">{kind}</span>
                          <div className="cms-arrange-body">
                            {imgMatch?.[2] ? (
                              <img
                                src={imgMatch[2]}
                                alt={imgMatch[1] || "Image"}
                                className="cms-arrange-thumb"
                                referrerPolicy="no-referrer"
                              />
                            ) : (
                              <p className="cms-arrange-text">{block.slice(0, 180)}</p>
                            )}
                          </div>
                          <div className="cms-arrange-controls">
                            <button
                              type="button"
                              className="cms-tool-btn"
                              disabled={idx === 0}
                              onClick={() => handleMoveBlock(idx, -1)}
                              aria-label="Move block up"
                            >
                              ↑
                            </button>
                            <button
                              type="button"
                              className="cms-tool-btn"
                              disabled={idx === previewBlocks.length - 1}
                              onClick={() => handleMoveBlock(idx, 1)}
                              aria-label="Move block down"
                            >
                              ↓
                            </button>
                            <button
                              type="button"
                              className="cms-tool-btn"
                              onClick={() => handleDeleteBlock(idx)}
                              aria-label="Remove block"
                            >
                              ×
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </motion.div>
            ) : (
              <motion.div
                key="preview"
                className="cms-preview-wrap"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              >
                <div className="cms-preview-switch">
                  <button
                    type="button"
                    className={`cms-chip ${previewScope === "room" ? "is-active" : ""}`}
                    onClick={() => {
                      sound.playTabTick();
                      setPreviewScope("room");
                    }}
                  >
                    {previewScope === "room" && (
                      <motion.span
                        layoutId="cms-preview-scope-bg"
                        className="cms-chip-bg"
                        transition={{ type: "spring", stiffness: 440, damping: 32 }}
                      />
                    )}
                    <span className="cms-chip-label">In {draft.category}</span>
                  </button>
                  <button
                    type="button"
                    className={`cms-chip ${previewScope === "sheet" ? "is-active" : ""}`}
                    onClick={() => {
                      sound.playTabTick();
                      setPreviewScope("sheet");
                    }}
                  >
                    {previewScope === "sheet" && (
                      <motion.span
                        layoutId="cms-preview-scope-bg"
                        className="cms-chip-bg"
                        transition={{ type: "spring", stiffness: 440, damping: 32 }}
                      />
                    )}
                    <span className="cms-chip-label">Full reading sheet</span>
                  </button>
                </div>

                {previewScope === "room" ? (
                  <RoomLayoutPreview
                    category={draft.category}
                    title={draft.title}
                    excerpt={draft.excerpt}
                    blocks={previewBlocks}
                    estMins={estMins}
                  />
                ) : (
                  <article className="cms-preview">
                    <p className="cms-preview-meta">
                      <span>{draft.category}</span>
                      <span>·</span>
                      <span>{formatTodayLabel()}</span>
                      <span>·</span>
                      <span>~{estMins} min</span>
                    </p>
                    <h1 className="cms-preview-title">{draft.title || "Untitled"}</h1>
                    {draft.excerpt && <p className="cms-preview-excerpt">{draft.excerpt}</p>}
                    {previewBlocks.length === 0 ? (
                      <p className="cms-empty-note">Nothing written yet.</p>
                    ) : (
                      <RichBody
                        blocks={previewBlocks}
                        preserveLineBreaks={draft.category === "salt & ink."}
                      />
                    )}
                  </article>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          <footer className="cms-actions">
            <div className="cms-actions-left">
              {draft.id && (
                <motion.button
                  type="button"
                  className={`cms-btn cms-btn-danger ${confirmDelete ? "is-armed" : ""}`}
                  onClick={handleDelete}
                  disabled={saving}
                  whileTap={{ scale: 0.97 }}
                >
                  {confirmDelete ? "Sure? Click to remove" : "Remove"}
                </motion.button>
              )}
            </div>

            {draft.category !== "salt & frames." && (
              <div className="cms-actions-right">
                <motion.button
                  type="button"
                  className="cms-btn cms-btn-ghost"
                  onClick={() => handleSave(false)}
                  disabled={saving}
                  whileTap={{ scale: 0.97 }}
                >
                  Keep as draft
                </motion.button>
                <motion.button
                  type="button"
                  className="cms-btn cms-btn-primary"
                  onClick={() => handleSave(true)}
                  disabled={saving}
                  whileTap={{ scale: 0.97 }}
                >
                  {saving
                    ? "Saving..."
                    : draft.id
                      ? draft.published
                        ? "Save changes"
                        : "Put it up"
                      : "Put it up"}
                </motion.button>
              </div>
            )}
          </footer>
        </main>
      </div>
      )}
    </div>
  );
}
