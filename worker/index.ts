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
}

const THIRTY_MINUTES_MS = 30 * 60 * 1000;
const ANCHOR_SLOT = Math.floor(Date.UTC(2026, 0, 1) / THIRTY_MINUTES_MS);
const MAX_POST_BYTES = 512;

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
const recentVisitors = new Map<string, number>();

let memoryVisitors = 0;
const memoryReactions: Record<string, Record<string, number>> = {};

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

async function readBoundedJson<T>(request: Request): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  const contentLength = Number(request.headers.get("Content-Length") || 0);
  if (contentLength > MAX_POST_BYTES) {
    return { ok: false, status: 413, error: "Payload too large." };
  }
  const text = await request.text();
  if (text.length > MAX_POST_BYTES) {
    return { ok: false, status: 413, error: "Payload too large." };
  }
  try {
    return { ok: true, data: JSON.parse(text) as T };
  } catch {
    return { ok: false, status: 400, error: "Invalid JSON." };
  }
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
      return jsonResponse({ error: "Not found." }, 404);
    }

    return env.ASSETS.fetch(request);
  }
};
