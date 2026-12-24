import { DateTime } from "luxon";

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = unknown>(): Promise<T | null>;
  all<T = unknown>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<T[]>;
}

let schemaInitPromise: Promise<void> | null = null;

function ensureSchema(db: D1Database): Promise<void> {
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
          "CREATE TABLE IF NOT EXISTS posts (id TEXT PRIMARY KEY, issue TEXT NOT NULL DEFAULT 'No. 01', category TEXT NOT NULL, date TEXT NOT NULL, read_time TEXT NOT NULL DEFAULT '3 min', title TEXT NOT NULL, excerpt TEXT NOT NULL DEFAULT '', body_json TEXT NOT NULL, published INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL)"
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

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  DB?: D1Database;
  ADMIN_TOKEN?: string;
}

const THIRTY_MINUTES_MS = 30 * 60 * 1000;
const ANCHOR_SLOT = Math.floor(Date.UTC(2026, 0, 1) / THIRTY_MINUTES_MS);
const MAX_POST_BYTES = 512;
const MAX_CMS_POST_BYTES = 65_536;

const VALID_CATEGORIES = new Set([
  "salt & ink.",
  "salt & silence.",
  "salt & curiosity.",
  "salt & elsewhere.",
  "salt & static."
]);

interface DbPostRow {
  id: string;
  issue: string;
  category: string;
  date: string;
  read_time: string;
  title: string;
  excerpt: string;
  body_json: string;
  published: number;
  created_at: number;
}

type Season = "spring" | "summer" | "autumn" | "winter";

const SOUTHERN_PREFIXES = [
  "Australia/",
  "Antarctica/",
  "Pacific/Auckland",
  "Pacific/Chatham",
  "America/Argentina/",
  "America/Santiago",
  "America/Sao_Paulo",
  "America/Montevideo",
  "Africa/Johannesburg"
];

const VALID_REACTIONS = new Set(["heart", "coffee", "spark", "smile"]);

// ============================================================================
// In-Isolate Sliding-Window Rate Limiter & Visitor Deduplication
// Prevents spam floods and runaway D1 writes (pair with Cloudflare WAF rules)
// ============================================================================
const RATE_WINDOW_MS = 60_000;
const VISITOR_DEDUPE_MS = 30 * 60 * 1000;

const apiRateMap = new Map<string, { count: number; resetAt: number }>();
const reactionRateMap = new Map<string, { count: number; resetAt: number }>();
const adminFailRateMap = new Map<string, { count: number; resetAt: number }>();
const recentVisitors = new Map<string, number>();

let memoryVisitors = 0;
const memoryReactions: Record<string, Record<string, number>> = {};
const memoryPosts = new Map<string, DbPostRow>();

function getClientKey(request: Request): string {
  return request.headers.get("CF-Connecting-IP") || request.headers.get("X-Forwarded-For") || "anon";
}

function checkRateLimit(
  map: Map<string, { count: number; resetAt: number }>,
  key: string,
  limit: number,
  windowMs: number
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  if (map.size > 4000) {
    for (const [k, v] of map) {
      if (now > v.resetAt) map.delete(k);
    }
  }
  const entry = map.get(key);
  if (!entry || now > entry.resetAt) {
    map.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= limit) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
  }
  entry.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

function isSameOriginPost(request: Request, url: URL): boolean {
  const origin = request.headers.get("Origin");
  if (!origin) return true; // allow same-origin requests without Origin header
  try {
    return new URL(origin).host === url.host;
  } catch {
    return false;
  }
}

async function readBoundedJson<T>(
  request: Request,
  maxBytes = MAX_POST_BYTES
): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  const contentLength = Number(request.headers.get("Content-Length") || 0);
  if (contentLength > maxBytes) {
    return { ok: false, status: 413, error: "Payload too large." };
  }
  const text = await request.text();
  if (text.length > maxBytes) {
    return { ok: false, status: 413, error: "Payload too large." };
  }
  try {
    return { ok: true, data: JSON.parse(text) as T };
  } catch {
    return { ok: false, status: 400, error: "Invalid JSON." };
  }
}

function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  const len = Math.max(ab.length, bb.length);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < len; i++) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

function slugifyTitle(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return base || `post-${Date.now().toString(36)}`;
}

function estimateReadTime(paragraphs: string[]): string {
  const words = paragraphs
    .join(" ")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  const mins = Math.max(1, Math.round(words / 200));
  return `${mins} min`;
}

function formatTodayDate(): string {
  return DateTime.utc().toFormat("LLL d, yyyy");
}

