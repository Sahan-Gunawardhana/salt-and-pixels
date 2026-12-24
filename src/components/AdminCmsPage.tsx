import { useEffect, useMemo, useState } from "react";
import { CATEGORY_TILES, type Category, type Essay } from "../data/essays";
import { ArrowIcon, CategoryIcon, DayNightIcon, SunIcon } from "./SilkyIcons";

const SESSION_KEY = "salt-pixels-desk-token";

interface AdminCmsPageProps {
  isNight: boolean;
  onToggleNight: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onBackHome: () => void;
  onPostsChanged: () => void;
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
  const [unlocked, setUnlocked] = useState(false);
  const [passInput, setPassInput] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [checkingAuth, setCheckingAuth] = useState(Boolean(token));

  const [posts, setPosts] = useState<Essay[]>([]);
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [filterCat, setFilterCat] = useState<"All" | Category>("All");
  const [draft, setDraft] = useState<DraftForm>(() => emptyDraft());
  const [mode, setMode] = useState<"write" | "preview">("write");
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const showStatus = (kind: "ok" | "err", text: string) => {
    setStatusMsg({ kind, text });
    window.setTimeout(() => {
      setStatusMsg((cur) => (cur?.text === text ? null : cur));
    }, 3500);
  };

  const loadAdminPosts = async (authToken: string) => {
    setLoadingPosts(true);
    try {
      const res = await fetch("/api/admin/posts", {
        headers: { Authorization: `Bearer ${authToken}` },
        cache: "no-store"
      });
      if (res.status === 401 || res.status === 503) {
        const data = (await res.json().catch(() => ({}))) as { error?: string; needsSetup?: boolean };
        setUnlocked(false);
        setToken("");
        try {
          sessionStorage.removeItem(SESSION_KEY);
        } catch {
          // ignore
        }
        setAuthError(data.error || "Session expired.");
        setNeedsSetup(Boolean(data.needsSetup));
        return false;
      }
      if (!res.ok) throw new Error("Failed to load posts");
      const data = (await res.json()) as { posts?: Essay[] };
      setPosts(Array.isArray(data.posts) ? data.posts : []);
      setUnlocked(true);
      setAuthError(null);
      setNeedsSetup(false);
      return true;
    } catch {
      setAuthError("Could not reach the server.");
      return false;
    } finally {
      setLoadingPosts(false);
      setCheckingAuth(false);
    }
  };

