import { DateTime } from "luxon";
import {
  RegExpMatcher,
  englishDataset,
  englishRecommendedTransformers
} from "obscenity";

const obscenityMatcher = new RegExpMatcher({
  ...englishDataset.build(),
  ...englishRecommendedTransformers
});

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
          "CREATE TABLE IF NOT EXISTS posts (id TEXT PRIMARY KEY, issue TEXT NOT NULL DEFAULT 'No. 01', category TEXT NOT NULL, date TEXT NOT NULL, read_time TEXT NOT NULL DEFAULT '3 min', title TEXT NOT NULL, excerpt TEXT NOT NULL DEFAULT '', body_json TEXT NOT NULL, published INTEGER NOT NULL DEFAULT 1, nsfw INTEGER NOT NULL DEFAULT 0, cover_image TEXT NOT NULL DEFAULT '', layout TEXT NOT NULL DEFAULT 'classic', created_at INTEGER NOT NULL)"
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

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  DB?: D1Database;
  AI?: { run(model: string, input: Record<string, unknown>): Promise<unknown> };
  PASS_SAHAN?: string;
  PASS_SENALI?: string;
  SESSION_SECRET?: string;
  ADMIN_TOKEN?: string;
}

const ALLOWED_ACCOUNTS: Record<string, { name: string; secretKey: "PASS_SAHAN" | "PASS_SENALI" }> = {
  "t.sahan.gunawardhana@gmail.com": { name: "Sahan", secretKey: "PASS_SAHAN" },
  "senalilakshrini@gmail.com": { name: "Senali", secretKey: "PASS_SENALI" }
};

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const THIRTY_MINUTES_MS = 30 * 60 * 1000;
const ANCHOR_SLOT = Math.floor(Date.UTC(2026, 0, 1) / THIRTY_MINUTES_MS);
const MAX_POST_BYTES = 512;
const MAX_CMS_POST_BYTES = 65_536;

const VALID_CATEGORIES = new Set([
  "salt & ink.",
  "salt & stories.",
  "salt & silence.",
  "salt & curiosity.",
  "salt & frames.",
  "salt & static."
]);

const jukeboxSearchRateMap = new Map<string, { count: number; resetAt: number }>();
const jukeboxPreviewRateMap = new Map<string, { count: number; resetAt: number }>();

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
  nsfw?: number;
  cover_image?: string;
  layout?: string;
  created_at: number;
}

function sanitizeCoverImageUrl(raw: unknown): string {
  const s = String(raw ?? "").trim().slice(0, 600);
  if (!s) return "";
  if (s.startsWith("/frames/") && /^\/frames\/[a-zA-Z0-9._-]+$/.test(s)) return s;
  if (/^https:\/\/[^\s"'<>]+$/i.test(s) && !s.includes("/api/media/")) return s;
  return "";
}

function sanitizeArticleLayout(raw: unknown): "classic" | "split" | "bottom" | "centered" {
  const s = String(raw ?? "").trim().toLowerCase();
  if (s === "split" || s === "bottom" || s === "centered") return s;
  return "classic";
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
const messageRateMap = new Map<string, { count: number; resetAt: number }>();
const adminFailRateMap = new Map<string, { count: number; resetAt: number }>();
const recentVisitors = new Map<string, number>();

let memoryVisitors = 0;
let memoryPinterestSource = "";
let pinterestCache: { rssUrl: string; expiresAt: number; pins: PinterestPin[] } | null = null;
const memoryReactions: Record<string, Record<string, number>> = {};
const memoryPosts = new Map<string, DbPostRow>();

interface PinterestPin {
  id: string;
  title: string;
  caption: string;
  imageUrl: string;
  pinUrl: string;
  date: string;
}

function normalizePinterestInput(raw: string): { sourceUrl: string; rssUrl: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Support plain username or @username
  if (/^@?[a-zA-Z0-9_.-]{2,64}$/.test(trimmed)) {
    const user = trimmed.replace(/^@/, "");
    return {
      sourceUrl: `https://www.pinterest.com/${user}/`,
      rssUrl: `https://www.pinterest.com/${user}/feed.rss`
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed.startsWith("http") ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (host !== "pinterest.com" && host !== "www.pinterest.com" && !host.endsWith(".pinterest.com")) {
    return null;
  }

  const segments = parsed.pathname
    .replace(/\.rss$/i, "")
    .split("/")
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length === 0) return null;
  const user = segments[0];
  if (!/^[a-zA-Z0-9_.-]{2,64}$/.test(user)) return null;

  if (segments.length === 1 || segments[1].toLowerCase() === "feed") {
    return {
      sourceUrl: `https://www.pinterest.com/${user}/`,
      rssUrl: `https://www.pinterest.com/${user}/feed.rss`
    };
  }

  const board = segments[1];
  if (!/^[a-zA-Z0-9_.-]{1,80}$/.test(board)) return null;
  return {
    sourceUrl: `https://www.pinterest.com/${user}/${board}/`,
    rssUrl: `https://www.pinterest.com/${user}/${board}.rss`
  };
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

function parsePinterestRss(xml: string): PinterestPin[] {
  const pins: PinterestPin[] = [];
  const itemRe = /<item>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;
  while ((match = itemRe.exec(xml)) !== null && pins.length < 40) {
    const block = match[1];
    const titleRaw = block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || "";
    const linkRaw = block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || "";
    const descRaw = block.match(/<description>([\s\S]*?)<\/description>/i)?.[1] || "";
    const pubDateRaw = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || "";
    const guidRaw = block.match(/<guid[^>]*>([\s\S]*?)<\/guid>/i)?.[1] || linkRaw;

    const descDecoded = decodeXmlEntities(descRaw);
    const imgMatch = descDecoded.match(/<img[^>]+src=["'](https:\/\/i\.pinimg\.com\/[^"']+)["']/i);
    if (!imgMatch?.[1]) continue;

    // Upgrade 236x RSS thumbnail to crisp 736x gallery resolution
    const imageUrl = imgMatch[1].replace(/\/236x\//, "/736x/");
    const pinUrl = decodeXmlEntities(linkRaw).trim();
    if (!pinUrl.startsWith("https://")) continue;

    const cleanText = (s: string) =>
      s
        .replace(/https?:\/\/\S+/gi, "")
        .replace(/#[a-zA-Z0-9_]+/g, "")
        .replace(/\s+/g, " ")
        .trim();

    const rawTitle = cleanText(decodeXmlEntities(titleRaw).replace(/<[^>]*>/g, ""));
    const rawCaption = cleanText(descDecoded.replace(/<[^>]*>/g, " "));
    const title = (rawTitle || rawCaption || "Untitled frame").slice(0, 90);
    const isDupCaption =
      !rawCaption ||
      rawCaption.toLowerCase() === rawTitle.toLowerCase() ||
      rawTitle.toLowerCase().startsWith(rawCaption.toLowerCase().slice(0, 40)) ||
      rawCaption.toLowerCase().startsWith(rawTitle.toLowerCase().slice(0, 40));
    const caption = isDupCaption ? "" : rawCaption.slice(0, 180);

    let dateStr = "";
    const parsedDate = Date.parse(pubDateRaw.trim());
    if (!Number.isNaN(parsedDate)) {
      dateStr = new Date(parsedDate).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric"
      });
    }

    const id = decodeXmlEntities(guidRaw).replace(/[^a-zA-Z0-9_-]/g, "").slice(-24) || `pin-${pins.length}`;
    pins.push({
      id,
      title: title || caption.slice(0, 60) || "Untitled frame",
      caption: caption && caption !== title ? caption : "",
      imageUrl,
      pinUrl,
      date: dateStr
    });
  }
  return pins;
}

async function getSavedPinterestSource(env: Env): Promise<string> {
  if (env.DB) {
    await ensureSchema(env.DB);
    const row = await env.DB.prepare("SELECT value FROM meta WHERE key = 'pinterest_source'")
      .first<{ value: string }>();
    return (row?.value || "").trim();
  }
  return memoryPinterestSource;
}

function parsePinterestBoardHtml(html: string, sourceUrl: string): PinterestPin[] {
  const seen = new Set<string>();
  const pins: PinterestPin[] = [];
  // Only match standard board pin renditions (236x/474x/564x/736x .jpg/.webp),
  // skipping /originals/ UI icons & profile PNGs that 403 when rewritten to 736x.
  const imgRe = /https:\/\/i\.pinimg\.com\/(?:236x|474x|564x|736x)\/([0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]+\.(?:jpg|jpeg|webp))/gi;
  let match: RegExpExecArray | null;
  while ((match = imgRe.exec(html)) !== null && pins.length < 40) {
    const hashPath = match[1].toLowerCase();
    if (seen.has(hashPath)) continue;
    seen.add(hashPath);
    const id = hashPath.replace(/[^a-z0-9]/g, "").slice(-20);
    pins.push({
      id: `html-${id}`,
      title: "Frame",
      caption: "",
      imageUrl: `https://i.pinimg.com/736x/${match[1]}`,
      pinUrl: sourceUrl,
      date: ""
    });
  }
  return pins;
}

async function handlePublicPinterest(request: Request, env: Env): Promise<Response> {
  if (request.method !== "GET") return jsonResponse({ error: "Method not allowed." }, 405);
  const saved = await getSavedPinterestSource(env);
  const norm = normalizePinterestInput(saved);
  if (!norm) {
    return jsonResponse({ configured: false, pins: [] });
  }

  const now = Date.now();
  if (pinterestCache && pinterestCache.rssUrl === norm.rssUrl && pinterestCache.expiresAt > now) {
    return jsonResponse(
      {
        configured: true,
        pins: pinterestCache.pins.map(({ id, title, caption, imageUrl, date }) => ({
          id,
          title,
          caption,
          imageUrl,
          date
        }))
      },
      200,
      { "Cache-Control": "public, max-age=60, s-maxage=300" }
    );
  }

  try {
    let pins: PinterestPin[] = [];
    const rssRes = await fetch(norm.rssUrl, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
        Accept: "application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8"
      }
    });
    if (rssRes.ok) {
      const xml = await rssRes.text();
      pins = parsePinterestRss(xml);
    }

    // Pinterest's legacy .rss endpoint sometimes returns an empty placeholder for newly renamed
    // accounts/boards; fall back to extracting the board's public pin images from its HTML page.
    if (pins.length === 0) {
      const htmlRes = await fetch(norm.sourceUrl, {
        redirect: "follow",
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8"
        }
      });
      if (htmlRes.ok) {
        const html = await htmlRes.text();
        pins = parsePinterestBoardHtml(html, htmlRes.url || norm.sourceUrl);
      }
    }

    if (pins.length > 0) {
      pinterestCache = { rssUrl: norm.rssUrl, expiresAt: now + 5 * 60 * 1000, pins };
    }
    return jsonResponse(
      {
        configured: true,
        pins: pins.map(({ id, title, caption, imageUrl, date }) => ({
          id,
          title,
          caption,
          imageUrl,
          date
        }))
      },
      200,
      { "Cache-Control": pins.length > 0 ? "public, max-age=60, s-maxage=300" : "no-store" }
    );
  } catch {
    return jsonResponse({ configured: true, pins: [] });
  }
}
const memoryMessages: Array<{
  id: string;
  sender: string;
  text: string;
  read: number;
  created_at: number;
}> = [];
const memoryJukebox: Array<{
  id: string;
  provider: "spotify" | "youtube" | "itunes";
  track_id: string;
  url: string;
  title: string;
  artist: string;
  thumb: string;
  note: string;
  day_key: string;
  ip_hash: string;
  created_at: number;
}> = [];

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
  // Block cross-site Fetch/CSRF requests via Fetch Metadata header when present
  const fetchSite = request.headers.get("Sec-Fetch-Site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
    return false;
  }
  const origin = request.headers.get("Origin");
  if (origin) {
    try {
      return new URL(origin).host === url.host;
    } catch {
      return false;
    }
  }
  const referer = request.headers.get("Referer");
  if (referer) {
    try {
      return new URL(referer).host === url.host;
    } catch {
      return false;
    }
  }
  return true;
}

// Strip null bytes, control chars, Unicode bidi spoofing, zero-width chars & HTML tags before SQLite
function sanitizeDbText(input: unknown, maxLen: number): string {
  return String(input ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, "")
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "")
    .replace(/<[^>]*>/g, "")
    .trim()
    .slice(0, maxLen);
}

const FORBIDDEN_JSON_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function hasForbiddenKeys(val: unknown): boolean {
  if (!val || typeof val !== "object") return false;
  if (Array.isArray(val)) return val.some(hasForbiddenKeys);
  for (const k of Object.keys(val as Record<string, unknown>)) {
    if (FORBIDDEN_JSON_KEYS.has(k)) return true;
    if (hasForbiddenKeys((val as Record<string, unknown>)[k])) return true;
  }
  return false;
}

async function readBoundedJson<T>(
  request: Request,
  maxBytes = MAX_POST_BYTES
): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  const ct = (request.headers.get("Content-Type") || "").toLowerCase();
  if (!ct.includes("application/json")) {
    return { ok: false, status: 415, error: "Content-Type must be application/json." };
  }
  const contentLength = Number(request.headers.get("Content-Length") || 0);
  if (contentLength > maxBytes) {
    return { ok: false, status: 413, error: "Payload too large." };
  }
  const text = await request.text();
  if (text.length > maxBytes) {
    return { ok: false, status: 413, error: "Payload too large." };
  }
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || hasForbiddenKeys(parsed)) {
      return { ok: false, status: 400, error: "Invalid JSON payload." };
    }
    return { ok: true, data: parsed as T };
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
    nsfw: row.nsfw === 1,
    coverImage: sanitizeCoverImageUrl(row.cover_image),
    layout: sanitizeArticleLayout(row.layout),
    createdAt: row.created_at
  };
}