function rowToPost(row: DbPostRow) {
  let body: string[] = [];
  try {
    const parsed = JSON.parse(row.body_json);
    if (Array.isArray(parsed)) body = parsed.map((p) => String(p));
  } catch {
    body = [];
  }
  return {
    id: row.id,
    issue: row.issue,
    category: row.category,
    date: row.date,
    readTime: row.read_time,
    title: row.title,
    excerpt: row.excerpt,
    body,
    published: row.published === 1,
    createdAt: row.created_at
  };
}

function parseBodyParagraphs(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((s) => String(s).trim()).filter(Boolean).slice(0, 200);
  }
  return String(raw ?? "")
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .slice(0, 200);
}

function checkAdminAuth(request: Request, env: Env, clientIp: string): Response | null {
  const expected = env.ADMIN_TOKEN?.trim();
  if (!expected) {
    return jsonResponse(
      {
        error:
          "ADMIN_TOKEN secret is not set yet. In Cloudflare Dashboard → salt-and-pixels → Settings → Variables and Secrets, add a Secret named ADMIN_TOKEN.",
        needsSetup: true
      },
      503
    );
  }

  const failEntry = adminFailRateMap.get(clientIp);
  if (failEntry && Date.now() <= failEntry.resetAt && failEntry.count >= 10) {
    const retryAfterSec = Math.max(1, Math.ceil((failEntry.resetAt - Date.now()) / 1000));
    return jsonResponse(
      { error: "Too many failed unlock attempts. Try again in a few minutes." },
      429,
      { "Retry-After": String(retryAfterSec) }
    );
  }

  const header = request.headers.get("Authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token || !timingSafeEqual(token, expected)) {
    checkRateLimit(adminFailRateMap, clientIp, 10, 15 * 60_000);
    return jsonResponse({ error: "Wrong passphrase." }, 401);
  }

  adminFailRateMap.delete(clientIp);
  return null;
}

function computeSeason(dt: DateTime, tz: string): Season {
  const isSouthern = SOUTHERN_PREFIXES.some((p) => tz.startsWith(p));
  const doy = dt.ordinal;
  const northern: Season =
    doy >= 79 && doy < 172
      ? "spring"
      : doy >= 172 && doy < 265
        ? "summer"
        : doy >= 265 && doy < 355
          ? "autumn"
          : "winter";

  if (!isSouthern) return northern;
  const flip: Record<Season, Season> = {
    spring: "autumn",
    summer: "winter",
    autumn: "spring",
    winter: "summer"
  };
  return flip[northern];
}

function computeDaylight(hour: number): "morning" | "afternoon" | "evening" | "night" {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 17) return "afternoon";
  if (hour >= 17 && hour < 20) return "evening";
  return "night";
}

function computeGreeting(hour: number): string {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 17) return "afternoon";
  if (hour >= 17 && hour < 20) return "evening";
  return "late night";
}

function jsonResponse(
  data: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      ...extraHeaders
    }
  });
}

async function handleServerTime(request: Request, url: URL): Promise<Response> {
  if (request.method !== "GET") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  let tz = "UTC";
  const requested = url.searchParams.get("tz");
  if (requested && requested.length <= 64 && DateTime.now().setZone(requested).isValid) {
    tz = requested;
  }

  const serverNow = Date.now();
  const currentSlot = Math.floor(serverNow / THIRTY_MINUTES_MS);
  const slotOffset = currentSlot - ANCHOR_SLOT;
  const nextChangeInMs = THIRTY_MINUTES_MS - (serverNow % THIRTY_MINUTES_MS);

  const zoned = DateTime.fromMillis(serverNow, { zone: tz });
  const daylight = computeDaylight(zoned.hour);

  // Edge-cacheable for 60s per timezone to minimize Worker CPU & origin load
  return jsonResponse(
    {
      serverNow,
      slot: slotOffset,
      nextChangeInMs,
      timeZone: tz,
      hour: zoned.hour,
      month: zoned.month,
      daylight,
      isNight: daylight === "night",
      season: computeSeason(zoned, tz),
      greeting: computeGreeting(zoned.hour)
    },
    200,
    { "Cache-Control": "public, max-age=60, s-maxage=60" }
  );
}

