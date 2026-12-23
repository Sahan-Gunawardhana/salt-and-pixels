import { DateTime } from "luxon";

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = unknown>(): Promise<T | null>;
  all<T = unknown>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
}

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  DB?: D1Database;
}

const THIRTY_MINUTES_MS = 30 * 60 * 1000;
const ANCHOR_SLOT = Math.floor(Date.UTC(2026, 0, 1) / THIRTY_MINUTES_MS);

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

// Lightweight isolate-local fallback when D1 is not yet bound
let memoryVisitors = 0;
const memoryReactions: Record<string, Record<string, number>> = {};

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

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

async function handleServerTime(url: URL): Promise<Response> {
  const serverNow = Date.now();
  const currentSlot = Math.floor(serverNow / THIRTY_MINUTES_MS);
  const slotOffset = currentSlot - ANCHOR_SLOT;
  const nextChangeInMs = THIRTY_MINUTES_MS - (serverNow % THIRTY_MINUTES_MS);

  let tz = "UTC";
  const requested = url.searchParams.get("tz");
  if (requested && DateTime.now().setZone(requested).isValid) {
    tz = requested;
  }

  const zoned = DateTime.fromMillis(serverNow, { zone: tz });
  const daylight = computeDaylight(zoned.hour);

  return jsonResponse({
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
  });
}

async function handleVisitors(request: Request, env: Env): Promise<Response> {
  if (env.DB) {
    if (request.method === "POST") {
      await env.DB.prepare(
        "INSERT INTO meta (key, value) VALUES ('visitors', '1') ON CONFLICT(key) DO UPDATE SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT)"
      ).run();
    }
    const row = await env.DB.prepare("SELECT value FROM meta WHERE key = 'visitors'").first<{
      value: string;
    }>();
    return jsonResponse({ count: Number(row?.value ?? 0) });
  }

  if (request.method === "POST") {
    memoryVisitors += 1;
  }
  return jsonResponse({ count: memoryVisitors });
}

async function handleReactions(request: Request, url: URL, env: Env): Promise<Response> {
  if (request.method === "GET") {
    const id = url.searchParams.get("id") || "";
    if (!id) return jsonResponse({ counts: {} });

    if (env.DB) {
      const { results } = await env.DB.prepare(
        "SELECT key, count FROM reactions WHERE post_id = ?"
      )
        .bind(id)
        .all<{ key: string; count: number }>();
      const counts: Record<string, number> = {};
      for (const r of results) counts[r.key] = r.count;
      return jsonResponse({ id, counts });
    }

    return jsonResponse({ id, counts: memoryReactions[id] || {} });
  }

  if (request.method === "POST") {
    try {
      const payload = (await request.json()) as { id?: string; key?: string; delta?: number };
      const id = String(payload?.id || "")
        .replace(/[^a-zA-Z0-9_-]/g, "")
        .slice(0, 64);
      const key = String(payload?.key || "");
      const delta = payload?.delta === -1 ? -1 : 1;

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
    } catch {
      return jsonResponse({ error: "Invalid JSON." }, 400);
    }
  }

  return jsonResponse({ error: "Method not allowed." }, 405);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/server-time") {
      return handleServerTime(url);
    }
    if (url.pathname === "/api/visitors") {
      return handleVisitors(request, env);
    }
    if (url.pathname === "/api/reactions") {
      return handleReactions(request, url, env);
    }

    return env.ASSETS.fetch(request);
  }
};
