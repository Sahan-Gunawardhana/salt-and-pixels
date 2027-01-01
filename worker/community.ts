import { DateTime } from "luxon";
import {
  RegExpMatcher,
  englishDataset,
  englishRecommendedTransformers
} from "obscenity";
import {
  ANCHOR_SLOT,
  MAX_POST_BYTES,
  RATE_WINDOW_MS,
  THIRTY_MINUTES_MS,
  VALID_REACTIONS,
  VISITOR_DEDUPE_MS,
  memoryMessages,
  memoryPosts,
  memoryReactions,
  memoryState,
  recentVisitors,
  type DbPostRow,
  type Env,
  type Season,
  type WeatherKind
} from "./types";
import { ensureSchema, rowToPost } from "./db";
import {
  checkRateLimit,
  contactRateMap,
  isSameOriginPost,
  jsonResponse,
  messageRateMap,
  reactionRateMap,
  readBoundedJson,
  sanitizeDbText
} from "./security";
import { hashDailyIp } from "./jukebox";

const obscenityMatcher = new RegExpMatcher({
  ...englishDataset.build(),
  ...englishRecommendedTransformers
});

const SOUTHERN_PREFIXES = [
  "Australia/",
  "Pacific/Auckland",
  "Pacific/Fiji",
  "America/Argentina",
  "America/Sao_Paulo",
  "America/Santiago",
  "Africa/Johannesburg",
  "Antarctica/"
];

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



const weatherGridCache = new Map<string, { weather: WeatherKind; expiresAt: number }>();

function mapWmoToWeather(code: number): WeatherKind {
  if (code >= 95) return "storm";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
  if (code === 45 || code === 48) return "fog";
  if (code === 2 || code === 3) return "cloudy";
  return "clear";
}