async function handleVisitors(request: Request, url: URL, env: Env, clientIp: string): Promise<Response> {
  if (env.DB) await ensureSchema(env.DB);

  if (request.method === "POST") {
    if (!isSameOriginPost(request, url)) {
      return jsonResponse({ error: "Forbidden." }, 403);
    }

    const now = Date.now();
    if (recentVisitors.size > 4000) {
      for (const [k, ts] of recentVisitors) {
        if (now - ts > VISITOR_DEDUPE_MS) recentVisitors.delete(k);
      }
    }

    const lastSeen = recentVisitors.get(clientIp) ?? 0;
    const isNewVisit = now - lastSeen > VISITOR_DEDUPE_MS;

    if (isNewVisit) {
      recentVisitors.set(clientIp, now);
      if (env.DB) {
        await env.DB.prepare(
          "INSERT INTO meta (key, value) VALUES ('visitors', '1') ON CONFLICT(key) DO UPDATE SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT)"
        ).run();
      } else {
        memoryVisitors += 1;
      }
    }
  } else if (request.method !== "GET") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  if (env.DB) {
    const row = await env.DB.prepare("SELECT value FROM meta WHERE key = 'visitors'").first<{
      value: string;
    }>();
    return jsonResponse({ count: Number(row?.value ?? 0) });
  }
  return jsonResponse({ count: memoryVisitors });
}