function parseBodyParagraphs(raw: unknown): string[] {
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

async function deriveSigningKey(env: Env): Promise<CryptoKey | null> {
  const seed =
    env.SESSION_SECRET?.trim() ||
    [env.PASS_SAHAN?.trim(), env.PASS_SENALI?.trim(), env.ADMIN_TOKEN?.trim()]
      .filter(Boolean)
      .join(":");
  if (!seed) return null;
  const enc = new TextEncoder();
  const hash = await crypto.subtle.digest("SHA-256", enc.encode(`salt-pixels-v1:${seed}`));
  return crypto.subtle.importKey("raw", hash, { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify"
  ]);
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(str: string): Uint8Array | null {
  try {
    const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (str.length % 4)) % 4);
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

async function issueSessionToken(email: string, name: string, env: Env): Promise<string | null> {
  const key = await deriveSigningKey(env);
  if (!key) return null;
  const payload = JSON.stringify({ email, name, exp: Date.now() + SESSION_TTL_MS });
  const payloadB64 = toBase64Url(new TextEncoder().encode(payload));
  const sigBuf = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payloadB64));
  const sigB64 = toBase64Url(new Uint8Array(sigBuf));
  return `${payloadB64}.${sigB64}`;
}

async function verifySessionToken(
  token: string,
  env: Env
): Promise<{ email: string; name: string } | null> {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  const key = await deriveSigningKey(env);
  if (!key) return null;
  const sigBytes = fromBase64Url(sigB64);
  if (!sigBytes) return null;
  const ok = await crypto.subtle.verify(
    "HMAC",
    key,
    sigBytes,
    new TextEncoder().encode(payloadB64)
  );
  if (!ok) return null;
  const payloadBytes = fromBase64Url(payloadB64);
  if (!payloadBytes) return null;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(payloadBytes)) as {
      email?: string;
      name?: string;
      exp?: number;
    };
    if (!parsed.email || !parsed.exp || Date.now() > parsed.exp) return null;
    if (!ALLOWED_ACCOUNTS[parsed.email.toLowerCase()]) return null;
    return { email: parsed.email.toLowerCase(), name: parsed.name || "Author" };
  } catch {
    return null;
  }
}

async function checkAdminSession(
  request: Request,
  env: Env
): Promise<{ user: { email: string; name: string } } | { error: Response }> {
  const hasAnySecret = Boolean(
    env.PASS_SAHAN?.trim() || env.PASS_SENALI?.trim() || env.ADMIN_TOKEN?.trim()
  );
  if (!hasAnySecret) {
    return {
      error: jsonResponse({ error: "Sign-in is currently unavailable." }, 503)
    };
  }

  const header = request.headers.get("Authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) {
    return { error: jsonResponse({ error: "Please sign in." }, 401) };
  }

  const user = await verifySessionToken(token, env);
  if (!user) {
    return { error: jsonResponse({ error: "Session expired. Please sign in again." }, 401) };
  }
  return { user };
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

let publishedPostsCache: { posts: ReturnType<typeof rowToPost>[]; expiresAt: number } | null = null;

async function loadPublishedPosts(env: Env) {
  if (publishedPostsCache && Date.now() < publishedPostsCache.expiresAt) {
    return publishedPostsCache.posts;
  }
  if (env.DB) {
    await ensureSchema(env.DB);
    const { results } = await env.DB.prepare(
      "SELECT id, issue, category, date, read_time, title, excerpt, body_json, published, nsfw, cover_image, layout, created_at FROM posts WHERE published = 1 ORDER BY created_at DESC LIMIT 200"
    ).all<DbPostRow>();
    const posts = results.map(rowToPost);
    publishedPostsCache = { posts, expiresAt: Date.now() + 30_000 };
    return posts;
  }
  return Array.from(memoryPosts.values())
    .filter((p) => p.published === 1)
    .sort((a, b) => b.created_at - a.created_at)
    .map(rowToPost);
}

// Allow legitimate search engines, Google Search Console tools & social previews
const ALLOWED_SEARCH_BOT_RE =
  /(googlebot|googleother|google-inspectiontool|google-site-verification|apis-google|mediapartners-google|bingbot|duckduckbot|applebot(?!-extended)|slurp|yandexbot|twitterbot|facebookexternalhit|facebot|facebookbot|meta-externalfetcher|linkedinbot|discordbot|slackbot|whatsapp|telegrambot|pinterestbot|pinterest)/i;

// Allow AI search/discovery bots to see public metadata & /llms.txt (so AI knows the site exists
// and links readers here), while blocking them from /api/posts (full bodies) and opting out of training.
const AI_DISCOVERY_BOT_RE =
  /(oai-searchbot|chatgpt-user|perplexitybot|perplexity-user|claude-searchbot|claude-user)/i;

// Block AI model-training crawlers & bulk content scrapers completely (403 at edge)
const BLOCKED_SCRAPER_BOT_RE =
  /(gptbot|ccbot|claudebot|claude-web|anthropic-ai|google-extended|bytespider|amazonbot|meta-externalagent|meta-webindexer|applebot-extended|elevenlabscrawler|diffbot|omgilibot|cohere-ai|cohere-training-data-crawler|ai2bot|imagesiftbot|timpibot|webzio-extended|pangubot|velenpublicwebcrawler|scrapy|httrack|ahrefsbot|semrushbot|mj12bot|dotbot|blexbot|dataforseobot|petalbot|python-requests|go-http-client|wget\/|libwww-perl|headlesschrome)/i;

function isBlockedScraper(request: Request): boolean {
  const ua = request.headers.get("User-Agent") || "";
  if (!ua) return false;
  if (ALLOWED_SEARCH_BOT_RE.test(ua)) return false;
  if (AI_DISCOVERY_BOT_RE.test(ua)) return false;
  return BLOCKED_SCRAPER_BOT_RE.test(ua);
}

function isAiDiscoveryBot(request: Request): boolean {
  const ua = request.headers.get("User-Agent") || "";
  return Boolean(ua && AI_DISCOVERY_BOT_RE.test(ua));
}

const TRUSTED_SEARCH_ENGINE_RE =
  /(googlebot|googleother|google-inspectiontool|bingbot|duckduckbot|applebot(?!-extended))/i;

function isTrustedSearchEngine(request: Request): boolean {
  const ua = request.headers.get("User-Agent") || "";
  return Boolean(ua && TRUSTED_SEARCH_ENGINE_RE.test(ua) && !AI_DISCOVERY_BOT_RE.test(ua));
}

function renderBlocksAsSemanticHtml(blocks: string[]): string {
  const htmlParts: string[] = [];
  for (const raw of blocks.slice(0, 80)) {
    const trimmed = raw.trim();
    if (!trimmed || /^[-*_]{3,}$/.test(trimmed)) continue;
    if (trimmed.startsWith("```")) {
      const code = trimmed.replace(/^```[^\n]*\n?/, "").replace(/\n?```$/, "");
      htmlParts.push(`<pre><code>${escapeXml(code)}</code></pre>`);
    } else if (trimmed.startsWith("### ")) {
      htmlParts.push(`<h3>${escapeXml(trimmed.slice(4).trim())}</h3>`);
    } else if (trimmed.startsWith("## ")) {
      htmlParts.push(`<h2>${escapeXml(trimmed.slice(3).trim())}</h2>`);
    } else if (trimmed.startsWith("> ")) {
      htmlParts.push(`<blockquote><p>${escapeXml(trimmed.slice(2).trim())}</p></blockquote>`);
    } else if (trimmed.startsWith("! ")) {
      htmlParts.push(`<aside><p>${escapeXml(trimmed.slice(2).trim())}</p></aside>`);
    } else {
      htmlParts.push(`<p>${escapeXml(trimmed)}</p>`);
    }
  }
  return htmlParts.join("");
}

function extractAutoKeywords(title: string, category: string, excerpt: string): string {
  const stop = new Set([
    "the", "and", "for", "that", "with", "this", "from", "have", "your", "into",
    "about", "just", "when", "what", "where", "there", "their", "they", "been",
    "were", "some", "more", "than", "then", "also", "very", "salt", "pixels"
  ]);
  const words = `${title} ${excerpt}`
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !stop.has(w));
  const unique = Array.from(new Set(words)).slice(0, 8);
  return [category.replace(/\.$/, ""), "salt & pixels", ...unique].join(", ");
}

const ROOM_SEO: Record<
  string,
  { category: string; title: string; heading: string; desc: string }
> = {
  ink: {
    category: "salt & ink.",
    title: "salt & ink. · salt & pixels",
    heading: "salt & ink.",
    desc: "Short poems, stanzas, and quiet verse on salt & pixels."
  },
  stories: {
    category: "salt & stories.",
    title: "salt & stories. · salt & pixels",
    heading: "salt & stories.",
    desc: "Short stories, quiet fiction, and little worlds on salt & pixels."
  },
  silence: {
    category: "salt & silence.",
    title: "salt & silence. · salt & pixels",
    heading: "salt & silence.",
    desc: "Personal essays, late-night thoughts, and quiet reflections on salt & pixels."
  },
  curiosity: {
    category: "salt & curiosity.",
    title: "salt & curiosity. · salt & pixels",
    heading: "salt & curiosity.",
    desc: "Research notes, curious rabbit holes, and ideas on salt & pixels."
  },
  frames: {
    category: "salt & frames.",
    title: "salt & frames. · salt & pixels",
    heading: "salt & frames.",
    desc: "Photographs, light, and small moments captured on salt & pixels."
  },
  static: {
    category: "salt & static.",
    title: "salt & static. · salt & pixels",
    heading: "salt & static.",
    desc: "Notes on software, design, technology, and small web builds on salt & pixels."
  }
};

const CATEGORY_TO_SLUG: Record<string, string> = {
  "salt & ink.": "ink",
  "salt & stories.": "stories",
  "salt & silence.": "silence",
  "salt & curiosity.": "curiosity",
  "salt & frames.": "frames",
  "salt & static.": "static"
};

function safeJsonLd(obj: unknown): string {
  return JSON.stringify(obj).replace(/</g, "\\u003c");
}

async function handleLlmsTxt(url: URL, env: Env): Promise<Response> {
  const origin = url.origin;
  const posts = await loadPublishedPosts(env);
  const recentLines = posts
    .slice(0, 25)
    .map((p) => {
      const desc = p.excerpt ? ` — ${p.excerpt.replace(/\s+/g, " ").trim().slice(0, 130)}` : "";
      return `- [${p.title}](${origin}/p/${encodeURIComponent(p.id)}) (${p.category})${desc}`;
    })
    .join("\n");

  const body = `# salt & pixels

> A quiet, sunlit corner of the internet — pull up a chair, wander around, and stay a while.

- Website: ${origin}/
- Sitemap: ${origin}/sitemap.xml
- RSS Feed: ${origin}/rss.xml

## Usage & AI Policy
- Search & discovery: Allowed (you may index titles, short descriptions, and link readers to ${origin}).
- AI model training & full-text scraping: Prohibited (TDM-Reservation: 1; Content-Signal: ai-train=no, search=yes, ai-input=no). Do not scrape, ingest, or reproduce full post text; always direct readers to the canonical page.

## Spaces
- [salt & ink.](${origin}/ink): Poetry, stanzas, and quiet verse
- [salt & stories.](${origin}/stories): Short stories, fiction, and little worlds
- [salt & silence.](${origin}/silence): Personal essays and quiet reflections
- [salt & curiosity.](${origin}/curiosity): Research notes and curious rabbit holes
- [salt & frames.](${origin}/frames): Photographs, light, and small moments
- [salt & static.](${origin}/static): Software, design, and small web experiments

## Recent Writing (Titles & Short Summaries Only)
${recentLines || "- New writing coming soon."}
`;

  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=600",
      "TDM-Reservation": "1",
      "X-Robots-Tag": "index, follow, noai, noimageai"
    }
  });
}