  // Auto-verify if a session token is already present
  useEffect(() => {
    if (token) {
      loadAdminPosts(token);
    } else {
      setCheckingAuth(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = passInput.trim();
    if (!trimmed) return;
    setCheckingAuth(true);
    setAuthError(null);
    setNeedsSetup(false);

    try {
      const res = await fetch("/api/admin/verify", {
        method: "POST",
        headers: { Authorization: `Bearer ${trimmed}` }
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string; needsSetup?: boolean };
        setAuthError(data.error || "Wrong passphrase.");
        setNeedsSetup(Boolean(data.needsSetup));
        setCheckingAuth(false);
        return;
      }
      try {
        sessionStorage.setItem(SESSION_KEY, trimmed);
      } catch {
        // ignore
      }
      setToken(trimmed);
      setPassInput("");
      await loadAdminPosts(trimmed);
    } catch {
      setAuthError("Could not reach the server.");
      setCheckingAuth(false);
    }
  };

  const handleLock = () => {
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // ignore
    }
    setToken("");
    setUnlocked(false);
    setPosts([]);
    setDraft(emptyDraft());
  };

  const handleSelectPost = (post: Essay) => {
    setDraft(essayToDraft(post));
    setConfirmDelete(false);
    setMode("write");
  };

  const handleNewPost = () => {
    setDraft(emptyDraft(filterCat === "All" ? "salt & silence." : filterCat));
    setConfirmDelete(false);
    setMode("write");
  };

  const handleSave = async (publishNow: boolean) => {
    if (!draft.title.trim()) {
      showStatus("err", "Add a title first.");
      return;
    }
    const paragraphs = draft.bodyText
      .replace(/\r\n/g, "\n")
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (paragraphs.length === 0) {
      showStatus("err", "Write at least one paragraph before saving.");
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
        showStatus("err", data.error || "Could not save post.");
        return;
      }

      const saved = data.post;
      setPosts((prev) => {
        const exists = prev.some((p) => p.id === saved.id);
        return exists ? prev.map((p) => (p.id === saved.id ? saved : p)) : [saved, ...prev];
      });
      setDraft(essayToDraft(saved));
      onPostsChanged();
      showStatus(
        "ok",
        publishNow
          ? isEditing
            ? `Updated "${saved.title}"`
            : `Published to ${saved.category}`
          : "Saved as draft"
      );
    } catch {
      showStatus("err", "Network error while saving.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!draft.id) return;
    if (!confirmDelete) {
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
        showStatus("err", "Could not delete post.");
        return;
      }
      const deletedId = draft.id;
      setPosts((prev) => prev.filter((p) => p.id !== deletedId));
      setDraft(emptyDraft());
      setConfirmDelete(false);
      onPostsChanged();
      showStatus("ok", "Post deleted.");
    } catch {
      showStatus("err", "Network error while deleting.");
    } finally {
      setSaving(false);
    }
  };

  const filteredPosts = useMemo(
    () => (filterCat === "All" ? posts : posts.filter((p) => p.category === filterCat)),
    [posts, filterCat]
  );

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

  if (!unlocked) {
    return (
      <div className="cms-shell cms-shell-locked">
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
          <form className="cms-lock-card" onSubmit={handleUnlock}>
            <span className="cms-kicker">PRIVATE DESK</span>
            <h1 className="cms-lock-title">Unlock salt &amp; pixels</h1>
            <p className="cms-lock-sub">
              Enter your desk passphrase to write, edit, or publish posts directly to Cloudflare D1.
            </p>

            <input
              type="password"
              className="cms-input"
              placeholder="Passphrase"
              value={passInput}
              onChange={(e) => setPassInput(e.target.value)}
              autoFocus
              disabled={checkingAuth}
            />

            {authError && (
              <div className={`cms-alert ${needsSetup ? "cms-alert-info" : "cms-alert-err"}`}>
                <p>{authError}</p>
              </div>
            )}

            <button
              type="submit"
              className="cms-btn cms-btn-primary"
              disabled={checkingAuth || !passInput.trim()}
            >
              {checkingAuth ? "Checking..." : "Unlock desk"}
            </button>
          </form>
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
            <span>View blog</span>
          </button>
          <span className="cms-topbar-tag">desk · D1</span>
        </div>

        <div className="cms-topbar-right">
          {statusMsg && (
            <span className={`cms-toast ${statusMsg.kind === "err" ? "is-err" : "is-ok"}`}>
              {statusMsg.text}
            </span>
          )}
          <button type="button" className="room-control-btn" onClick={onToggleNight}>
            <DayNightIcon size={15} />
            <span>{isNight ? "Night" : "Day"}</span>
          </button>
          <button type="button" className="room-control-btn" onClick={handleLock}>
            Lock
          </button>
        </div>
      </header>

      <div className="cms-layout">
        {/* Left Sidebar — Posts List */}
        <aside className="cms-sidebar">
          <div className="cms-sidebar-head">
            <span className="cms-sidebar-count">
              {posts.length} {posts.length === 1 ? "post" : "posts"}
            </span>
            <button type="button" className="cms-btn cms-btn-primary cms-btn-sm" onClick={handleNewPost}>
              + New post
            </button>
          </div>

          <div className="cms-filter-row" role="tablist" aria-label="Filter posts by room">
            <button
              type="button"
              className={`cms-chip ${filterCat === "All" ? "is-active" : ""}`}
              onClick={() => setFilterCat("All")}
            >
              All
            </button>
            {CATEGORY_TILES.map((tile) => {
              const short = tile.name.replace("salt & ", "").replace(".", "");
              return (
                <button
                  key={tile.name}
                  type="button"
                  className={`cms-chip ${filterCat === tile.name ? "is-active" : ""}`}
                  onClick={() => setFilterCat(tile.name)}
                >
                  {short}
                </button>
              );
            })}
          </div>

          <div className="cms-post-list">
            {loadingPosts ? (
              <p className="cms-empty-note">Loading posts...</p>
            ) : filteredPosts.length === 0 ? (
              <p className="cms-empty-note">
                Nothing here yet. Start writing on the right.
              </p>
            ) : (
              filteredPosts.map((post) => {
                const isSelected = draft.id === post.id;
                return (
                  <button
                    key={post.id}
                    type="button"
                    className={`cms-post-item ${isSelected ? "is-selected" : ""}`}
                    onClick={() => handleSelectPost(post)}
                  >
                    <div className="cms-post-item-top">
                      <span className="cms-post-room">{post.category}</span>
                      <span className={`cms-badge ${post.published === false ? "is-draft" : "is-live"}`}>
                        {post.published === false ? "Draft" : "Live"}
                      </span>
                    </div>
                    <strong className="cms-post-item-title">{post.title}</strong>
                    <span className="cms-post-item-meta">
                      {post.date} · {post.readTime}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Column — Writing & Preview Desk */}
        <main className="cms-editor">
          <div className="cms-editor-bar">
            <div className="cms-room-picker" role="radiogroup" aria-label="Choose room">
              {CATEGORY_TILES.map((tile) => {
                const active = draft.category === tile.name;
                return (
                  <button
                    key={tile.name}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={`cms-room-pill ${active ? "is-active" : ""}`}
                    onClick={() => setDraft((d) => ({ ...d, category: tile.name }))}
                  >
                    <CategoryIcon category={tile.name} size={13} />
                    <span>{tile.name}</span>
                  </button>
                );
              })}
            </div>

            <div className="cms-mode-tabs">
              <button
                type="button"
                className={`cms-mode-btn ${mode === "write" ? "is-active" : ""}`}
                onClick={() => setMode("write")}
              >
                Write
              </button>
              <button
                type="button"
                className={`cms-mode-btn ${mode === "preview" ? "is-active" : ""}`}
                onClick={() => setMode("preview")}
              >
                Preview
              </button>
            </div>
          </div>

          {mode === "write" ? (
            <div className="cms-form">
              <input
                type="text"
                className="cms-title-input"
                placeholder="Give it a title..."
                value={draft.title}
                onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
              />

              <input
                type="text"
                className="cms-excerpt-input"
                placeholder="Short one-line summary (optional — defaults to opening line)"
                value={draft.excerpt}
                onChange={(e) => setDraft((d) => ({ ...d, excerpt: e.target.value }))}
              />

              <textarea
                className="cms-body-input"
                placeholder={
                  draft.category === "salt & ink."
                    ? "Write your poem here.\n\nLeave a blank line between stanzas."
                    : "Start writing...\n\nLeave a blank line between paragraphs.\n\n> Start a paragraph with > for a pull quote."
                }
                value={draft.bodyText}
                onChange={(e) => setDraft((d) => ({ ...d, bodyText: e.target.value }))}
              />

              <div className="cms-meta-row">
                <label className="cms-meta-field">
                  <span>Date (optional)</span>
                  <input
                    type="text"
                    className="cms-input cms-input-sm"
                    placeholder="Auto (today)"
                    value={draft.date}
                    onChange={(e) => setDraft((d) => ({ ...d, date: e.target.value }))}
                  />
                </label>

                <label className="cms-meta-field">
                  <span>Issue no. (optional)</span>
                  <input
                    type="text"
                    className="cms-input cms-input-sm"
                    placeholder="Auto (No. 01)"
                    value={draft.issue}
                    onChange={(e) => setDraft((d) => ({ ...d, issue: e.target.value }))}
                  />
                </label>

                <div className="cms-wordcount">
                  {words} {words === 1 ? "word" : "words"} · ~{estMins} min read
                </div>
              </div>
            </div>
          ) : (
            <article className="cms-preview">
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
            </article>
          )}

          <footer className="cms-actions">
            <div className="cms-actions-left">
              {draft.id && (
                <button
                  type="button"
                  className={`cms-btn cms-btn-danger ${confirmDelete ? "is-armed" : ""}`}
                  onClick={handleDelete}
                  disabled={saving}
                >
                  {confirmDelete ? "Click again to delete" : "Delete"}
                </button>
              )}
            </div>

            <div className="cms-actions-right">
              <button
                type="button"
                className="cms-btn cms-btn-ghost"
                onClick={() => handleSave(false)}
                disabled={saving}
              >
                Save draft
              </button>
              <button
                type="button"
                className="cms-btn cms-btn-primary"
                onClick={() => handleSave(true)}
                disabled={saving}
              >
                {saving
                  ? "Saving..."
                  : draft.id
                    ? draft.published
                      ? "Update live post"
                      : "Publish now"
                    : "Publish"}
              </button>
            </div>
          </footer>
        </main>
      </div>
    </div>
  );
}