async function handleReactions(request: Request, url: URL, env: Env, clientIp: string): Promise<Response> {
  if (env.DB) await ensureSchema(env.DB);

  if (request.method === "GET") {
    const id = (url.searchParams.get("id") || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
    if (!id) return jsonResponse({ counts: {} });

    if (env.DB) {
      const { results } = await env.DB.prepare(
        "SELECT key, count FROM reactions WHERE post_id = ?"
      )
        .bind(id)
        .all<{ key: string; count: number }>();
      const counts: Record<string, number> = {};
      for (const r of results) counts[r.key] = r.count;
      return jsonResponse({ id, counts }, 200, { "Cache-Control": "public, max-age=5, s-maxage=10" });
    }

    return jsonResponse({ id, counts: memoryReactions[id] || {} }, 200, {
      "Cache-Control": "public, max-age=5, s-maxage=10"
    });
  }

  if (request.method === "POST") {
    if (!isSameOriginPost(request, url)) {
      return jsonResponse({ error: "Forbidden." }, 403);
    }

    // Strict per-IP reaction rate limit (20 reactions/min)
    const rxLimit = checkRateLimit(reactionRateMap, clientIp, 20, RATE_WINDOW_MS);
    if (!rxLimit.allowed) {
      return jsonResponse(
        { error: "Too many reactions. Slow down a bit." },
        429,
        { "Retry-After": String(rxLimit.retryAfterSec) }
      );
    }

    const parsed = await readBoundedJson<{ id?: string; key?: string; delta?: number }>(request);
    if (!parsed.ok) {
      return jsonResponse({ error: parsed.error }, parsed.status);
    }

    const id = String(parsed.data?.id || "")
      .replace(/[^a-zA-Z0-9_-]/g, "")
      .slice(0, 64);
    const key = String(parsed.data?.key || "");
    const delta = parsed.data?.delta === -1 ? -1 : 1;

    if (!id || !VALID_REACTIONS.has(key)) {
      return jsonResponse({ error: "Invalid reaction." }, 400);
    }

    if (env.DB) {
      await env.DB.prepare(
        "INSERT INTO reactions (post_id, key, count) VALUES (?, ?, MAX(0, ?)) ON CONFLICT(post_id, key) DO UPDATE SET count = MAX(0, count + ?)"
      )
        .bind(id, key, delta, delta)
        .run();
      const { results } = await env.DB.prepare(
        "SELECT key, count FROM reactions WHERE post_id = ?"
      )
        .bind(id)
        .all<{ key: string; count: number }>();
      const counts: Record<string, number> = {};
      for (const r of results) counts[r.key] = r.count;
      return jsonResponse({ id, counts });
    }

    const entry = memoryReactions[id] || {};
    entry[key] = Math.max(0, (entry[key] || 0) + delta);
    memoryReactions[id] = entry;
    return jsonResponse({ id, counts: entry });
  }

  return jsonResponse({ error: "Method not allowed." }, 405);
}

async function handlePublicPosts(request: Request, env: Env): Promise<Response> {
  if (request.method !== "GET") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  if (env.DB) {
    await ensureSchema(env.DB);
    const { results } = await env.DB.prepare(
      "SELECT id, issue, category, date, read_time, title, excerpt, body_json, published, created_at FROM posts WHERE published = 1 ORDER BY created_at DESC LIMIT 200"
    ).all<DbPostRow>();
    return jsonResponse(
      { posts: results.map(rowToPost) },
      200,
      { "Cache-Control": "public, max-age=10, s-maxage=15" }
    );
  }

  const posts = Array.from(memoryPosts.values())
    .filter((p) => p.published === 1)
    .sort((a, b) => b.created_at - a.created_at)
    .map(rowToPost);
  return jsonResponse({ posts }, 200, { "Cache-Control": "public, max-age=10, s-maxage=15" });
}

async function handleAdminRoutes(
  request: Request,
  url: URL,
  env: Env,
  clientIp: string
): Promise<Response> {
  const authError = checkAdminAuth(request, env, clientIp);
  if (authError) return authError;

  if (request.method !== "GET" && !isSameOriginPost(request, url)) {
    return jsonResponse({ error: "Forbidden." }, 403);
  }

  if (url.pathname === "/api/admin/verify" && request.method === "POST") {
    return jsonResponse({ ok: true });
  }

  if (env.DB) await ensureSchema(env.DB);

  // GET /api/admin/posts — list all posts including drafts
  if (url.pathname === "/api/admin/posts" && request.method === "GET") {
    if (env.DB) {
      const { results } = await env.DB.prepare(
        "SELECT id, issue, category, date, read_time, title, excerpt, body_json, published, created_at FROM posts ORDER BY created_at DESC LIMIT 300"
      ).all<DbPostRow>();
      return jsonResponse({ posts: results.map(rowToPost) });
    }
    const posts = Array.from(memoryPosts.values())
      .sort((a, b) => b.created_at - a.created_at)
      .map(rowToPost);
    return jsonResponse({ posts });
  }

  // POST /api/admin/posts — create new post
  if (url.pathname === "/api/admin/posts" && request.method === "POST") {
    const parsed = await readBoundedJson<{
      id?: string;
      issue?: string;
      category?: string;
      date?: string;
      readTime?: string;
      title?: string;
      excerpt?: string;
      body?: string[] | string;
      published?: boolean;
    }>(request, MAX_CMS_POST_BYTES);
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);

    const title = String(parsed.data.title || "").trim().slice(0, 180);
    const category = String(parsed.data.category || "").trim();
    const body = parseBodyParagraphs(parsed.data.body);

    if (!title) return jsonResponse({ error: "Title is required." }, 400);
    if (!VALID_CATEGORIES.has(category)) {
      return jsonResponse({ error: "Pick a valid salt & room." }, 400);
    }
    if (body.length === 0) {
      return jsonResponse({ error: "Write at least one paragraph." }, 400);
    }

    let id = slugifyTitle(parsed.data.id || title);
    const createdAt = Date.now();
    const date = String(parsed.data.date || "").trim().slice(0, 32) || formatTodayDate();
    const readTime = String(parsed.data.readTime || "").trim().slice(0, 20) || estimateReadTime(body);
    const excerpt =
      String(parsed.data.excerpt || "").trim().slice(0, 320) ||
      body[0].replace(/^>\s*/, "").slice(0, 160);
    const published = parsed.data.published === false ? 0 : 1;

    let issue = String(parsed.data.issue || "").trim().slice(0, 24);
    if (env.DB) {
      if (!issue) {
        const countRow = await env.DB.prepare("SELECT COUNT(*) as total FROM posts").first<{
          total: number;
        }>();
        const nextNum = (countRow?.total ?? 0) + 1;
        issue = `No. ${String(nextNum).padStart(2, "0")}`;
      }
      const existing = await env.DB.prepare("SELECT id FROM posts WHERE id = ?")
        .bind(id)
        .first<{ id: string }>();
      if (existing) {
        id = `${id.slice(0, 40)}-${(createdAt % 10000).toString(36)}`;
      }
      await env.DB.prepare(
        "INSERT INTO posts (id, issue, category, date, read_time, title, excerpt, body_json, published, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
      )
        .bind(id, issue, category, date, readTime, title, excerpt, JSON.stringify(body), published, createdAt)
        .run();
      const row = await env.DB.prepare(
        "SELECT id, issue, category, date, read_time, title, excerpt, body_json, published, created_at FROM posts WHERE id = ?"
      )
        .bind(id)
        .first<DbPostRow>();
      return jsonResponse({ post: row ? rowToPost(row) : null }, 201);
    }

    if (!issue) issue = `No. ${String(memoryPosts.size + 1).padStart(2, "0")}`;
    if (memoryPosts.has(id)) id = `${id.slice(0, 40)}-${(createdAt % 10000).toString(36)}`;
    const row: DbPostRow = {
      id,
      issue,
      category,
      date,
      read_time: readTime,
      title,
      excerpt,
      body_json: JSON.stringify(body),
      published,
      created_at: createdAt
    };
    memoryPosts.set(id, row);
    return jsonResponse({ post: rowToPost(row) }, 201);
  }

  // PUT / DELETE /api/admin/posts/:id
  const match = url.pathname.match(/^\/api\/admin\/posts\/([a-zA-Z0-9_-]{1,64})$/);
  if (match) {
    const id = match[1];

    if (request.method === "PUT") {
      const parsed = await readBoundedJson<{
        issue?: string;
        category?: string;
        date?: string;
        readTime?: string;
        title?: string;
        excerpt?: string;
        body?: string[] | string;
        published?: boolean;
      }>(request, MAX_CMS_POST_BYTES);
      if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);

      const title = String(parsed.data.title || "").trim().slice(0, 180);
      const category = String(parsed.data.category || "").trim();
      const body = parseBodyParagraphs(parsed.data.body);

      if (!title) return jsonResponse({ error: "Title is required." }, 400);
      if (!VALID_CATEGORIES.has(category)) {
        return jsonResponse({ error: "Pick a valid salt & room." }, 400);
      }
      if (body.length === 0) {
        return jsonResponse({ error: "Write at least one paragraph." }, 400);
      }

      const date = String(parsed.data.date || "").trim().slice(0, 32) || formatTodayDate();
      const readTime = String(parsed.data.readTime || "").trim().slice(0, 20) || estimateReadTime(body);
      const excerpt =
        String(parsed.data.excerpt || "").trim().slice(0, 320) ||
        body[0].replace(/^>\s*/, "").slice(0, 160);
      const issue = String(parsed.data.issue || "").trim().slice(0, 24) || "No. 01";
      const published = parsed.data.published === false ? 0 : 1;

      if (env.DB) {
        await env.DB.prepare(
          "UPDATE posts SET issue = ?, category = ?, date = ?, read_time = ?, title = ?, excerpt = ?, body_json = ?, published = ? WHERE id = ?"
        )
          .bind(issue, category, date, readTime, title, excerpt, JSON.stringify(body), published, id)
          .run();
        const row = await env.DB.prepare(
          "SELECT id, issue, category, date, read_time, title, excerpt, body_json, published, created_at FROM posts WHERE id = ?"
        )
          .bind(id)
          .first<DbPostRow>();
        if (!row) return jsonResponse({ error: "Post not found." }, 404);
        return jsonResponse({ post: rowToPost(row) });
      }

      const prev = memoryPosts.get(id);
      if (!prev) return jsonResponse({ error: "Post not found." }, 404);
      const updated: DbPostRow = {
        ...prev,
        issue,
        category,
        date,
        read_time: readTime,
        title,
        excerpt,
        body_json: JSON.stringify(body),
        published
      };
      memoryPosts.set(id, updated);
      return jsonResponse({ post: rowToPost(updated) });
    }

    if (request.method === "DELETE") {
      if (env.DB) {
        await env.DB.batch([
          env.DB.prepare("DELETE FROM posts WHERE id = ?").bind(id),
          env.DB.prepare("DELETE FROM reactions WHERE post_id = ?").bind(id)
        ]);
        return jsonResponse({ deleted: id });
      }
      memoryPosts.delete(id);
      return jsonResponse({ deleted: id });
    }
  }

  return jsonResponse({ error: "Not found." }, 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.startsWith("/api/")) {
      const clientIp = getClientKey(request);

      // Global per-IP API burst protection (60 API requests/min)
      const globalLimit = checkRateLimit(apiRateMap, clientIp, 60, RATE_WINDOW_MS);
      if (!globalLimit.allowed) {
        return jsonResponse(
          { error: "Rate limit exceeded." },
          429,
          { "Retry-After": String(globalLimit.retryAfterSec) }
        );
      }

      if (url.pathname === "/api/server-time") {
        return handleServerTime(request, url);
      }
      if (url.pathname === "/api/visitors") {
        return handleVisitors(request, url, env, clientIp);
      }
      if (url.pathname === "/api/reactions") {
        return handleReactions(request, url, env, clientIp);
      }
      if (url.pathname === "/api/posts") {
        return handlePublicPosts(request, env);
      }
      if (url.pathname.startsWith("/api/admin/")) {
        return handleAdminRoutes(request, url, env, clientIp);
      }
      return jsonResponse({ error: "Not found." }, 404);
    }

    return env.ASSETS.fetch(request);
  }
};