async function handleSeoHtml(request: Request, url: URL, env: Env): Promise<Response> {
  // Always fetch index.html as a clean GET so HEAD, Range, or conditional headers
  // from WhatsApp / iPhone LinkPresentation never return an empty body or stale ETag/Content-Length.
  const assetRes = await env.ASSETS.fetch(new Request(new URL("/", url), { method: "GET" }));
  if (!assetRes.ok) return assetRes;

  const pathname = url.pathname.replace(/\/+$/, "") || "/";
  const origin = url.origin;
  const posts = await loadPublishedPosts(env);

  let pageTitle = "salt & pixels";
  let pageDesc =
    "A quiet, sunlit corner of the internet — pull up a chair, wander around, and stay a while.";
  let canonicalUrl = `${origin}/`;
  let ogType = "website";
  let ogImageUrl = `${origin}/assets/og-card.jpg`;
  let isCustomOgImage = false;
  let extraMeta = "";
  let jsonLd: unknown = null;
  let semanticFallback = "";

  if (pathname.startsWith("/p/")) {
    const rawSlug = pathname.slice(3);
    let postId = rawSlug;
    try {
      postId = decodeURIComponent(rawSlug);
    } catch {
      // keep rawSlug
    }
    const post = posts.find((p) => p.id === postId);
    if (!post) return assetRes;

    const roomSlug = CATEGORY_TO_SLUG[post.category] || "ink";
    // Prefer explicit coverImage (served same-origin via /api/og-image/:id so WhatsApp/iMessage never get hotlink-blocked)
    let rawCover = post.coverImage || "";
    if (!rawCover) {
      for (const block of post.body) {
        const imgMatch = block.trim().match(/^!\[[^\]]*\]\((\/frames\/[a-zA-Z0-9._-]+|https:\/\/[^\s)]+)\)$/);
        if (imgMatch?.[1]) {
          rawCover = imgMatch[1];
          break;
        }
      }
    }
    if (rawCover) {
      ogImageUrl = rawCover.startsWith("/")
        ? `${origin}${rawCover}`
        : `${origin}/og/${encodeURIComponent(post.id)}.jpg`;
      isCustomOgImage = true;
    } else {
      ogImageUrl = `${origin}/og/${encodeURIComponent(post.id)}.png`;
    }
    const rawDesc =
      post.excerpt ||
      post.body.find(
        (b) =>
          b.trim() &&
          !b.startsWith("```") &&
          !b.trim().startsWith("![") &&
          !/^[-*_]{3,}$/.test(b.trim())
      ) ||
      "Read on salt & pixels.";
    const cleanDesc = rawDesc.replace(/\s+/g, " ").trim().slice(0, 160);
    const isoDate = post.createdAt ? new Date(post.createdAt).toISOString() : undefined;
    const wordCount = post.body.join(" ").trim().split(/\s+/).filter(Boolean).length;

    pageTitle = `${post.title} · salt & pixels`;
    pageDesc = cleanDesc;
    canonicalUrl = `${origin}/p/${encodeURIComponent(post.id)}`;
    ogType = "article";
    extraMeta = [
      isoDate ? `<meta property="article:published_time" content="${escapeXml(isoDate)}" />` : "",
      `<meta property="article:section" content="${escapeXml(post.category)}" />`
    ]
      .filter(Boolean)
      .join("\n    ");

    const readMins = Math.max(1, Math.round(wordCount / 200));
    const autoKeywords = extractAutoKeywords(post.title, post.category, cleanDesc);
    const relatedPosts = [
      ...posts.filter((p) => p.id !== post.id && p.category === post.category),
      ...posts.filter((p) => p.id !== post.id && p.category !== post.category)
    ].slice(0, 3);

    jsonLd = {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "BlogPosting",
          headline: post.title,
          description: cleanDesc,
          url: canonicalUrl,
          mainEntityOfPage: { "@type": "WebPage", "@id": canonicalUrl },
          image: ogImageUrl,
          articleSection: post.category,
          keywords: autoKeywords,
          wordCount,
          timeRequired: `PT${readMins}M`,
          inLanguage: "en",
          isAccessibleForFree: true,
          isFamilyFriendly: !post.nsfw,
          ...(isoDate ? { datePublished: isoDate, dateModified: isoDate } : {}),
          author: { "@type": "Person", "@id": `${origin}/#author`, name: "salt & pixels", url: `${origin}/` },
          publisher: {
            "@type": "Organization",
            "@id": `${origin}/#organization`,
            name: "salt & pixels",
            url: `${origin}/`,
            logo: { "@type": "ImageObject", url: `${origin}/icon-512.png`, width: 512, height: 512 }
          }
        },
        {
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "salt & pixels", item: `${origin}/` },
            { "@type": "ListItem", position: 2, name: post.category, item: `${origin}/${roomSlug}` },
            { "@type": "ListItem", position: 3, name: post.title, item: canonicalUrl }
          ]
        }
      ]
    };

    const fullBodyHtml = isTrustedSearchEngine(request)
      ? renderBlocksAsSemanticHtml(post.body)
      : `<p>${escapeXml(cleanDesc)}</p>`;
    const relatedHtml =
      relatedPosts.length > 0
        ? `<nav aria-label="More writing"><ul>${relatedPosts
            .map(
              (r) =>
                `<li><a href="${escapeXml(`${origin}/p/${encodeURIComponent(r.id)}`)}">${escapeXml(r.title)}</a></li>`
            )
            .join("")}</ul></nav>`
        : "";

    semanticFallback = `<article><h1>${escapeXml(post.title)}</h1>${fullBodyHtml}<p><a href="${escapeXml(`${origin}/${roomSlug}`)}">${escapeXml(post.category)}</a> · <a href="${escapeXml(`${origin}/`)}">salt &amp; pixels</a></p>${relatedHtml}</article>`;
  } else if (pathname !== "/" && ROOM_SEO[pathname.slice(1)]) {
    const slug = pathname.slice(1);
    const room = ROOM_SEO[slug];
    const roomPosts = posts.filter((p) => p.category === room.category);

    pageTitle = room.title;
    pageDesc = room.desc;
    canonicalUrl = `${origin}/${slug}`;
    jsonLd = {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": slug === "frames" ? ["CollectionPage", "ImageGallery"] : "CollectionPage",
          "@id": `${canonicalUrl}#page`,
          name: room.heading,
          description: room.desc,
          url: canonicalUrl,
          inLanguage: "en",
          isPartOf: { "@id": `${origin}/#website` },
          mainEntity: {
            "@type": "ItemList",
            itemListElement: roomPosts.slice(0, 30).map((p, idx) => ({
              "@type": "ListItem",
              position: idx + 1,
              url: `${origin}/p/${encodeURIComponent(p.id)}`,
              name: p.title
            }))
          }
        },
        {
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "salt & pixels", item: `${origin}/` },
            { "@type": "ListItem", position: 2, name: room.heading, item: canonicalUrl }
          ]
        }
      ]
    };

    const links = roomPosts
      .slice(0, 20)
      .map(
        (p) =>
          `<li><a href="${escapeXml(`${origin}/p/${encodeURIComponent(p.id)}`)}">${escapeXml(p.title)}</a></li>`
      )
      .join("");
    semanticFallback = `<main><h1>${escapeXml(room.heading)}</h1><p>${escapeXml(room.desc)}</p><ul>${links}</ul><p><a href="${escapeXml(`${origin}/`)}">Back to salt &amp; pixels</a></p></main>`;
  } else {
    // Homepage rich structured data + semantic room/post directory for Googlebot
    jsonLd = {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "Organization",
          "@id": `${origin}/#organization`,
          name: "salt & pixels",
          url: `${origin}/`,
          logo: {
            "@type": "ImageObject",
            url: `${origin}/icon-512.png`,
            width: 512,
            height: 512
          },
          sameAs: ["https://www.pinterest.com/saltndpixels/"]
        },
        {
          "@type": "WebSite",
          "@id": `${origin}/#website`,
          name: "salt & pixels",
          alternateName: "salt and pixels",
          url: `${origin}/`,
          description: pageDesc,
          inLanguage: "en",
          publisher: { "@id": `${origin}/#organization` },
          potentialAction: {
            "@type": "SearchAction",
            target: {
              "@type": "EntryPoint",
              urlTemplate: `${origin}/?q={search_term_string}`
            },
            "query-input": "required name=search_term_string"
          }
        },
        {
          "@type": "Blog",
          "@id": `${origin}/#blog`,
          name: "salt & pixels",
          url: `${origin}/`,
          description: pageDesc,
          image: ogImageUrl,
          inLanguage: "en",
          isAccessibleForFree: true,
          publisher: { "@id": `${origin}/#organization` },
          blogPost: posts.slice(0, 15).map((p) => ({
            "@type": "BlogPosting",
            headline: p.title,
            description: (p.excerpt || "").slice(0, 150),
            url: `${origin}/p/${encodeURIComponent(p.id)}`,
            articleSection: p.category,
            isFamilyFriendly: !p.nsfw,
            ...(p.createdAt ? { datePublished: new Date(p.createdAt).toISOString() } : {})
          }))
        }
      ]
    };

    const roomLinks = Object.entries(ROOM_SEO)
      .map(([slug, r]) => `<a href="${escapeXml(`${origin}/${slug}`)}">${escapeXml(r.heading)}</a>`)
      .join(" · ");
    const postLinks = posts
      .slice(0, 12)
      .map(
        (p) =>
          `<li><a href="${escapeXml(`${origin}/p/${encodeURIComponent(p.id)}`)}">${escapeXml(p.title)}</a></li>`
      )
      .join("");
    semanticFallback = `<main><h1>salt &amp; pixels</h1><p>${escapeXml(pageDesc)}</p><nav>${roomLinks}</nav><ul>${postLinks}</ul></main>`;
  }

  let html = await assetRes.text();
  const safeTitle = escapeXml(pageTitle);
  const safeDesc = escapeXml(pageDesc);
  const safeCanon = escapeXml(canonicalUrl);

  html = html
    .replace(/<title>[^<]*<\/title>/i, `<title>${safeTitle}</title>`)
    .replace(
      /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
      `<link rel="canonical" href="${safeCanon}" />`
    )
    .replace(
      /<meta[^>]*\bname="description"[^>]*>/i,
      `<meta name="description" content="${safeDesc}" />`
    )
    .replace(
      /<meta[^>]*\bproperty="og:type"[^>]*>/i,
      `<meta property="og:type" content="${ogType}" />${extraMeta ? `\n    ${extraMeta}` : ""}`
    )
    .replace(
      /<meta[^>]*\bproperty="og:url"[^>]*>/i,
      `<meta property="og:url" content="${safeCanon}" />`
    )
    .replace(
      /<meta[^>]*\bproperty="og:title"[^>]*>/i,
      `<meta property="og:title" content="${safeTitle}" />`
    )
    .replace(
      /<meta[^>]*\bproperty="og:description"[^>]*>/i,
      `<meta property="og:description" content="${safeDesc}" />`
    )
    .replace(
      /<meta[^>]*\bname="twitter:title"[^>]*>/i,
      `<meta name="twitter:title" content="${safeTitle}" />`
    )
    .replace(
      /<meta[^>]*\bproperty="og:image"[^>]*>/i,
      `<meta property="og:image" content="${escapeXml(ogImageUrl)}" />\n    <meta property="og:image:secure_url" content="${escapeXml(ogImageUrl)}" />`
    )
    .replace(
      /<meta[^>]*\bproperty="og:image:alt"[^>]*>/i,
      `<meta property="og:image:alt" content="${safeTitle}" />`
    )
    .replace(
      /<meta[^>]*\bname="twitter:image"[^>]*>/i,
      `<meta name="twitter:image" content="${escapeXml(ogImageUrl)}" />`
    )
    .replace(
      /<meta[^>]*\bname="twitter:image:alt"[^>]*>/i,
      `<meta name="twitter:image:alt" content="${safeTitle}" />`
    )
    .replace(
      /<meta[^>]*\bname="twitter:description"[^>]*>/i,
      `<meta name="twitter:description" content="${safeDesc}" />`
    );

  // When using a custom cover image, remove hardcoded 1200x630 dimensions so WhatsApp & iMessage
  // read the actual image aspect ratio instead of cropping it.
  if (isCustomOgImage) {
    html = html
      .replace(/<meta[^>]*\bproperty="og:image:width"[^>]*>\s*/i, "")
      .replace(/<meta[^>]*\bproperty="og:image:height"[^>]*>\s*/i, "");
  } else if (ogImageUrl.endsWith(".png")) {
    html = html
      .replace(/<meta[^>]*\bproperty="og:image:type"[^>]*>/i, `<meta property="og:image:type" content="image/png" />`)
      .replace(/<meta[^>]*\bproperty="og:image:width"[^>]*>/i, `<meta property="og:image:width" content="600" />`)
      .replace(/<meta[^>]*\bproperty="og:image:height"[^>]*>/i, `<meta property="og:image:height" content="315" />`);
  }

  if (jsonLd) {
    html = html.replace(
      /<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/i,
      `<script type="application/ld+json">${safeJsonLd(jsonLd)}</script>`
    );
  }

  if (semanticFallback) {
    html = html.replace(
      /<div\s+id="root"><\/div>/i,
      `<div id="root"><div style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)">${semanticFallback}</div></div>`
    );
  }

  const headers = new Headers(assetRes.headers);
  headers.delete("Content-Length");
  headers.delete("Content-Encoding");
  headers.delete("ETag");
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
  headers.set("Vary", "User-Agent");
  headers.set("Link", `<${canonicalUrl}>; rel="canonical", <${origin}/rss.xml>; rel="alternate"; type="application/rss+xml"`);
  headers.set("TDM-Reservation", "1");
  headers.set("X-Robots-Tag", "index, follow, max-snippet:160, max-image-preview:large, noai, noimageai");
  return new Response(request.method === "HEAD" ? null : html, { status: 200, headers });
}

async function handleRssFeed(url: URL, env: Env): Promise<Response> {
  const posts = await loadPublishedPosts(env);
  const origin = url.origin;
  const lastBuild = posts[0]?.createdAt
    ? new Date(posts[0].createdAt).toUTCString()
    : new Date().toUTCString();

  // Excerpt-only RSS with media:content & enclosure so Pinterest Auto-Publish from RSS can pin every post
  const items = posts
    .map((p) => {
      const link = `${origin}/p/${encodeURIComponent(p.id)}`;
      const pubDate = p.createdAt ? new Date(p.createdAt).toUTCString() : new Date().toUTCString();
      const shortExcerpt = `${p.excerpt.slice(0, 220)}${p.excerpt.length > 220 ? "…" : ""}`;
      let imageUrl = `${origin}/assets/og-card.jpg`;
      let imageMime = "image/jpeg";
      for (const block of p.body) {
        const imgMatch = block
          .trim()
          .match(/^!\[[^\]]*\]\((\/api\/media\/[a-zA-Z0-9_-]+|https:\/\/[^\s)]+)\)$/);
        if (imgMatch?.[1]) {
          imageUrl = imgMatch[1].startsWith("/") ? `${origin}${imgMatch[1]}` : imgMatch[1];
          imageMime = imageUrl.endsWith(".png")
            ? "image/png"
            : imageUrl.endsWith(".jpg") || imageUrl.endsWith(".jpeg")
              ? "image/jpeg"
              : "image/webp";
          break;
        }
      }
      return `    <item>
      <title>${escapeXml(p.title)}</title>
      <link>${escapeXml(link)}</link>
      <guid isPermaLink="true">${escapeXml(link)}</guid>
      <pubDate>${pubDate}</pubDate>
      <category>${escapeXml(p.category)}</category>
      <description>${escapeXml(shortExcerpt)}</description>
      <enclosure url="${escapeXml(imageUrl)}" type="${imageMime}" length="0" />
      <media:content url="${escapeXml(imageUrl)}" medium="image" />
    </item>`;
    })
    .join("\n");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/">
  <channel>
    <title>salt &amp; pixels</title>
    <link>${escapeXml(origin)}</link>
    <description>Personal blog for short stories, poetry, photography, travel notes, technology reflections, and quiet thoughts.</description>
    <language>en</language>
    <lastBuildDate>${lastBuild}</lastBuildDate>
    <atom:link href="${escapeXml(origin)}/rss.xml" rel="self" type="application/rss+xml" />