// Ephemeral coarse IP-based weather check (rounded to ~25km grid, never stored or logged)
async function lookupCoarseWeather(request: Request): Promise<WeatherKind> {
  const cf = (request as Request & { cf?: { latitude?: string; longitude?: string } }).cf;
  const latNum = Number(cf?.latitude);
  const lonNum = Number(cf?.longitude);
  if (!Number.isFinite(latNum) || !Number.isFinite(lonNum)) return "clear";

  const rLat = Math.round(latNum * 4) / 4;
  const rLon = Math.round(lonNum * 4) / 4;
  const key = `${rLat},${rLon}`;
  const now = Date.now();
  const cached = weatherGridCache.get(key);
  if (cached && now < cached.expiresAt) return cached.weather;

  try {
    const res = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${rLat}&longitude=${rLon}&current=weather_code`
    );
    if (!res.ok) return "clear";
    const data = (await res.json()) as { current?: { weather_code?: number } };
    const weather = mapWmoToWeather(Number(data.current?.weather_code ?? 0));
    if (weatherGridCache.size > 500) weatherGridCache.clear();
    weatherGridCache.set(key, { weather, expiresAt: now + 20 * 60_000 });
    return weather;
  } catch {
    return "clear";
  }
}

export async function handleServerTime(request: Request, url: URL): Promise<Response> {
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
  const weather = await lookupCoarseWeather(request);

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
      greeting: computeGreeting(zoned.hour),
      weather
    },
    200,
    { "Cache-Control": "private, max-age=300" }
  );
}

const NON_HUMAN_VISITOR_RE =
  /(bot|crawl|spider|slurp|headless|lighthouse|pagespeed|cloudflare|whatsapp|pinterest|facebook|twitter|telegram|discord|slack|preview|googleother|inspectiontool|apis-google|mediapartners|bingpreview|duckduck|applebot|yandex|baidu|ahrefs|semrush|curl|wget|python|go-http|node-fetch|undici)/i;

export async function handleVisitors(request: Request, url: URL, env: Env, clientIp: string): Promise<Response> {
  if (env.DB) await ensureSchema(env.DB);

  if (request.method === "POST") {
    if (!isSameOriginPost(request, url)) {
      return jsonResponse({ error: "Forbidden." }, 403);
    }

    // Never block search/preview bots — just return 200 OK without incrementing the human count
    const ua = request.headers.get("User-Agent") || "";
    const fetchSite = (request.headers.get("Sec-Fetch-Site") || "").toLowerCase();
    const hasBrowserFetchHeader = fetchSite === "same-origin";
    const isBot = !ua || NON_HUMAN_VISITOR_RE.test(ua) || !hasBrowserFetchHeader;

    if (!isBot) {
      const dayKey = new Date().toISOString().slice(0, 10);
      const ipHash = await hashDailyIp(clientIp, dayKey);

      if (env.DB) {
        const insertRes = await env.DB.prepare(
          "INSERT OR IGNORE INTO visitors_daily (day_key, ip_hash) VALUES (?, ?)"
        )
          .bind(dayKey, ipHash)
          .run();

        if ((insertRes.meta?.changes ?? 0) > 0) {
          await env.DB.prepare(
            "INSERT INTO meta (key, value) VALUES ('visitors', '1') ON CONFLICT(key) DO UPDATE SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT)"
          ).run();

          // Keep visitors_daily tiny: prune entries older than 2 days
          const cutoff = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
          env.DB.prepare("DELETE FROM visitors_daily WHERE day_key < ?")
            .bind(cutoff)
            .run()
            .catch(() => {});
        }
      } else {
        const now = Date.now();
        const lastSeen = recentVisitors.get(ipHash) ?? 0;
        if (now - lastSeen > 24 * 60 * 60 * 1000) {
          recentVisitors.set(ipHash, now);
          memoryState.visitors += 1;
        }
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
  return jsonResponse({ count: memoryState.visitors });
}

export async function handleReactions(request: Request, url: URL, env: Env, clientIp: string): Promise<Response> {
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

const BLOCKED_LINK_HOSTS = new Set([
  "bit.ly",
  "tinyurl.com",
  "t.co",
  "goo.gl",
  "rb.gy",
  "is.gd",
  "cutt.ly",
  "shorturl.at",
  "ow.ly",
  "buff.ly",
  "grabify.link",
  "iplogger.org",
  "iplogger.com",
  "2no.co",
  "blasze.tk",
  "ps3cfw.com",
  "yip.su",
  "ezstat.ru",
  "02ip.ru"
]);

const RISKY_LINK_TLDS = new Set([
  "tk",
  "ml",
  "ga",
  "cf",
  "gq",
  "zip",
  "mov",
  "exe",
  "top",
  "click",
  "work",
  "ru",
  "su",
  "xyz"
]);

const MALWARE_EXT_RE =
  /\.(exe|msi|bat|cmd|scr|apk|dmg|pkg|sh|ps1|vbs|jar|zip|rar|7z|iso|lnk|dll|com|pif|hta)(\?|#|$)/i;
const DANGEROUS_SCHEME_RE = /\b(javascript|data|vbscript|file|blob):/i;
const URL_IN_NOTE_RE = /https?:\/\/[^\s<>"')]+/gi;

const NOTE_HATE_PATTERN =
  /\b(nigger\w*|nigga\w*|faggot\w*|fag\b|chink\w*|spic\w*|kike\w*|wetback\w*|retard\w*|tranny\w*|nazi\w*|hitler\w*|swastika\w*|heil\b|rape\w*|rapist\w*|pedo\w*|kys\b|white\s*power|1488|gas\s*the\s*jews|lynch\w*)\b|\b(kill\s*(your\s*self|ur\s*self|yourself|urself|you|u\b)|go\s+die|please\s+die|die\s+please|just\s+die|die\s+already|hope\s+(you|u)\s+die|wish\s+(you|u)\s+(would\s+)?die|should\s+die|drop\s+dead|end\s+(your\s*self|yourself|urself)|off\s+(your\s*self|yourself|urself)|hang\s+(your\s*self|yourself|urself)|shoot\s+(your\s*self|yourself|urself)|cut\s+(your\s*self|yourself|urself)|unalive\s+(your\s*self|yourself|urself)|drink\s+bleach|jump\s+off\s+a\s+(bridge|cliff|building)|burn\s+in\s+hell|rot\s+in\s+hell|go\s+to\s+hell|i\s+hate\s+(you|u)\b|everyone\s+hates\s+(you|u)\b|nobody\s+(likes|loves|cares\s+about)\s+(you|u)\b|(you\s+are|youre|ur)\s+(worthless|trash|garbage|pathetic|disgusting|a\s+loser)|piece\s+of\s+(trash|garbage|crap)|stfu\b|gtfo\b|shut\s+the\s+f\w*\s+up|you\s+suck)\b/i;

const NOTE_PROFANITY_PATTERN =
  /\b(fuck\w*|shit\w*|bitch\w*|asshole\w*|bastard\w*|cunt\w*|dick\w*|cock\w*|pussy\w*|whore\w*|slut\w*|motherfuck\w*|bullshit\w*|dumbass\w*|jackass\w*|dipshit\w*|wanker\w*|twat\w*)\b/i;

const NOTE_SQLI_RE =
  /(\b(union\s+all\s+select|union\s+select|select\s+.+\s+from|drop\s+(table|database)|delete\s+from|insert\s+into|update\s+\w+\s+set|alter\s+table|truncate\s+table|information_schema|xp_cmdshell|waitfor\s+delay|benchmark\s*\(|sleep\s*\()\b|('|"|`)\s*(or|and)\s*('|"|`)?\d+\s*=\s*\d+|('|"|`)\s*(or|and)\s+\1?\w+\1?\s*=\s*\1?\w+|;\s*--|\/\*[\s\S]*?\*\/)/i;
const NOTE_XSS_RE =
  /(<\s*\/?\s*(script|iframe|object|embed|svg|img|link|style|meta|form|input)\b|\bon(error|load|click|mouseover|focus|blur|submit)\s*=|\b(document\.cookie|window\.location|localStorage|sessionStorage|eval\s*\(|alert\s*\())/i;
const SAFE_SENDER_RE = /^[\p{L}\p{N}\s.'_-]{1,40}$/u;

export function checkCreatorNoteSafety(sender: string, text: string): string | null {
  const raw = `${sender} ${text}`;
  if (NOTE_SQLI_RE.test(raw)) {
    return "Nice try, Bobby Tables — parameterized queries already beat you to it.";
  }
  if (NOTE_XSS_RE.test(raw) || DANGEROUS_SCHEME_RE.test(raw)) {
    return "Not the script tag on a cozy little blog. Nice try though.";
  }
  if (sender) {
    if (
      URL_IN_NOTE_RE.test(sender) ||
      /www\./i.test(sender) ||
      /\b[a-z0-9-]{2,}\.(com|net|org|io|co|gg|me|xyz|ly|to|tv|app|dev|ai|link)\b/i.test(sender)
    ) {
      return "Keep links out of the name box.";
    }
    if (!SAFE_SENDER_RE.test(sender)) {
      return "Keep the name simple — letters, numbers, spaces, or a dot/hyphen.";
    }
  }
  const urls = text.match(URL_IN_NOTE_RE) || [];
  if (urls.length > 2) {
    return "Keep it to at most two links.";
  }
  for (const u of urls) {
    try {
      const parsed = new URL(u);
      if (parsed.protocol !== "https:") return "Only https:// links are allowed.";
      if (parsed.username || parsed.password) return "Obfuscated links aren't allowed.";
      const host = parsed.hostname.toLowerCase();
      if (!host.includes(".") || /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":")) {
        return "Direct IP links aren't allowed.";
      }
      if (host.split(".").some((l) => l.startsWith("xn--"))) {
        return "Punycode links aren't allowed.";
      }
      if (
        BLOCKED_LINK_HOSTS.has(host) ||
        Array.from(BLOCKED_LINK_HOSTS).some((b) => host.endsWith(`.${b}`))
      ) {
        return "Shortened or tracking links aren't allowed — paste the direct link.";
      }
      const tld = host.split(".").pop() || "";
      if (RISKY_LINK_TLDS.has(tld) || MALWARE_EXT_RE.test(parsed.pathname)) {
        return "That link looks unsafe and isn't allowed.";
      }
    } catch {
      return "Malformed link.";
    }
  }

  const withoutUrls = raw.replace(URL_IN_NOTE_RE, " ");
  const cleaned = withoutUrls
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .toLowerCase()
    .replace(/0/g, "o")
    .replace(/[1!|]/g, "i")
    .replace(/3/g, "e")
    .replace(/[4@]/g, "a")
    .replace(/[5$]/g, "s")
    .replace(/7/g, "t")
    .replace(/([a-z])\1{2,}/g, "$1$1");
  const compact = cleaned.replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ");
  const collapsed = cleaned.replace(/[^a-z]/g, "");

  if (NOTE_HATE_PATTERN.test(compact) || NOTE_HATE_PATTERN.test(collapsed)) {
    return "So much hate for how tall you are. Leave the venom outside.";
  }
  if (
    obscenityMatcher.hasMatch(withoutUrls) ||
    obscenityMatcher.hasMatch(compact) ||
    obscenityMatcher.hasMatch(collapsed)
  ) {
    return "Watch the language, Duckie is literally right there.";
  }
  return null;
}

export async function handleCreatorMessages(
  request: Request,
  url: URL,
  env: Env,
  clientIp: string
): Promise<Response> {
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }
  if (!isSameOriginPost(request, url)) {
    return jsonResponse({ error: "Forbidden." }, 403);
  }

  // Strict per-IP rate limit: 3 messages per 10 minutes
  const msgLimit = checkRateLimit(messageRateMap, clientIp, 3, 10 * 60_000);
  if (!msgLimit.allowed) {
    return jsonResponse(
      { error: "Give it a few minutes before sending another note." },
      429,
      { "Retry-After": String(msgLimit.retryAfterSec) }
    );
  }

  const parsed = await readBoundedJson<{ sender?: string; text?: string }>(request, 1024);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);

  const rawSender = String(parsed.data.sender || "").trim().slice(0, 40);
  const rawText = String(parsed.data.text || "").trim().slice(0, 500);

  if (rawText.length < 2) {
    return jsonResponse({ error: "Write a short note first." }, 400);
  }

  const filterErr = checkCreatorNoteSafety(rawSender, rawText);
  if (filterErr) {
    return jsonResponse({ error: filterErr }, 400);
  }

  const sender = sanitizeDbText(rawSender, 40);
  const text = sanitizeDbText(rawText, 500);

  const id = `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const createdAt = Date.now();

  if (env.DB) {
    await ensureSchema(env.DB);
    // Global daily write cap (60 notes/day) prevents botnet D1 storage exhaustion
    const dayStart = Date.now() - 24 * 60 * 60 * 1000;
    const dailyCount = await env.DB.prepare(
      "SELECT COUNT(*) as total FROM messages WHERE created_at >= ?"
    )
      .bind(dayStart)
      .first<{ total: number }>();
    if ((dailyCount?.total ?? 0) >= 60) {
      return jsonResponse({ error: "Letterbox is full for today — try again tomorrow." }, 429);
    }

    await env.DB.prepare(
      "INSERT INTO messages (id, sender, text, read, created_at) VALUES (?, ?, ?, 0, ?)"
    )
      .bind(id, sender, text, createdAt)
      .run();
  } else {
    memoryMessages.unshift({ id, sender, text, read: 0, created_at: createdAt });
  }

  return jsonResponse({ ok: true, id }, 201);
}


export async function handlePublicPosts(request: Request, env: Env): Promise<Response> {
  if (request.method !== "GET") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  if (env.DB) {
    await ensureSchema(env.DB);
    const { results } = await env.DB.prepare(
      "SELECT id, issue, category, date, read_time, title, excerpt, body_json, chapters_json, published, nsfw, cover_image, layout, created_at FROM posts WHERE published = 1 ORDER BY created_at DESC LIMIT 200"
    ).all<DbPostRow>();
    return jsonResponse(
      { posts: results.map((r) => rowToPost(r)) },
      200,
      { "Cache-Control": "public, max-age=10, s-maxage=15" }
    );
  }

  const posts = Array.from(memoryPosts.values())
    .filter((p) => p.published === 1)
    .sort((a, b) => b.created_at - a.created_at)
    .map((r) => rowToPost(r));
  return jsonResponse({ posts }, 200, { "Cache-Control": "public, max-age=10, s-maxage=15" });
}

export async function handleContactEmail(
  request: Request,
  _url: URL,
  clientIp: string
): Promise<Response> {
  if (request.method !== "GET") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }
  const ua = request.headers.get("User-Agent") || "";
  const fetchSite = (request.headers.get("Sec-Fetch-Site") || "").toLowerCase();
  if (!ua || NON_HUMAN_VISITOR_RE.test(ua) || (fetchSite && fetchSite !== "same-origin")) {
    return jsonResponse({ error: "Forbidden." }, 403);
  }

  // Strict per-IP rate limit: max 5 reveals per 10 minutes
  const rl = checkRateLimit(contactRateMap, clientIp, 5, 10 * 60_000);
  if (!rl.allowed) {
    return jsonResponse(
      { error: "Too many requests — try again in a few minutes." },
      429,
      { "Retry-After": String(rl.retryAfterSec) }
    );
  }

  return jsonResponse({ email: "hello@saltandpixels.blog" }, 200, {
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex, nofollow"
  });
}

