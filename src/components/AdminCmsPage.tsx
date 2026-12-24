import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CATEGORY_TILES, type Category, type Essay } from "../data/essays";
import { ArrowIcon, CategoryIcon, DayNightIcon, SunIcon } from "./SilkyIcons";
import { sound } from "../utils/sound";

const SESSION_KEY = "salt-pixels-desk-session";

const ROOM_DOT: Record<Category, string> = {
  "salt & ink.": "butter",
  "salt & silence.": "sky",
  "salt & curiosity.": "coral",
  "salt & elsewhere.": "sage",
  "salt & static.": "lavender"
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

interface DraftForm {
  id: string | null;
  category: Category;
  title: string;
  excerpt: string;
  bodyText: string;
  date: string;
  issue: string;
  published: boolean;
}

function emptyDraft(category: Category = "salt & silence."): DraftForm {
  return {
    id: null,
    category,
    title: "",
    excerpt: "",
    bodyText: "",
    date: "",
    issue: "",
    published: true
  };
}

function essayToDraft(post: Essay): DraftForm {
  return {
    id: post.id,
    category: post.category,
    title: post.title,
    excerpt: post.excerpt,
    bodyText: post.body.join("\n\n"),
    date: post.date,
    issue: post.issue,
    published: post.published !== false
  };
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
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [filterCat, setFilterCat] = useState<"All" | Category>("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [draft, setDraft] = useState<DraftForm>(() => emptyDraft());
  const [mode, setMode] = useState<"write" | "preview">("write");
  const [showDetails, setShowDetails] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ key: number; kind: "ok" | "err"; text: string } | null>(
    null
  );
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);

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
      const [meRes, postsRes] = await Promise.all([
        fetch("/api/admin/me", {
          headers: { Authorization: `Bearer ${authToken}` },
          cache: "no-store"
        }),
        fetch("/api/admin/posts", {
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
      if (meData.user) setUser(meData.user);
      setPosts(Array.isArray(postsData.posts) ? postsData.posts : []);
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
    setShowDetails(false);
    setMode("write");
  };

  const handleSave = async (publishNow: boolean) => {
    if (!draft.title.trim()) {
      showStatus("err", "Needs a title first.");
      return;
    }
    const paragraphs = draft.bodyText
      .replace(/\r\n/g, "\n")
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (paragraphs.length === 0) {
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
          body: paragraphs,
          date: draft.date.trim(),
          issue: draft.issue.trim(),
          published: publishNow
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

  const insertQuote = () => {
    sound.playTabTick();
    const el = bodyRef.current;
    const snippet = draft.bodyText.trim().length > 0 ? "\n\n> " : "> ";
    if (!el) {
      setDraft((d) => ({ ...d, bodyText: d.bodyText + snippet }));
      return;
    }
    const start = el.selectionStart ?? draft.bodyText.length;
    const end = el.selectionEnd ?? draft.bodyText.length;
    const next = draft.bodyText.slice(0, start) + snippet + draft.bodyText.slice(end);
    setDraft((d) => ({ ...d, bodyText: next }));
    window.requestAnimationFrame(() => {
      el.focus();
      const pos = start + snippet.length;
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

  const liveCount = useMemo(() => posts.filter((p) => p.published !== false).length, [posts]);
  const draftCount = posts.length - liveCount;

  const previewParagraphs = useMemo(
    () =>
      draft.bodyText
        .replace(/\r\n/g, "\n")
        .split(/\n{2,}/)
        .map((p) => p.trim())
        .filter(Boolean),
    [draft.bodyText]
  );

  const words = countWords(draft.bodyText);
  const estMins = Math.max(1, Math.round(words / 200));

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
                      </span>
                    </motion.button>
                  );
                })}
              </AnimatePresence>
            )}
          </div>

          <div className="cms-sidebar-foot">
            <a href="/rss.xml" target="_blank" rel="noreferrer" className="cms-foot-link">
              RSS feed ↗
            </a>
            <a href="/sitemap.xml" target="_blank" rel="noreferrer" className="cms-foot-link">
              Sitemap ↗
            </a>
          </div>
        </aside>

        {/* Right Column — Quiet Writing Sheet */}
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
              {(["write", "preview"] as const).map((tab) => {
                const active = mode === tab;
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
                    <span className="cms-mode-label">{tab === "write" ? "Write" : "Read back"}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <AnimatePresence mode="wait">
            {mode === "write" ? (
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
                  placeholder="Title..."
                  value={draft.title}
                  onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
                />

                <input
                  type="text"
                  className="cms-excerpt-input"
                  placeholder="A short line for the shelf (leave blank if you'd rather skip)"
                  value={draft.excerpt}
                  onChange={(e) => setDraft((d) => ({ ...d, excerpt: e.target.value }))}
                />

                <div className="cms-toolbar">
                  <button type="button" className="cms-tool-btn" onClick={insertQuote}>
                    “ Add a quote
                  </button>
                  <button
                    type="button"
                    className="cms-tool-btn"
                    onClick={() => {
                      sound.playTabTick();
                      setShowDetails((v) => !v);
                    }}
                  >
                    {showDetails ? "Hide date & issue" : "Date & issue"}
                  </button>
                  <span className="cms-tool-hint">
                    {words > 0 ? `${words} words · ~${estMins} min` : "⌘S save · ⌘↵ put up"}
                  </span>
                </div>

                <AnimatePresence>
                  {showDetails && (
                    <motion.div
                      className="cms-meta-row"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                    >
                      <label className="cms-meta-field">
                        <span>Date</span>
                        <input
                          type="text"
                          className="cms-input cms-input-sm"
                          placeholder="Today"
                          value={draft.date}
                          onChange={(e) => setDraft((d) => ({ ...d, date: e.target.value }))}
                        />
                      </label>

                      <label className="cms-meta-field">
                        <span>Issue no.</span>
                        <input
                          type="text"
                          className="cms-input cms-input-sm"
                          placeholder="Auto"
                          value={draft.issue}
                          onChange={(e) => setDraft((d) => ({ ...d, issue: e.target.value }))}
                        />
                      </label>
                    </motion.div>
                  )}
                </AnimatePresence>

                <textarea
                  ref={bodyRef}
                  className="cms-body-input"
                  placeholder={
                    draft.category === "salt & ink."
                      ? "Drop lines here.\n\nLeave an empty line between stanzas."
                      : "Just start writing.\n\nLeave an empty line for a new paragraph, or start a line with > for a quote."
                  }
                  value={draft.bodyText}
                  onChange={(e) => setDraft((d) => ({ ...d, bodyText: e.target.value }))}
                />
              </motion.div>
            ) : (
              <motion.article
                key="preview"
                className="cms-preview"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              >
                <p className="cms-preview-meta">
                  <span>{draft.category}</span>
                  <span>·</span>
                  <span>{draft.date || "Today"}</span>
                  <span>·</span>
                  <span>~{estMins} min</span>
                </p>
                <h1 className="cms-preview-title">{draft.title || "Untitled"}</h1>
                {draft.excerpt && <p className="cms-preview-excerpt">{draft.excerpt}</p>}
                <div className="cms-preview-body">
                  {previewParagraphs.length === 0 ? (
                    <p className="cms-empty-note">Nothing written yet.</p>
                  ) : (
                    previewParagraphs.map((para, idx) =>
                      para.startsWith("> ") ? (
                        <blockquote key={idx}>{para.slice(2)}</blockquote>
                      ) : (
                        <p key={idx}>{para}</p>
                      )
                    )
                  )}
                </div>
              </motion.article>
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
          </footer>
        </main>
      </div>
    </div>
  );
}