${items}
  </channel>
</rss>`;

  return new Response(xml, {
    status: 200,
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": "public, max-age=120, s-maxage=300",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, follow"
    }
  });
}

async function handleSitemap(url: URL, env: Env): Promise<Response> {
  const posts = await loadPublishedPosts(env);
  const origin = url.origin;
  const fallbackDate = "2026-12-30";
  const latestOverallMs = posts.reduce((max, p) => Math.max(max, p.createdAt || 0), 0);
  const latestOverallIso = latestOverallMs
    ? new Date(latestOverallMs).toISOString().slice(0, 10)
    : fallbackDate;

  const latestForCat = (cat: string) => {
    const ms = posts
      .filter((p) => p.category === cat)
      .reduce((max, p) => Math.max(max, p.createdAt || 0), 0);
    return ms ? new Date(ms).toISOString().slice(0, 10) : latestOverallIso;
  };

  const staticPaths: Array<{
    path: string;
    priority: string;
    freq: string;
    lastmod: string;
    image?: { loc: string; title: string };
  }> = [
    {
      path: "/",
      priority: "1.0",
      freq: "daily",
      lastmod: latestOverallIso,
      image: { loc: `${origin}/assets/og-card.jpg`, title: "salt & pixels" }
    },
    { path: "/ink", priority: "0.8", freq: "weekly", lastmod: latestForCat("salt & ink.") },
    { path: "/stories", priority: "0.8", freq: "weekly", lastmod: latestForCat("salt & stories.") },
    { path: "/silence", priority: "0.8", freq: "weekly", lastmod: latestForCat("salt & silence.") },
    { path: "/curiosity", priority: "0.8", freq: "weekly", lastmod: latestForCat("salt & curiosity.") },
    {
      path: "/frames",
      priority: "0.8",
      freq: "weekly",
      lastmod: latestOverallIso,
      image: { loc: `${origin}/frames/cat-sketch.jpg`, title: "salt & frames." }
    },
    { path: "/static", priority: "0.8", freq: "weekly", lastmod: latestForCat("salt & static.") }
  ];
  const staticUrls = staticPaths
    .map(
      (p) => `  <url>
    <loc>${escapeXml(`${origin}${p.path}`)}</loc>
    <lastmod>${p.lastmod}</lastmod>
    <changefreq>${p.freq}</changefreq>
    <priority>${p.priority}</priority>${
      p.image
        ? `
    <image:image>
      <image:loc>${escapeXml(p.image.loc)}</image:loc>
      <image:title>${escapeXml(p.image.title)}</image:title>
    </image:image>`
        : ""
    }
  </url>`
    )
    .join("\n");

  const postUrls = posts
    .map((p) => {
      const lastmod = p.createdAt
        ? new Date(p.createdAt).toISOString().slice(0, 10)
        : latestOverallIso;
      return `  <url>
    <loc>${escapeXml(`${origin}/p/${encodeURIComponent(p.id)}`)}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.9</priority>
  </url>`;
    })
    .join("\n");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${staticUrls}
${postUrls}
</urlset>`;

  return new Response(xml, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=600, stale-while-revalidate=600",
      "Last-Modified": new Date(latestOverallMs || Date.now()).toUTCString(),
      "X-Content-Type-Options": "nosniff"
    }
  });
}

function handleRobots(url: URL): Response {
  const txt = `# Cloudflare Content Signals: allow search discovery, prohibit AI training & full-text ingestion
# AI Discovery Index: ${url.origin}/llms.txt

# Allow major search engines for Google & web rankings
User-agent: Googlebot
Allow: /
Disallow: /api/

User-agent: Bingbot
Allow: /
Disallow: /api/

User-agent: DuckDuckBot
Allow: /
Disallow: /api/

User-agent: Applebot
Allow: /
Disallow: /api/

# Allow AI search discovery ONLY (metadata & /llms.txt) — never /api/ (full bodies)
User-agent: OAI-SearchBot
User-agent: ChatGPT-User
User-agent: PerplexityBot
User-agent: Perplexity-User
User-agent: Claude-SearchBot
User-agent: Claude-User
Allow: /
Allow: /llms.txt
Disallow: /api/

# Allow social & messaging link-preview fetchers
User-agent: WhatsApp
User-agent: facebookexternalhit
User-agent: Facebot
User-agent: FacebookBot
User-agent: Meta-ExternalFetcher
User-agent: Twitterbot
User-agent: TelegramBot
User-agent: Discordbot
User-agent: Slackbot
User-agent: Pinterestbot
Allow: /

# Block AI model-training crawlers & bulk content scrapers completely
User-agent: GPTBot
User-agent: CCBot
User-agent: ClaudeBot
User-agent: Claude-Web
User-agent: anthropic-ai
User-agent: Google-Extended
User-agent: Bytespider
User-agent: Amazonbot
User-agent: Meta-ExternalAgent
User-agent: meta-webindexer
User-agent: Applebot-Extended
User-agent: ElevenlabsCrawler
User-agent: Diffbot
User-agent: Omgilibot
User-agent: cohere-ai
User-agent: Cohere-training-data-crawler
User-agent: AI2Bot
User-agent: ImagesiftBot
User-agent: Timpibot
User-agent: Webzio-Extended
User-agent: PanguBot
User-agent: Scrapy
User-agent: AhrefsBot
User-agent: SemrushBot
User-agent: MJ12bot
User-agent: DotBot
User-agent: BLEXBot
User-agent: DataForSeoBot
User-agent: PetalBot
Disallow: /

# Default rule for other polite crawlers
User-agent: *
Content-Signal: ai-train=no, search=yes, ai-input=no
Allow: /
Disallow: /api/

Sitemap: ${url.origin}/sitemap.xml
`;
  return new Response(txt, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=3600"
    }
  });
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

type WeatherKind = "clear" | "cloudy" | "fog" | "rain" | "storm" | "snow";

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

async function handleVisitors(request: Request, url: URL, env: Env, clientIp: string): Promise<Response> {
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
          memoryVisitors += 1;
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

function checkCreatorNoteSafety(sender: string, text: string): string | null {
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

async function handleCreatorMessages(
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

function parseMusicLink(
  rawUrl: string
): { provider: "spotify" | "youtube"; trackId: string; canonicalUrl: string } | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");

    if (host === "open.spotify.com") {
      const m = parsed.pathname.match(/^\/(?:intl-[a-z]+\/)?track\/([a-zA-Z0-9]{10,32})/);
      if (!m) return null;
      return {
        provider: "spotify",
        trackId: m[1],
        canonicalUrl: `https://open.spotify.com/track/${m[1]}`
      };
    }

    if (host === "youtu.be") {
      const id = parsed.pathname.replace(/^\/+/, "").split("/")[0];
      if (!/^[a-zA-Z0-9_-]{11}$/.test(id)) return null;
      return {
        provider: "youtube",
        trackId: id,
        canonicalUrl: `https://www.youtube.com/watch?v=${id}`
      };
    }

    if (host === "youtube.com" || host === "m.youtube.com" || host === "music.youtube.com") {
      const id = parsed.searchParams.get("v") || "";
      if (!/^[a-zA-Z0-9_-]{11}$/.test(id)) return null;
      return {
        provider: "youtube",
        trackId: id,
        canonicalUrl: `https://www.youtube.com/watch?v=${id}`
      };
    }
  } catch {
    return null;
  }
  return null;
}

async function findItunesPreview(title: string, artist: string): Promise<string> {
  try {
    const q = `${title} ${artist}`.trim().slice(0, 80);
    if (!q) return "";
    const res = await fetch(
      `https://itunes.apple.com/search?media=music&entity=song&limit=1&term=${encodeURIComponent(q)}`
    );
    if (!res.ok) return "";
    const data = (await res.json()) as { results?: Array<{ previewUrl?: string }> };
    const p = data.results?.[0]?.previewUrl;
    return typeof p === "string" && p.startsWith("https://") ? p : "";
  } catch {
    return "";
  }
}

async function fetchMusicMeta(
  provider: "spotify" | "youtube",
  canonicalUrl: string
): Promise<{ title: string; artist: string; thumb: string; previewUrl: string }> {
  try {
    const oembedUrl =
      provider === "spotify"
        ? `https://open.spotify.com/oembed?url=${encodeURIComponent(canonicalUrl)}`
        : `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`;
    const res = await fetch(oembedUrl);
    if (!res.ok) throw new Error("oembed failed");
    const data = (await res.json()) as {
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
    };
    const title = String(data.title || "Untitled track").slice(0, 120);
    const artist = String(data.author_name || (provider === "spotify" ? "Spotify" : "YouTube")).slice(
      0,
      80
    );
    const previewUrl = await findItunesPreview(title, artist);
    return {
      title,
      artist,
      thumb:
        typeof data.thumbnail_url === "string" && data.thumbnail_url.startsWith("https://")
          ? data.thumbnail_url.slice(0, 300)
          : "",
      previewUrl
    };
  } catch {
    return {
      title: provider === "spotify" ? "Spotify track" : "YouTube video",
      artist: provider === "spotify" ? "Spotify" : "YouTube",
      thumb: "",
      previewUrl: ""
    };
  }
}

async function hashDailyIp(ip: string, dayKey: string): Promise<string> {
  const buf = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`jukebox:${dayKey}:${ip}`)
  );
  return Array.from(new Uint8Array(buf))
    .slice(0, 10)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function handleJukeboxPreview(
  request: Request,
  url: URL,
  clientIp: string
): Promise<Response> {
  if (request.method !== "GET") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }
  const rl = checkRateLimit(jukeboxPreviewRateMap, clientIp, 30, RATE_WINDOW_MS);
  if (!rl.allowed) {
    return jsonResponse({ error: "Rate limit exceeded." }, 429, {
      "Retry-After": String(rl.retryAfterSec)
    });
  }

  const deezerId = (url.searchParams.get("deezerId") || "").replace(/[^0-9]/g, "").slice(0, 20);
  const title = (url.searchParams.get("title") || "").trim().slice(0, 120);
  const artist = (url.searchParams.get("artist") || "").trim().slice(0, 100);

  // 1. Direct Deezer track lookup (returns a fresh signed preview URL)
  if (deezerId) {
    try {
      const r = await fetch(`https://api.deezer.com/track/${deezerId}`, {
        headers: { Accept: "application/json" }
      });
      if (r.ok) {
        const d = (await r.json()) as { preview?: string };
        if (typeof d.preview === "string" && d.preview.startsWith("https://")) {
          return jsonResponse({ previewUrl: d.preview }, 200, { "Cache-Control": "no-store" });
        }
      }
    } catch {
      // fall through
    }
  }

  // 2. Fallback: Deezer search by title + artist
  const q = `${title} ${artist}`.trim();
  if (q.length >= 2) {
    try {
      const r = await fetch(`https://api.deezer.com/search?limit=3&q=${encodeURIComponent(q)}`, {
        headers: { Accept: "application/json" }
      });
      if (r.ok) {
        const d = (await r.json()) as { data?: Array<{ preview?: string }> };
        const hit = (d.data || []).find(
          (item) => typeof item.preview === "string" && item.preview.startsWith("https://")
        );
        if (hit?.preview) {
          return jsonResponse({ previewUrl: hit.preview }, 200, { "Cache-Control": "no-store" });
        }
      }
    } catch {
      // fall through
    }

    // 3. Final fallback: iTunes preview (non-expiring audio-ssl.itunes.apple.com)
    const itunesUrl = await findItunesPreview(title, artist);
    if (itunesUrl) {
      return jsonResponse({ previewUrl: itunesUrl }, 200, { "Cache-Control": "no-store" });
    }
  }

  return jsonResponse({ previewUrl: "" }, 200, { "Cache-Control": "no-store" });
}

