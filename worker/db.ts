import { DateTime } from "luxon";
import {
  memoryPosts,
  type D1Database,
  type DbPostRow,
  type Env,
  type StoredChapter
} from "./types";
import { sanitizeDbText } from "./security";

let schemaInitPromise: Promise<void> | null = null;

export function ensureSchema(db: D1Database): Promise<void> {
  if (!schemaInitPromise) {
    schemaInitPromise = db
      .batch([
        db.prepare(
          "CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)"
        ),
        db.prepare(
          "CREATE TABLE IF NOT EXISTS reactions (post_id TEXT NOT NULL, key TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (post_id, key))"
        ),
        db.prepare(
          "CREATE TABLE IF NOT EXISTS posts (id TEXT PRIMARY KEY, issue TEXT NOT NULL DEFAULT 'No. 01', category TEXT NOT NULL, date TEXT NOT NULL, read_time TEXT NOT NULL DEFAULT '3 min', title TEXT NOT NULL, excerpt TEXT NOT NULL DEFAULT '', body_json TEXT NOT NULL, chapters_json TEXT NOT NULL DEFAULT '[]', published INTEGER NOT NULL DEFAULT 1, nsfw INTEGER NOT NULL DEFAULT 0, cover_image TEXT NOT NULL DEFAULT '', layout TEXT NOT NULL DEFAULT 'classic', created_at INTEGER NOT NULL)"
        ),
        db.prepare(
          "CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY, sender TEXT NOT NULL DEFAULT '', text TEXT NOT NULL, read INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)"
        ),
        db.prepare(
          "CREATE TABLE IF NOT EXISTS jukebox (id TEXT PRIMARY KEY, provider TEXT NOT NULL, track_id TEXT NOT NULL, url TEXT NOT NULL, title TEXT NOT NULL, artist TEXT NOT NULL DEFAULT '', thumb TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', day_key TEXT NOT NULL, ip_hash TEXT NOT NULL, created_at INTEGER NOT NULL)"
        ),
        db.prepare(
          "CREATE TABLE IF NOT EXISTS media (id TEXT PRIMARY KEY, mime TEXT NOT NULL, data_b64 TEXT NOT NULL, size INTEGER NOT NULL, created_at INTEGER NOT NULL)"
        ),
        db.prepare(
          "CREATE TABLE IF NOT EXISTS visitors_daily (day_key TEXT NOT NULL, ip_hash TEXT NOT NULL, PRIMARY KEY (day_key, ip_hash))"
        ),
        db.prepare(
          "CREATE INDEX IF NOT EXISTS idx_posts_pub_created ON posts(published, created_at DESC)"
        ),
        db.prepare(
          "CREATE INDEX IF NOT EXISTS idx_jukebox_day_created ON jukebox(day_key, created_at DESC)"
        ),
        db.prepare(
          "CREATE INDEX IF NOT EXISTS idx_jukebox_day_ip ON jukebox(day_key, ip_hash)"
        ),
        db.prepare(
          "CREATE INDEX IF NOT EXISTS idx_jukebox_provider_track ON jukebox(provider, track_id)"
        ),
        db.prepare(
          "CREATE INDEX IF NOT EXISTS idx_messages_created ON messages(created_at DESC)"
        )
      ])
      .then(() => undefined)
      .catch((err) => {
        schemaInitPromise = null;
        throw err;
      });
  }
  return schemaInitPromise;
}


export function sanitizeChapters(raw: unknown): StoredChapter[] {
  if (!Array.isArray(raw)) return [];
  const out: StoredChapter[] = [];
  for (let i = 0; i < Math.min(raw.length, 40); i++) {
    const item = raw[i] as Record<string, unknown> | null;
    if (!item || typeof item !== "object") continue;
    const title = String(item.title || "").trim().slice(0, 140) || `Chapter ${i + 1}`;
    const body = parseBodyParagraphs(item.body)
      .map((p) => p.replace(/!\[[^\]]*\]\((?:\/api\/media\/[^)]*|data:[^)]*)\)/gi, "").trim())
      .filter(Boolean);
    if (body.length === 0) continue;
    const id =
      String(item.id || "")
        .trim()
        .replace(/[^a-zA-Z0-9_-]/g, "")
        .slice(0, 48) || `ch-${i + 1}`;
    out.push({
      id,
      title,
      body,
      published: item.published !== false
    });
  }
  return out;
}

export function sanitizeCoverImageUrl(raw: unknown): string {
  const s = String(raw ?? "").trim().slice(0, 600);
  if (!s) return "";
  if (s.startsWith("/frames/") && /^\/frames\/[a-zA-Z0-9._-]+$/.test(s)) return s;
  if (/^https:\/\/[^\s"'<>]+$/i.test(s) && !s.includes("/api/media/")) return s;
  return "";
}

export function sanitizeArticleLayout(raw: unknown): "classic" | "split" | "bottom" | "centered" {
  const s = String(raw ?? "").trim().toLowerCase();
  if (s === "split" || s === "bottom" || s === "centered") return s;
  return "classic";
}


export function slugifyTitle(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return base || `post-${Date.now().toString(36)}`;
}

export function estimateReadTime(paragraphs: string[]): string {
  const words = paragraphs
    .join(" ")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  const mins = Math.max(1, Math.round(words / 200));
  return `${mins} min`;
}

export function formatTodayDate(): string {
  return DateTime.utc().toFormat("LLL d, yyyy");
}

export function rowToPost(row: DbPostRow, includeDraftChapters = false) {
  let body: string[] = [];
  try {
    const parsed = JSON.parse(row.body_json);
    if (Array.isArray(parsed)) body = parsed.map((p) => String(p));
  } catch {
    body = [];
  }
  let chapters: StoredChapter[] = [];
  try {
    if (row.chapters_json) {
      const parsedCh = JSON.parse(row.chapters_json);
      if (Array.isArray(parsedCh)) {
        chapters = sanitizeChapters(parsedCh);
      }
    }
  } catch {
    chapters = [];
  }
  const visibleChapters = includeDraftChapters
    ? chapters
    : chapters.filter((c) => c.published !== false);

  return {
    id: row.id,
    issue: row.issue,
    category: row.category,
    date: row.date,
    readTime: row.read_time,
    title: row.title,
    excerpt: row.excerpt,
    body,
    ...(visibleChapters.length > 0 ? { chapters: visibleChapters } : {}),
    published: row.published === 1,
    nsfw: row.nsfw === 1,
    coverImage: sanitizeCoverImageUrl(row.cover_image),
    layout: sanitizeArticleLayout(row.layout),
    createdAt: row.created_at
  };
}

export function parseBodyParagraphs(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((s) => String(s).trim()).filter(Boolean).slice(0, 200);
  }
  const lines = String(raw ?? "").replace(/\r\n/g, "\n").split("\n");
  const blocks: string[] = [];
  let buf: string[] = [];
  let inFence = false;
  const flush = () => {
    const joined = buf.join("\n").trim();
    if (joined) blocks.push(joined);
    buf = [];
  };
  for (const line of lines) {
    if (line.trim().startsWith("```")) {
      if (!inFence) {
        flush();
        inFence = true;
        buf.push(line);
      } else {
        buf.push(line);
        flush();
        inFence = false;
      }
      continue;
    }
    if (inFence) buf.push(line);
    else if (line.trim() === "") flush();
    else buf.push(line);
  }
  flush();
  return blocks.slice(0, 200);
}


let publishedPostsCache: { posts: ReturnType<typeof rowToPost>[]; expiresAt: number } | null = null;

export async function loadPublishedPosts(env: Env) {
  if (publishedPostsCache && Date.now() < publishedPostsCache.expiresAt) {
    return publishedPostsCache.posts;
  }
  if (env.DB) {
    await ensureSchema(env.DB);
    const { results } = await env.DB.prepare(
      "SELECT id, issue, category, date, read_time, title, excerpt, body_json, chapters_json, published, nsfw, cover_image, layout, created_at FROM posts WHERE published = 1 ORDER BY created_at DESC LIMIT 200"
    ).all<DbPostRow>();
    const posts = results.map((r) => rowToPost(r));
    publishedPostsCache = { posts, expiresAt: Date.now() + 30_000 };
    return posts;
  }
  return Array.from(memoryPosts.values())
    .filter((p) => p.published === 1)
    .sort((a, b) => b.created_at - a.created_at)
    .map((r) => rowToPost(r));
}

// Allow legitimate search engines, Google Search Console tools & social previews

export function invalidatePublishedPostsCache(): void {
  publishedPostsCache = null;
}