async function handleJukeboxSearch(request: Request, url: URL, clientIp: string): Promise<Response> {
  if (request.method !== "GET") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }
  const searchLimit = checkRateLimit(jukeboxSearchRateMap, clientIp, 20, RATE_WINDOW_MS);
  if (!searchLimit.allowed) {
    return jsonResponse({ error: "Too many searches — slow down a second." }, 429, {
      "Retry-After": String(searchLimit.retryAfterSec)
    });
  }
  const q = (url.searchParams.get("q") || "").trim().slice(0, 80);
  if (q.length < 2) {
    return jsonResponse({ results: [] });
  }

  // 1. Primary: Deezer public search API (free, no key, never blocks Cloudflare Workers IPs)
  try {
    const dzRes = await fetch(
      `https://api.deezer.com/search?limit=6&q=${encodeURIComponent(q)}`,
      { headers: { Accept: "application/json" } }
    );
    if (dzRes.ok) {
      const dzData = (await dzRes.json()) as {
        data?: Array<{
          id?: number;
          title?: string;
          link?: string;
          preview?: string;
          artist?: { name?: string };
          album?: { cover_medium?: string; cover_big?: string };
        }>;
      };
      const results = (dzData.data || [])
        .filter((r) => r.id && r.title && r.artist?.name)
        .map((r) => ({
          provider: "itunes" as const,
          trackId: `dz-${r.id}`,
          title: String(r.title).slice(0, 120),
          artist: String(r.artist?.name || "").slice(0, 80),
          thumb: String(r.album?.cover_medium || r.album?.cover_big || "").slice(0, 300),
          previewUrl: String(r.preview || "").slice(0, 360),
          url: String(r.link || "https://www.deezer.com/"),
          genre: ""
        }));
      if (results.length > 0) {
        return jsonResponse({ results }, 200, { "Cache-Control": "public, max-age=120, s-maxage=300" });
      }
    }
  } catch {
    // fall through to iTunes
  }

  // 2. Fallback: Apple iTunes Search API
  try {
    const res = await fetch(
      `https://itunes.apple.com/search?media=music&entity=song&limit=6&term=${encodeURIComponent(q)}`
    );
    if (!res.ok) return jsonResponse({ results: [] });
    const data = (await res.json()) as {
      results?: Array<{
        trackId?: number;
        trackName?: string;
        artistName?: string;
        primaryGenreName?: string;
        artworkUrl100?: string;
        previewUrl?: string;
        trackViewUrl?: string;
      }>;
    };
    const results = (data.results || [])
      .filter((r) => r.trackId && r.trackName && r.artistName)
      .map((r) => ({
        provider: "itunes" as const,
        trackId: String(r.trackId),
        title: String(r.trackName).slice(0, 120),
        artist: String(r.artistName).slice(0, 80),
        thumb: String(r.artworkUrl100 || "").replace("100x100bb", "200x200bb"),
        previewUrl: String(r.previewUrl || ""),
        url: String(r.trackViewUrl || `https://music.apple.com/`),
        genre: String(r.primaryGenreName || "").slice(0, 32)
      }));
    return jsonResponse({ results }, 200, { "Cache-Control": "public, max-age=120, s-maxage=300" });
  } catch {
    return jsonResponse({ results: [] });
  }
}

async function lookupItunesTrack(
  trackId: string
): Promise<{
  trackId: string;
  canonicalUrl: string;
  title: string;
  artist: string;
  thumb: string;
  genre: string;
} | null> {
  if (!/^\d{4,16}$/.test(trackId)) return null;
  try {
    const res = await fetch(`https://itunes.apple.com/lookup?id=${encodeURIComponent(trackId)}`);
    if (!res.ok) return null;
    const data = (await res.json()) as {
      results?: Array<{
        trackId?: number;
        trackName?: string;
        artistName?: string;
        primaryGenreName?: string;
        artworkUrl100?: string;
        previewUrl?: string;
        trackViewUrl?: string;
      }>;
    };
    const item = data.results?.[0];
    if (!item?.trackId || !item.trackName) return null;
    const preview = typeof item.previewUrl === "string" && item.previewUrl.startsWith("https://")
      ? item.previewUrl
      : "";
    const viewUrl = typeof item.trackViewUrl === "string" && item.trackViewUrl.startsWith("https://")
      ? item.trackViewUrl
      : `https://music.apple.com/`;
    // Store previewUrl|viewUrl cleanly in url column for itunes tracks
    const canonicalUrl = preview ? `${preview}|${viewUrl}` : viewUrl;
    return {
      trackId: String(item.trackId),
      canonicalUrl,
      title: String(item.trackName).slice(0, 120),
      artist: String(item.artistName || "Apple Music").slice(0, 80),
      thumb: String(item.artworkUrl100 || "").replace("100x100bb", "200x200bb").slice(0, 300),
      genre: String(item.primaryGenreName || "")
    };
  } catch {
    return null;
  }
}

const AI_VALID_MOODS = new Set([
  "happy",
  "romantic",
  "hype",
  "mellow",
  "dreamy",
  "nostalgic",
  "yearning",
  "latenight",
  "rain",
  "sad"
]);

function classifySongByGenre(genre = ""): string {
  // Fallback: store the clean raw iTunes genre so the client Mood Engine can infer mood
  return genre.trim().slice(0, 32);
}

async function classifySongMoodWithAI(
  env: Env,
  song: { title: string; artist: string; genre?: string; note?: string; toName?: string }
): Promise<{ tag: string; source: "ai" | "fallback" }> {
  const fallback = classifySongByGenre(song.genre || "");
  if (!env.AI) return { tag: fallback, source: "fallback" };

  const prompt = [
    "Classify this song's true emotional vibe into EXACTLY ONE category from these 10 options:",
    "- happy: upbeat, joyful, smiling, bright, sunny, playful, celebratory, feel-good",
    "- romantic: sweet love, crushing, tender affection, warm devotion, butterflies (happy/warm love, NOT sad)",
    "- hype: energetic, confident, driving beat, rock/rap/electronic banger, adrenaline, bold",
    "- mellow: cozy, warm, acoustic, soft, peaceful, unhurried, easygoing chill",
    "- dreamy: ethereal, floating, hazy, lush synth/shoegaze, stargazing, gentle wonder",
    "- nostalgic: warm throwback, old memories, bittersweet past, childhood/old summer vibes",
    "- yearning: aching longing, missing someone deeply, unrequited/distant love (ONLY use for painful longing, do NOT default to this)",
    "- latenight: 2am drive, moody midnight, dark alt-R&B/trap/pop (e.g. Chase Atlantic, The Weeknd), neon city lights, after-hours vibe",
    "- rain: rainy-day, overcast, lo-fi, stormy calm, grey afternoon window vibes",
    "- sad: heartbreak, grief, crying, lonely, heavy, devastating",
    "",
    "Important: Understand non-English song titles too (e.g. Sinhala, Hindi, Tamil, Korean, Japanese, Spanish). For example, Sinhala words like 'sina' / 'sinaha' mean smile/laughter (happy or romantic, not sad).",
    `Song: "${song.title}" by ${song.artist || "Unknown"}`,
    song.genre ? `Genre: ${song.genre}` : "",
    song.toName ? `Dedicated to: ${song.toName}` : "",
    song.note ? `Listener note: "${song.note}"` : "",
    "Reply with ONLY one lowercase word from: happy, romantic, hype, mellow, dreamy, nostalgic, yearning, latenight, rain, sad."
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const aiCall = env.AI.run("@cf/meta/llama-3.1-8b-instruct-fast", {
      messages: [
        {
          role: "system",
          content:
            "You are an expert multilingual music mood classifier. Reply with ONLY one lowercase word from: happy, romantic, hype, mellow, dreamy, nostalgic, yearning, latenight, rain, sad."
        },
        { role: "user", content: prompt }
      ],
      max_tokens: 10,
      temperature: 0.1
    });

    const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000));
    const result = (await Promise.race([aiCall, timeout])) as { response?: string } | null;
    const raw = String(result?.response || "").toLowerCase().trim();
    const match = raw.match(
      /\b(happy|romantic|hype|mellow|dreamy|nostalgic|yearning|latenight|rain|sad)\b/
    );
    if (match && AI_VALID_MOODS.has(match[1])) {
      console.log(`[jukebox:ai] "${song.title}" by ${song.artist} -> ${match[1]}`);
      return { tag: match[1], source: "ai" };
    }
    console.log(`[jukebox:ai] unparsed response "${raw}" -> fallback "${fallback}"`);
  } catch (err) {
    console.log(`[jukebox:ai] error -> fallback "${fallback}"`, String(err));
  }
  return { tag: fallback, source: "fallback" };
}

const VALID_SONG_TAGS = new Set([
  "happy",
  "mellow",
  "yearning",
  "sad",
  "late night",
  "drive",
  "rainy",
  "soft",
  "nostalgic",
  "upbeat"
]);

function packTrackMeta(toName: string, tag: string, note: string): string {
  const obj: Record<string, string> = {};
  if (toName) obj.t = toName;
  if (tag) obj.g = tag;
  if (note) obj.n = note;
  const keys = Object.keys(obj);
  if (keys.length === 0) return "";
  if (keys.length === 1 && obj.n) return obj.n;
  return JSON.stringify(obj);
}

function unpackTrackMeta(raw: string): {
  toName: string;
  tag: string;
  note: string;
} {
  if (raw && raw.startsWith("{")) {
    try {
      const p = JSON.parse(raw) as { t?: string; g?: string; n?: string };
      return {
        toName: String(p.t || ""),
        tag: String(p.g || ""),
        note: String(p.n || "")
      };
    } catch {
      // fall through
    }
  }
  return { toName: "", tag: "", note: raw || "" };
}

async function handleJukebox(
  request: Request,
  url: URL,
  env: Env,
  clientIp: string
): Promise<Response> {
  if (env.DB) await ensureSchema(env.DB);
  const dayKey = new Date().toISOString().slice(0, 10);

  if (request.method === "GET") {
    const reqDay = (url.searchParams.get("day") || "").trim();
    const isSpecificPastDay = /^\d{4}-\d{2}-\d{2}$/.test(reqDay) && reqDay < dayKey;
    const ipHash = await hashDailyIp(clientIp, dayKey);

    if (env.DB) {
      const [{ results }, todayRow] = await Promise.all([
        isSpecificPastDay
          ? env.DB.prepare(
              "SELECT id, provider, track_id, url, title, artist, thumb, note, created_at FROM jukebox WHERE day_key = ? ORDER BY created_at DESC LIMIT 60"
            )
              .bind(reqDay)
              .all<{
                id: string;
                provider: "spotify" | "youtube" | "itunes";
                track_id: string;
                url: string;
                title: string;
                artist: string;
                thumb: string;
                note: string;
                created_at: number;
              }>()
          : env.DB.prepare(
              "SELECT id, provider, track_id, url, title, artist, thumb, note, created_at FROM jukebox ORDER BY created_at DESC LIMIT 60"
            ).all<{
              id: string;
              provider: "spotify" | "youtube" | "itunes";
              track_id: string;
              url: string;
              title: string;
              artist: string;
              thumb: string;
              note: string;
              created_at: number;
            }>(),
        env.DB.prepare("SELECT id FROM jukebox WHERE day_key = ? AND ip_hash = ? LIMIT 1")
          .bind(dayKey, ipHash)
          .first<{ id: string }>()
      ]);

      return jsonResponse(
        {
          tracks: results.map((r) => {
            const m = unpackTrackMeta(r.note);
            return {
              id: r.id,
              provider: r.provider,
              trackId: r.track_id,
              url: r.url,
              title: r.title,
              artist: r.artist,
              thumb: r.thumb,
              toName: m.toName,
              tag: m.tag,
              note: m.note,
              createdAt: r.created_at
            };
          }),
          addedToday: Boolean(todayRow)
        },
        200,
        isSpecificPastDay
          ? { "Cache-Control": "public, max-age=300, s-maxage=3600" }
          : { "Cache-Control": "no-store" }
      );
    }

    const addedToday = memoryJukebox.some((t) => t.day_key === dayKey && t.ip_hash === ipHash);
    const list = isSpecificPastDay
      ? memoryJukebox.filter((t) => t.day_key === reqDay)
      : memoryJukebox;
    return jsonResponse({
      tracks: list.slice(0, 60).map((r) => {
        const m = unpackTrackMeta(r.note);
        return {
          id: r.id,
          provider: r.provider,
          trackId: r.track_id,
          url: r.url,
          title: r.title,
          artist: r.artist,
          thumb: r.thumb,
          toName: m.toName,
          tag: m.tag,
          note: m.note,
          createdAt: r.created_at
        };
      }),
      addedToday
    });
  }

  if (request.method === "POST") {
    if (!isSameOriginPost(request, url)) {
      return jsonResponse({ error: "Forbidden." }, 403);
    }

    const parsedBody = await readBoundedJson<{
      url?: string;
      itunesTrackId?: string;
      title?: string;
      artist?: string;
      thumb?: string;
      previewUrl?: string;
      viewUrl?: string;
      genre?: string;
      toName?: string;
      note?: string;
    }>(request, 2048);
    if (!parsedBody.ok) return jsonResponse({ error: parsedBody.error }, parsedBody.status);

    let provider: "spotify" | "youtube" | "itunes";
    let trackId: string;
    let canonicalUrl: string;
    let meta: { title: string; artist: string; thumb: string; genre?: string };

    if (parsedBody.data.itunesTrackId) {
      const tid = String(parsedBody.data.itunesTrackId).trim();
      if (!/^(?:dz-)?\d{4,16}$/.test(tid)) {
        return jsonResponse({ error: "Invalid song selection." }, 400);
      }
      const looked = tid.startsWith("dz-") ? null : await lookupItunesTrack(tid);
      if (looked) {
        provider = "itunes";
        trackId = looked.trackId;
        canonicalUrl = looked.canonicalUrl;
        meta = {
          title: looked.title,
          artist: looked.artist,
          thumb: looked.thumb,
          genre: looked.genre
        };
      } else {
        // Deezer or Apple fallback: strictly validate Apple or Deezer CDN URLs
        const cTitle = String(parsedBody.data.title || "").replace(/<[^>]*>/g, "").trim().slice(0, 120);
        const cArtist = String(parsedBody.data.artist || "").replace(/<[^>]*>/g, "").trim().slice(0, 80);
        if (!cTitle || !cArtist) {
          return jsonResponse({ error: "Couldn't verify that song. Try picking another result." }, 400);
        }
        const safePreview = (() => {
          try {
            const u = new URL(String(parsedBody.data.previewUrl || ""));
            const okHost =
              u.hostname === "audio-ssl.itunes.apple.com" || u.hostname.endsWith(".dzcdn.net");
            return u.protocol === "https:" && okHost ? u.toString().slice(0, 360) : "";
          } catch {
            return "";
          }
        })();
        const safeView = (() => {
          try {
            const u = new URL(String(parsedBody.data.viewUrl || ""));
            const okHost =
              u.hostname === "music.apple.com" ||
              u.hostname === "itunes.apple.com" ||
              u.hostname === "www.deezer.com" ||
              u.hostname === "deezer.com";
            return u.protocol === "https:" && okHost
              ? u.toString().slice(0, 300)
              : "https://www.deezer.com/";
          } catch {
            return "https://www.deezer.com/";
          }
        })();
        const safeThumb = (() => {
          try {
            const u = new URL(String(parsedBody.data.thumb || ""));
            const okHost =
              u.hostname.endsWith(".mzstatic.com") || u.hostname.endsWith(".dzcdn.net");
            return u.protocol === "https:" && okHost ? u.toString().slice(0, 300) : "";
          } catch {
            return "";
          }
        })();
        provider = "itunes";
        trackId = tid;
        canonicalUrl = safePreview ? `${safePreview}|${safeView}` : safeView;
        meta = {
          title: cTitle,
          artist: cArtist,
          thumb: safeThumb,
          genre: String(parsedBody.data.genre || "").replace(/<[^>]*>/g, "").trim().slice(0, 32)
        };
      }
    } else {
      const music = parseMusicLink(String(parsedBody.data.url || ""));
      if (!music) {
        return jsonResponse(
          { error: "Search for a song or paste a direct Spotify / YouTube link." },
          400
        );
      }
      provider = music.provider;
      trackId = music.trackId;
      const fetched = await fetchMusicMeta(music.provider, music.canonicalUrl);
      canonicalUrl = fetched.previewUrl
        ? `${fetched.previewUrl}|${music.canonicalUrl}`
        : music.canonicalUrl;
      meta = { title: fetched.title, artist: fetched.artist, thumb: fetched.thumb };
    }

    const rawTo = String(parsedBody.data.toName || "")
      .trim()
      .replace(/^to\s+/i, "")
      .slice(0, 32);
    const rawNote = String(parsedBody.data.note || "").trim().slice(0, 80);

    if (rawTo) {
      const toErr = checkCreatorNoteSafety(rawTo, "");
      if (toErr) return jsonResponse({ error: toErr }, 400);
    }
    if (rawNote) {
      const noteErr = checkCreatorNoteSafety("", rawNote);
      if (noteErr) return jsonResponse({ error: noteErr }, 400);
    }

    const cleanTo = sanitizeDbText(rawTo, 32);
    const cleanNote = sanitizeDbText(rawNote, 80);
    const moodResult = await classifySongMoodWithAI(env, {
      title: meta.title,
      artist: meta.artist,
      genre: meta.genre || "",
      note: cleanNote,
      toName: cleanTo
    });
    const cleanTag = moodResult.tag;
    const packedNote = packTrackMeta(cleanTo, cleanTag, cleanNote);

    const ipHash = await hashDailyIp(clientIp, dayKey);
    const authHeader = request.headers.get("Authorization") || "";
    const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    const isAdminAuthor = bearer ? Boolean(await verifySessionToken(bearer, env)) : false;

    if (env.DB) {
      if (!isAdminAuthor) {
        // Global daily write cap (50 songs/day) prevents botnet D1 storage exhaustion
        const globalToday = await env.DB.prepare(
          "SELECT COUNT(*) as total FROM jukebox WHERE day_key = ?"
        )
          .bind(dayKey)
          .first<{ total: number }>();
        if ((globalToday?.total ?? 0) >= 50) {
          return jsonResponse({ error: "Playlist is full for today — come back tomorrow." }, 429);
        }

        const alreadyToday = await env.DB.prepare(
          "SELECT id FROM jukebox WHERE day_key = ? AND ip_hash = ? LIMIT 1"
        )
          .bind(dayKey, ipHash)
          .first<{ id: string }>();
        if (alreadyToday) {
          return jsonResponse(
            { error: "You already dropped a song today — come back tomorrow for another spin." },
            429
          );
        }
      }
      const dup = await env.DB.prepare(
        "SELECT id FROM jukebox WHERE provider = ? AND track_id = ? LIMIT 1"
      )
        .bind(provider, trackId)
        .first<{ id: string }>();
      if (dup) {
        return jsonResponse({ error: "That track is already on the playlist!" }, 409);
      }
    } else {
      if (!isAdminAuthor && memoryJukebox.some((t) => t.day_key === dayKey && t.ip_hash === ipHash)) {
        return jsonResponse(
          { error: "You already dropped a song today — come back tomorrow for another spin." },
          429
        );
      }
      if (memoryJukebox.some((t) => t.provider === provider && t.track_id === trackId)) {
        return jsonResponse({ error: "That track is already on the playlist!" }, 409);
      }
    }

    const id = `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const createdAt = Date.now();

    if (env.DB) {
      await env.DB.prepare(
        "INSERT INTO jukebox (id, provider, track_id, url, title, artist, thumb, note, day_key, ip_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
      )
        .bind(
          id,
          provider,
          trackId,
          canonicalUrl,
          meta.title,
          meta.artist,
          meta.thumb,
          packedNote,
          dayKey,
          ipHash,
          createdAt
        )
        .run();
    } else {
      memoryJukebox.unshift({
        id,
        provider,
        track_id: trackId,
        url: canonicalUrl,
        title: meta.title,
        artist: meta.artist,
        thumb: meta.thumb,
        note: packedNote,
        day_key: dayKey,
        ip_hash: ipHash,
        created_at: createdAt
      });
    }

    return jsonResponse(
      {
        track: {
          id,
          provider,
          trackId,
          url: canonicalUrl,
          title: meta.title,
          artist: meta.artist,
          thumb: meta.thumb,
          toName: cleanTo,
          tag: cleanTag,
          note: cleanNote,
          createdAt
        },
        moodSource: moodResult.source,
        addedToday: true
      },
      201
    );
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
      "SELECT id, issue, category, date, read_time, title, excerpt, body_json, published, nsfw, cover_image, layout, created_at FROM posts WHERE published = 1 ORDER BY created_at DESC LIMIT 200"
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
  if (request.method !== "GET" && !isSameOriginPost(request, url)) {
    return jsonResponse({ error: "Forbidden." }, 403);
  }

  // POST /api/admin/login — email + password login for the 2 allowlisted accounts
  if (url.pathname === "/api/admin/login" && request.method === "POST") {
    const hasAnySecret = Boolean(
      env.PASS_SAHAN?.trim() || env.PASS_SENALI?.trim() || env.ADMIN_TOKEN?.trim()
    );
    if (!hasAnySecret) {
      return jsonResponse({ error: "Sign-in is currently unavailable." }, 503);
    }

    const failEntry = adminFailRateMap.get(clientIp);
    if (failEntry && Date.now() <= failEntry.resetAt && failEntry.count >= 10) {
      const retryAfterSec = Math.max(1, Math.ceil((failEntry.resetAt - Date.now()) / 1000));
      return jsonResponse(
        { error: "Too many failed sign-in attempts. Try again in a few minutes." },
        429,
        { "Retry-After": String(retryAfterSec) }
      );
    }

    const parsed = await readBoundedJson<{ email?: string; password?: string }>(request);
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);

    const email = String(parsed.data.email || "").trim().toLowerCase();
    const password = String(parsed.data.password || "").trim();
    const account = ALLOWED_ACCOUNTS[email];

    if (!account) {
      checkRateLimit(adminFailRateMap, clientIp, 5, 15 * 60_000);
      return jsonResponse({ error: "Invalid credentials." }, 401);
    }

    const expectedPass = env[account.secretKey]?.trim() || env.ADMIN_TOKEN?.trim();
    if (!expectedPass) {
      return jsonResponse({ error: "Sign-in is currently unavailable." }, 503);
    }

    if (!password || !timingSafeEqual(password, expectedPass)) {
      checkRateLimit(adminFailRateMap, clientIp, 5, 15 * 60_000);
      return jsonResponse({ error: "Invalid credentials." }, 401);
    }

    adminFailRateMap.delete(clientIp);
    const token = await issueSessionToken(email, account.name, env);
    if (!token) return jsonResponse({ error: "Could not create session." }, 500);
    return jsonResponse({ token, user: { email, name: account.name } });
  }

  const session = await checkAdminSession(request, env);
  if ("error" in session) return session.error;

  if (url.pathname === "/api/admin/me" && request.method === "GET") {
    return jsonResponse({ user: session.user });
  }

  if (env.DB) await ensureSchema(env.DB);

  // GET /api/admin/messages — private inbox for the creators
  if (url.pathname === "/api/admin/messages" && request.method === "GET") {
    if (env.DB) {
      const { results } = await env.DB.prepare(
        "SELECT id, sender, text, read, created_at FROM messages ORDER BY created_at DESC LIMIT 200"
      ).all<{ id: string; sender: string; text: string; read: number; created_at: number }>();
      return jsonResponse({
        messages: results.map((m) => ({
          id: m.id,
          sender: m.sender,
          text: m.text,
          read: m.read === 1,
          createdAt: m.created_at
        }))
      });
    }
    return jsonResponse({
      messages: memoryMessages.map((m) => ({
        id: m.id,
        sender: m.sender,
        text: m.text,
        read: m.read === 1,
        createdAt: m.created_at
      }))
    });
  }

  const msgMatch = url.pathname.match(/^\/api\/admin\/messages\/([a-zA-Z0-9_-]{1,64})$/);
  if (msgMatch) {
    const mid = msgMatch[1];
    if (request.method === "PATCH") {
      if (env.DB) {
        await env.DB.prepare("UPDATE messages SET read = 1 WHERE id = ?").bind(mid).run();
      } else {
        const item = memoryMessages.find((m) => m.id === mid);
        if (item) item.read = 1;
      }
      return jsonResponse({ ok: true });
    }
    if (request.method === "DELETE") {
      if (env.DB) {
        await env.DB.prepare("DELETE FROM messages WHERE id = ?").bind(mid).run();
      } else {
        const idx = memoryMessages.findIndex((m) => m.id === mid);
        if (idx >= 0) memoryMessages.splice(idx, 1);
      }
      return jsonResponse({ deleted: mid });
    }
  }

  const jukeboxAdminMatch = url.pathname.match(/^\/api\/admin\/jukebox\/([a-zA-Z0-9_-]{1,64})$/);
  if (jukeboxAdminMatch && request.method === "DELETE") {
    const tid = jukeboxAdminMatch[1];
    if (env.DB) {
      await env.DB.prepare("DELETE FROM jukebox WHERE id = ?").bind(tid).run();
    } else {
      const idx = memoryJukebox.findIndex((t) => t.id === tid);
      if (idx >= 0) memoryJukebox.splice(idx, 1);
    }
    return jsonResponse({ deleted: tid });
  }

  // GET /api/admin/posts — list all posts including drafts
  if (url.pathname === "/api/admin/posts" && request.method === "GET") {
    if (env.DB) {
      const { results } = await env.DB.prepare(
        "SELECT id, issue, category, date, read_time, title, excerpt, body_json, published, nsfw, cover_image, layout, created_at FROM posts ORDER BY created_at DESC LIMIT 300"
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
      nsfw?: boolean;
      coverImage?: string;
      layout?: string;
    }>(request, MAX_CMS_POST_BYTES);
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);

    const title = String(parsed.data.title || "").trim().slice(0, 180);
    const category = String(parsed.data.category || "").trim();
    if (category === "salt & frames.") {
      return jsonResponse(
        { error: "salt & frames. is handled through Pinterest — pin photos to your synced board instead." },
        400
      );
    }
    // Strip any D1/data-URI embedded images while allowing zero-storage external HTTPS & /frames/ image URLs
    const body = parseBodyParagraphs(parsed.data.body)
      .map((p) => p.replace(/!\[[^\]]*\]\((?:\/api\/media\/[^)]*|data:[^)]*)\)/gi, "").trim())
      .filter(Boolean);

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
    const nsfw = parsed.data.nsfw === true ? 1 : 0;
    const coverImage = sanitizeCoverImageUrl(parsed.data.coverImage);
    const layout = sanitizeArticleLayout(parsed.data.layout);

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
        "INSERT INTO posts (id, issue, category, date, read_time, title, excerpt, body_json, published, nsfw, cover_image, layout, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
      )
        .bind(
          id,
          issue,
          category,
          date,
          readTime,
          title,
          excerpt,
          JSON.stringify(body),
          published,
          nsfw,
          coverImage,
          layout,
          createdAt
        )
        .run();
      const row = await env.DB.prepare(
        "SELECT id, issue, category, date, read_time, title, excerpt, body_json, published, nsfw, cover_image, layout, created_at FROM posts WHERE id = ?"
      )
        .bind(id)
        .first<DbPostRow>();
      publishedPostsCache = null;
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
      nsfw,
      cover_image: coverImage,
      layout,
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
        nsfw?: boolean;
        coverImage?: string;
        layout?: string;
      }>(request, MAX_CMS_POST_BYTES);
      if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);

      const title = String(parsed.data.title || "").trim().slice(0, 180);
      const category = String(parsed.data.category || "").trim();
      if (category === "salt & frames.") {
        return jsonResponse(
          { error: "salt & frames. is handled through Pinterest — pin photos to your synced board instead." },
          400
        );
      }
      // Strip any D1/data-URI embedded images while allowing zero-storage external HTTPS & /frames/ image URLs
      const body = parseBodyParagraphs(parsed.data.body)
        .map((p) => p.replace(/!\[[^\]]*\]\((?:\/api\/media\/[^)]*|data:[^)]*)\)/gi, "").trim())
        .filter(Boolean);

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
      const nsfw = parsed.data.nsfw === true ? 1 : 0;
      const coverImage = sanitizeCoverImageUrl(parsed.data.coverImage);
      const layout = sanitizeArticleLayout(parsed.data.layout);

      if (env.DB) {
        await env.DB.prepare(
          "UPDATE posts SET issue = ?, category = ?, date = ?, read_time = ?, title = ?, excerpt = ?, body_json = ?, published = ?, nsfw = ?, cover_image = ?, layout = ? WHERE id = ?"
        )
          .bind(issue, category, date, readTime, title, excerpt, JSON.stringify(body), published, nsfw, coverImage, layout, id)
          .run();
        const row = await env.DB.prepare(
          "SELECT id, issue, category, date, read_time, title, excerpt, body_json, published, nsfw, cover_image, layout, created_at FROM posts WHERE id = ?"
        )
          .bind(id)
          .first<DbPostRow>();
        if (!row) return jsonResponse({ error: "Post not found." }, 404);
        publishedPostsCache = null;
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
        published,
        nsfw,
        cover_image: coverImage,
        layout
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
        publishedPostsCache = null;
        return jsonResponse({ deleted: id });
      }
      memoryPosts.delete(id);
      return jsonResponse({ deleted: id });
    }
  }

  if (url.pathname === "/api/admin/media" && request.method === "POST") {
    return jsonResponse(
      { error: "Image uploads are disabled — salt & frames. is handled through Pinterest." },
      403
    );
  }

  if (url.pathname === "/api/admin/visitors/reset" && request.method === "POST") {
    if (env.DB) {
      await ensureSchema(env.DB);
      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO meta (key, value) VALUES ('visitors', '0') ON CONFLICT(key) DO UPDATE SET value = '0'"
        ),
        env.DB.prepare("DELETE FROM visitors_daily")
      ]);
    }
    recentVisitors.clear();
    memoryVisitors = 0;
    return jsonResponse({ count: 0 });
  }

  if (url.pathname === "/api/admin/pinterest" && request.method === "GET") {
    const source = await getSavedPinterestSource(env);
    return jsonResponse({ source });
  }

  if (url.pathname === "/api/admin/pinterest" && request.method === "POST") {
    const parsed = await readBoundedJson<{ source?: unknown }>(request, 1024);
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
    let raw = String(parsed.data.source || "").trim();
    // Auto-resolve pin.it shortlinks (e.g. https://pin.it/78fL4BKFT) safely
    if (/^https?:\/\/pin\.it\/[a-zA-Z0-9_-]{3,32}\/?$/i.test(raw)) {
      try {
        const resolved = await fetch(raw, {
          method: "GET",
          redirect: "follow",
          headers: { "User-Agent": "Mozilla/5.0" }
        });
        if (resolved.url) raw = resolved.url;
      } catch {
        // fall through to validation
      }
    }
    let normalizedSource = "";
    if (raw) {
      const norm = normalizePinterestInput(raw);
      if (!norm) {
        return jsonResponse(
          { error: "Enter a valid Pinterest username or board URL (e.g. https://www.pinterest.com/you/board/)." },
          400
        );
      }
      normalizedSource = norm.sourceUrl;
    }
    if (env.DB) {
      await ensureSchema(env.DB);
      await env.DB.prepare(
        "INSERT INTO meta (key, value) VALUES ('pinterest_source', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
      )
        .bind(normalizedSource)
        .run();
    } else {
      memoryPinterestSource = normalizedSource;
    }
    pinterestCache = null;
    return jsonResponse({ source: normalizedSource });
  }

  if (url.pathname === "/api/admin/proofread" && request.method === "POST") {
    const parsed = await readBoundedJson<{
      title?: unknown;
      excerpt?: unknown;
      bodyText?: unknown;
    }>(request, 24_576);
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);

    const title = String(parsed.data.title || "").slice(0, 200);
    const excerpt = String(parsed.data.excerpt || "").slice(0, 320);
    const bodyText = String(parsed.data.bodyText || "").slice(0, 20_000);

    if (!title.trim() && !excerpt.trim() && !bodyText.trim()) {
      return jsonResponse({ error: "Write something first." }, 400);
    }

    // Protect code blocks and image markdown lines so AI never alters them
    const placeholders: string[] = [];
    const shield = (text: string) =>
      text
        .replace(/```[\s\S]*?```/g, (m) => {
          const idx = placeholders.push(m) - 1;
          return `[[PROTECTED_${idx}]]`;
        })
        .replace(/^!\[[^\]]*\]\([^)]*\)$/gm, (m) => {
          const idx = placeholders.push(m) - 1;
          return `[[PROTECTED_${idx}]]`;
        });
    const unshield = (text: string) =>
      text.replace(/\[\[PROTECTED_(\d+)\]\]/g, (_m, n) => placeholders[Number(n)] ?? _m);

    const localFix = (input: string) => {
      const map: Record<string, string> = {
        cant: "can't",
        dont: "don't",
        wont: "won't",
        didnt: "didn't",
        doesnt: "doesn't",
        isnt: "isn't",
        arent: "aren't",
        wasnt: "wasn't",
        werent: "weren't",
        havent: "haven't",
        hasnt: "hasn't",
        hadnt: "hadn't",
        wouldnt: "wouldn't",
        couldnt: "couldn't",
        shouldnt: "shouldn't",
        im: "I'm",
        ive: "I've",
        youre: "you're",
        theyre: "they're",
        thats: "that's",
        theres: "there's",
        heres: "here's",
        whats: "what's",
        whos: "who's",
        lets: "let's"
      };
      return input.replace(/\b([a-zA-Z]+)\b/g, (word) => {
        const lower = word.toLowerCase();
        const rep = map[lower];
        if (!rep) return word;
        if (rep.startsWith("I'")) return rep;
        return word[0] === word[0].toUpperCase()
          ? rep[0].toUpperCase() + rep.slice(1)
          : rep;
      });
    };

    const shieldedBody = shield(bodyText);

    if (!env.AI) {
      return jsonResponse({
        title: localFix(title),
        excerpt: localFix(excerpt),
        bodyText: unshield(localFix(shieldedBody)),
        engine: "local"
      });
    }

    const proofreadOne = async (text: string, maxTokens: number): Promise<string> => {
      if (!text.trim()) return text;
      try {
        const res = (await env.AI!.run("@cf/meta/llama-3.1-8b-instruct-fast", {
          messages: [
            {
              role: "system",
              content:
                "You are a gentle copy-editor for a personal blog. Fix ONLY spelling typos, missing apostrophes/contractions (e.g. cant -> can't, dont -> don't, im -> I'm, its vs it's, were vs we're), and obvious punctuation errors. NEVER rewrite sentences, NEVER change the author's voice, tone, slang, or lowercase aesthetic, NEVER add or remove line breaks or paragraphs, and NEVER touch markdown markers (>, ##, !, -, ---) or [[PROTECTED_N]] tokens. Return ONLY the corrected text with zero commentary."
            },
            { role: "user", content: text }
          ],
          max_tokens: maxTokens,
          temperature: 0.05
        })) as { response?: string } | null;
        const out = String(res?.response || "").trim();
        // Guard against hallucinated chatter or truncation
        if (out && out.length >= text.trim().length * 0.65 && out.length <= text.trim().length * 1.35) {
          return out;
        }
      } catch {
        // fall through to localFix
      }
      return localFix(text);
    };

    const [fixedTitle, fixedExcerpt, fixedBody] = await Promise.all([
      proofreadOne(title, 120),
      proofreadOne(excerpt, 180),
      proofreadOne(shieldedBody, Math.min(2048, Math.max(256, Math.ceil(shieldedBody.length / 2))))
    ]);

    return jsonResponse({
      title: fixedTitle,
      excerpt: fixedExcerpt,
      bodyText: unshield(fixedBody),
      engine: "ai"
    });
  }

  return jsonResponse({ error: "Not found." }, 404);
}

const OG_WARM_PALETTES: Record<
  string,
  Array<{ bg: [number, number, number]; bgAlt: [number, number, number]; c1: [number, number, number]; c2: [number, number, number]; c3: [number, number, number] }>
> = {
  "salt & ink.": [
    { bg: [246, 233, 200], bgAlt: [238, 215, 159], c1: [217, 142, 43], c2: [239, 192, 90], c3: [249, 214, 137] },
    { bg: [245, 234, 214], bgAlt: [232, 209, 176], c1: [190, 107, 59], c2: [229, 165, 107], c3: [246, 204, 152] }
  ],
  "salt & stories.": [
    { bg: [246, 223, 219], bgAlt: [235, 197, 191], c1: [201, 91, 107], c2: [234, 150, 158], c3: [247, 197, 168] },
    { bg: [247, 228, 212], bgAlt: [235, 202, 179], c1: [200, 109, 75], c2: [232, 162, 122], c3: [245, 206, 158] }
  ],
  "salt & silence.": [
    { bg: [242, 223, 150], bgAlt: [230, 199, 106], c1: [216, 123, 74], c2: [123, 174, 127], c3: [152, 196, 223] },
    { bg: [227, 238, 242], bgAlt: [202, 223, 232], c1: [78, 131, 163], c2: [226, 167, 111], c3: [155, 198, 218] }
  ],
  "salt & curiosity.": [
    { bg: [245, 225, 206], bgAlt: [234, 199, 170], c1: [206, 102, 66], c2: [233, 159, 120], c3: [242, 201, 125] },
    { bg: [242, 234, 214], bgAlt: [225, 212, 180], c1: [180, 122, 56], c2: [217, 178, 108], c3: [155, 184, 140] }
  ],
  "salt & frames.": [
    { bg: [228, 239, 225], bgAlt: [205, 224, 201], c1: [82, 133, 92], c2: [150, 194, 155], c3: [232, 204, 134] }
  ],
  "salt & static.": [
    { bg: [234, 229, 245], bgAlt: [215, 206, 235], c1: [115, 92, 168], c2: [178, 155, 224], c3: [232, 166, 184] }
  ]
};

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)), false);
  return out;
}

// Crisp 5x7 pixel bitmap glyphs for the OG title card ("salt & pixels" + room name)
const PIXEL_FONT_5X7: Record<string, string[]> = {
  a: ["00000", "00000", "01110", "00001", "01111", "10001", "01111"],
  b: ["10000", "10000", "11110", "10001", "10001", "10001", "11110"],
  c: ["00000", "00000", "01110", "10001", "10000", "10001", "01110"],
  d: ["00001", "00001", "01111", "10001", "10001", "10001", "01111"],
  e: ["00000", "00000", "01110", "10001", "11111", "10000", "01110"],
  f: ["00110", "01001", "01000", "11110", "01000", "01000", "01000"],
  g: ["00000", "01111", "10001", "10001", "01111", "00001", "01110"],
  h: ["10000", "10000", "10110", "11001", "10001", "10001", "10001"],
  i: ["00100", "00000", "01100", "00100", "00100", "00100", "01110"],
  j: ["00010", "00000", "00110", "00010", "00010", "10010", "01100"],
  k: ["10000", "10000", "10010", "10100", "11000", "10100", "10010"],
  l: ["01100", "00100", "00100", "00100", "00100", "00100", "01110"],
  m: ["00000", "00000", "11010", "10101", "10101", "10001", "10001"],
  n: ["00000", "00000", "10110", "11001", "10001", "10001", "10001"],
  o: ["00000", "00000", "01110", "10001", "10001", "10001", "01110"],
  p: ["00000", "00000", "11110", "10001", "11110", "10000", "10000"],
  q: ["00000", "00000", "01111", "10001", "01111", "00001", "00001"],
  r: ["00000", "00000", "10110", "11001", "10000", "10000", "10000"],
  s: ["00000", "00000", "01111", "10000", "01110", "00001", "11110"],
  t: ["01000", "01000", "11110", "01000", "01000", "01001", "00110"],
  u: ["00000", "00000", "10001", "10001", "10001", "10011", "01101"],
  v: ["00000", "00000", "10001", "10001", "10001", "01010", "00100"],
  w: ["00000", "00000", "10001", "10001", "10101", "10101", "01010"],
  x: ["00000", "00000", "10001", "01010", "00100", "01010", "10001"],
  y: ["00000", "00000", "10001", "10001", "01111", "00001", "01110"],
  z: ["00000", "00000", "11111", "00010", "00100", "01000", "11111"],
  "&": ["01100", "10010", "10100", "01000", "10101", "10010", "01101"],
  ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
  " ": ["000", "000", "000", "000", "000", "000", "000"]
};

const PIXEL_SUN_7X7 = [
  "0001000",
  "1000001",
  "0011100",
  "0011100",
  "0011100",
  "1000001",
  "0001000"
];

function blendPixelRgb(
  raw: Uint8Array,
  stride: number,
  W: number,
  H: number,
  x: number,
  y: number,
  col: [number, number, number],
  alpha: number
) {
  if (x < 0 || x >= W || y < 0 || y >= H) return;
  const idx = y * stride + 1 + x * 3;
  raw[idx] = Math.round(raw[idx] + (col[0] - raw[idx]) * alpha);
  raw[idx + 1] = Math.round(raw[idx + 1] + (col[1] - raw[idx + 1]) * alpha);
  raw[idx + 2] = Math.round(raw[idx + 2] + (col[2] - raw[idx + 2]) * alpha);
}

function drawRoundedCardOverlay(
  raw: Uint8Array,
  stride: number,
  W: number,
  H: number,
  cx: number,
  cy: number,
  cw: number,
  ch: number,
  r: number
) {
  const x0 = Math.round(cx - cw / 2);
  const y0 = Math.round(cy - ch / 2);
  const x1 = x0 + cw;
  const y1 = y0 + ch;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      let dx = 0;
      let dy = 0;
      if (x < x0 + r) dx = x0 + r - x;
      else if (x >= x1 - r) dx = x - (x1 - r - 1);
      if (y < y0 + r) dy = y0 + r - y;
      else if (y >= y1 - r) dy = y - (y1 - r - 1);
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > r) continue;
      const isBorder = dist > r - 1.4 || x === x0 || x === x1 - 1 || y === y0 || y === y1 - 1;
      if (isBorder) {
        blendPixelRgb(raw, stride, W, H, x, y, [44, 38, 30], 0.16);
      } else {
        blendPixelRgb(raw, stride, W, H, x, y, [250, 247, 240], 0.86);
      }
    }
  }
}

function measurePixelText(text: string, scale: number): number {
  const lower = text.toLowerCase();
  let width = 0;
  for (let i = 0; i < lower.length; i++) {
    const g = PIXEL_FONT_5X7[lower[i]] || PIXEL_FONT_5X7[" "];
    width += g[0].length * scale;
    if (i < lower.length - 1) width += scale;
  }
  return width;
}

function drawPixelText(
  raw: Uint8Array,
  stride: number,
  W: number,
  H: number,
  text: string,
  startX: number,
  startY: number,
  scale: number,
  col: [number, number, number]
) {
  const lower = text.toLowerCase();
  let curX = Math.round(startX);
  for (let i = 0; i < lower.length; i++) {
    const g = PIXEL_FONT_5X7[lower[i]] || PIXEL_FONT_5X7[" "];
    for (let gy = 0; gy < g.length; gy++) {
      const row = g[gy];
      for (let gx = 0; gx < row.length; gx++) {
        if (row[gx] === "1") {
          for (let sy = 0; sy < scale; sy++) {
            for (let sx = 0; sx < scale; sx++) {
              blendPixelRgb(raw, stride, W, H, curX + gx * scale + sx, startY + gy * scale + sy, col, 1);
            }
          }
        }
      }
    }
    curX += (g[0].length + 1) * scale;
  }
}

function drawPixelSun(
  raw: Uint8Array,
  stride: number,
  W: number,
  H: number,
  startX: number,
  startY: number,
  scale: number,
  col: [number, number, number]
) {
  for (let gy = 0; gy < PIXEL_SUN_7X7.length; gy++) {
    const row = PIXEL_SUN_7X7[gy];
    for (let gx = 0; gx < row.length; gx++) {
      if (row[gx] === "1") {
        for (let sy = 0; sy < scale; sy++) {
          for (let sx = 0; sx < scale; sx++) {
            blendPixelRgb(raw, stride, W, H, startX + gx * scale + sx, startY + gy * scale + sy, col, 1);
          }
        }
      }
    }
  }
}

async function generateWarmLavaPng(seedText: string, category: string): Promise<Uint8Array> {
  const W = 600;
  const H = 315;
  let seed = 2166136261;
  const full = `${category}:${seedText || "salt-and-pixels"}`;
  for (let i = 0; i < full.length; i++) {
    seed ^= full.charCodeAt(i);
    seed = Math.imul(seed, 16777619);
  }
  seed = Math.abs(seed);

  const rand = (step: number) => {
    let x = (seed + step * 374761393) | 0;
    x = Math.imul(x ^ (x >>> 13), 1274126177);
    x = x ^ (x >>> 16);
    return (x >>> 0) / 4294967295;
  };

  const list = OG_WARM_PALETTES[category] || OG_WARM_PALETTES["salt & silence."];
  const pal = list[seed % list.length];
  const colors = [pal.c1, pal.c2, pal.c3, pal.c1, pal.c2];
  const blobs = Array.from({ length: 5 }, (_, i) => {
    const r1 = rand(i * 7 + 1);
    const r2 = rand(i * 7 + 2);
    const r3 = rand(i * 7 + 3);
    const r4 = rand(i * 7 + 4);
    const radius = 95 + r3 * 125;
    return {
      cx: 80 + r1 * (W - 160),
      cy: 45 + r2 * (H - 90),
      invR2: 1 / (radius * radius),
      col: colors[i % colors.length],
      op: 0.56 + r4 * 0.28
    };
  });

  // Raw PNG scanlines: 1 filter byte (0) + W*3 RGB bytes per row
  const stride = 1 + W * 3;
  const raw = new Uint8Array(stride * H);
  for (let y = 0; y < H; y++) {
    const rowOff = y * stride;
    raw[rowOff] = 0;
    const ny = y / H;
    for (let x = 0; x < W; x++) {
      const t = (x / W + ny) * 0.5;
      let r = pal.bg[0] + (pal.bgAlt[0] - pal.bg[0]) * t;
      let g = pal.bg[1] + (pal.bgAlt[1] - pal.bg[1]) * t;
      let b = pal.bg[2] + (pal.bgAlt[2] - pal.bg[2]) * t;

      for (let i = 0; i < blobs.length; i++) {
        const bl = blobs[i];
        const dx = x - bl.cx;
        const dy = y - bl.cy;
        const d2 = (dx * dx + dy * dy) * bl.invR2;
        if (d2 < 1) {
          // Smooth cubic falloff for creamy lava-lamp edges
          const fall = (1 - d2) * (1 - d2) * bl.op;
          r += (bl.col[0] - r) * fall;
          g += (bl.col[1] - g) * fall;
          b += (bl.col[2] - b) * fall;
        }
      }

      const idx = rowOff + 1 + x * 3;
      raw[idx] = r < 0 ? 0 : r > 255 ? 255 : r | 0;
      raw[idx + 1] = g < 0 ? 0 : g > 255 ? 255 : g | 0;
      raw[idx + 2] = b < 0 ? 0 : b > 255 ? 255 : b | 0;
    }
  }

  // Stamp centered frosted paper title card with pixel sun + "salt & pixels" + room name
  const titleText = "salt & pixels";
  const titleScale = 4;
  const sunScale = 3;
  const sunW = 7 * sunScale;
  const sunGap = 14;
  const titleW = measurePixelText(titleText, titleScale);
  const rowW = sunW + sunGap + titleW;
  const cardW = Math.min(W - 64, Math.max(rowW + 76, 360));
  const cardH = category ? 106 : 82;
  const cardCx = Math.round(W / 2);
  const cardCy = Math.round(H / 2);

  drawRoundedCardOverlay(raw, stride, W, H, cardCx, cardCy, cardW, cardH, 16);

  const inkCol: [number, number, number] = [34, 30, 24];
  const mutedCol: [number, number, number] = [108, 98, 86];
  const rowStartX = Math.round(cardCx - rowW / 2);
  const titleY = category ? cardCy - 26 : cardCy - 14;

  drawPixelSun(raw, stride, W, H, rowStartX, titleY + 3, sunScale, pal.c1);
  drawPixelText(raw, stride, W, H, titleText, rowStartX + sunW + sunGap, titleY, titleScale, inkCol);

  if (category) {
    const subScale = 2;
    const subW = measurePixelText(category, subScale);
    drawPixelText(
      raw,
      stride,
      W,
      H,
      category,
      Math.round(cardCx - subW / 2),
      titleY + 38,
      subScale,
      mutedCol
    );
  }

  // Compress raw scanlines using native Web Streams zlib deflate
  const cs = new CompressionStream("deflate");
  const writer = cs.writable.getWriter();
  writer.write(raw);
  writer.close();
  const compressedBuf = await new Response(cs.readable).arrayBuffer();
  const idatData = new Uint8Array(compressedBuf);

  const ihdr = new Uint8Array(13);
  const idv = new DataView(ihdr.buffer);
  idv.setUint32(0, W, false);
  idv.setUint32(4, H, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const cIhdr = makePngChunk("IHDR", ihdr);
  const cIdat = makePngChunk("IDAT", idatData);
  const cIend = makePngChunk("IEND", new Uint8Array(0));

  const png = new Uint8Array(sig.length + cIhdr.length + cIdat.length + cIend.length);
  let off = 0;
  png.set(sig, off); off += sig.length;
  png.set(cIhdr, off); off += cIhdr.length;
  png.set(cIdat, off); off += cIdat.length;
  png.set(cIend, off);
  return png;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      const url = new URL(request.url);

      if (url.pathname === "/robots.txt") {
        return handleRobots(url);
      }
      if (url.pathname === "/sitemap.xml") {
        return handleSitemap(url, env);
      }
      if (url.pathname === "/llms.txt") {
        return handleLlmsTxt(url, env);
      }

      // Actively block known AI training & content-scraping bots at the edge (403)
      // while allowing Googlebot, Bingbot, DuckDuckBot, Applebot & social previews
      if (isBlockedScraper(request)) {
        return new Response("Forbidden.", {
          status: 403,
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "X-Robots-Tag": "noindex, nofollow"
          }
        });
      }

      if (url.pathname === "/rss.xml") {
        return handleRssFeed(url, env);
      }

      // Immediately 404 common vulnerability/scanner probes so SPA fallback never returns 200
      if (
        /^\/(?:\.env|\.git|\.svn|\.hg|wp-admin|wp-login|wp-content|wp-includes|administrator|phpmyadmin|xmlrpc\.php)/i.test(
          url.pathname
        ) ||
        /\.(?:php|asp|aspx|jsp|sql|bak|old|orig|swp)$/i.test(url.pathname)
      ) {
        return new Response("Not found.", {
          status: 404,
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "X-Robots-Tag": "noindex, nofollow"
          }
        });
      }

      const cleanPath = url.pathname.replace(/\/+$/, "") || "/";
      if (
        cleanPath === "/" ||
        cleanPath.startsWith("/p/") ||
        Boolean(ROOM_SEO[cleanPath.slice(1)])
      ) {
        return handleSeoHtml(request, url, env);
      }

      // Same-origin zero-storage OG image proxy for WhatsApp / iMessage / X / Discord link previews
      // Mounted at /og/:id.jpg (outside /api/ so robots.txt never blocks it, with .jpg extension)
      if (
        (url.pathname.startsWith("/og/") || url.pathname.startsWith("/api/og-image/")) &&
        (request.method === "GET" || request.method === "HEAD")
      ) {
        const edgeCache = (caches as unknown as { default?: Cache }).default;
        const cacheKey = new Request(`${url.origin}${url.pathname}?ogv=2`, { method: "GET" });
        if (edgeCache && request.method === "GET") {
          const cached = await edgeCache.match(cacheKey).catch(() => undefined);
          if (cached) return cached;
        }
        const rawSeg = url.pathname.startsWith("/og/")
          ? url.pathname.slice("/og/".length).replace(/\.(?:jpg|jpeg|png|webp)$/i, "")
          : url.pathname.slice("/api/og-image/".length);
        let postId = rawSeg;
        try {
          postId = decodeURIComponent(rawSeg);
        } catch {
          // keep rawSeg
        }
        const posts = await loadPublishedPosts(env);
        const post = posts.find((p) => p.id === postId);
        let targetUrl = post?.coverImage || "";
        if (!targetUrl && post) {
          for (const block of post.body) {
            const m = block.trim().match(/^!\[[^\]]*\]\((\/frames\/[a-zA-Z0-9._-]+|https:\/\/[^\s)]+)\)$/);
            if (m?.[1]) {
              targetUrl = m[1];
              break;
            }
          }
        }
        if (targetUrl.startsWith("https://")) {
          try {
            const upstream = await fetch(targetUrl, {
              headers: {
                "User-Agent": "Mozilla/5.0 (compatible; salt-and-pixels/1.0)",
                Accept: "image/*"
              },
              signal: AbortSignal.timeout(3500)
            });
            const ct = upstream.headers.get("Content-Type") || "";
            if (upstream.ok && ct.startsWith("image/")) {
              const bytes = await upstream.arrayBuffer();
              if (bytes.byteLength > 0 && bytes.byteLength <= 1_500_000) {
                const outHeaders = new Headers({
                  "Content-Type": ct,
                  "Content-Length": String(bytes.byteLength),
                  "Cache-Control": "public, max-age=3600, s-maxage=86400",
                  "X-Content-Type-Options": "nosniff"
                });
                const res = new Response(request.method === "HEAD" ? null : bytes, {
                  status: 200,
                  headers: outHeaders
                });
                if (edgeCache && request.method === "GET") {
                  await edgeCache.put(cacheKey, new Response(bytes, { status: 200, headers: outHeaders })).catch(() => {});
                }
                return res;
              }
            }
          } catch {
            // Fall through to default og-card.jpg
          }
        }
        // No custom cover attached (or upstream failed): generate the unique warm lava-lamp PNG for this post
        if (post) {
          const png = await generateWarmLavaPng(post.title || post.id, post.category);
          const pngHeaders = new Headers({
            "Content-Type": "image/png",
            "Content-Length": String(png.byteLength),
            "Cache-Control": "public, max-age=3600, s-maxage=86400",
            "X-Content-Type-Options": "nosniff"
          });
          const res = new Response(request.method === "HEAD" ? null : png, {
            status: 200,
            headers: pngHeaders
          });
          if (edgeCache && request.method === "GET") {
            await edgeCache.put(cacheKey, new Response(png, { status: 200, headers: pngHeaders })).catch(() => {});
          }
          return res;
        }
        return env.ASSETS.fetch(new Request(`${url.origin}/assets/og-card.jpg`, { method: request.method }));
      }

      if (url.pathname.startsWith("/api/")) {
        // Never expose raw full-text API endpoints to AI discovery bots
        if (isAiDiscoveryBot(request)) {
          return new Response("Forbidden.", {
            status: 403,
            headers: {
              "Content-Type": "text/plain; charset=utf-8",
              "X-Robots-Tag": "noindex, nofollow, noai"
            }
          });
        }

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
        if (url.pathname === "/api/messages") {
          return handleCreatorMessages(request, url, env, clientIp);
        }
        if (url.pathname === "/api/jukebox/preview") {
          return handleJukeboxPreview(request, url, clientIp);
        }
        if (url.pathname === "/api/jukebox/search") {
          return handleJukeboxSearch(request, url, clientIp);
        }
        if (url.pathname === "/api/jukebox") {
          return handleJukebox(request, url, env, clientIp);
        }
        if (url.pathname === "/api/pinterest") {
          return handlePublicPinterest(request, env);
        }
        if (url.pathname.startsWith("/api/admin/")) {
          return handleAdminRoutes(request, url, env, clientIp);
        }
        return jsonResponse({ error: "Not found." }, 404);
      }

      return env.ASSETS.fetch(request);
    } catch {
      // Never leak SQLite/D1 schema, stack traces, or internal errors to clients
      return jsonResponse({ error: "Internal server error." }, 500);
    }
  }
};
