import {
  ALLOWED_ACCOUNTS,
  MAX_POST_BYTES,
  SESSION_TTL_MS,
  type Env
} from "./types";

export const apiRateMap = new Map<string, { count: number; resetAt: number }>();
export const reactionRateMap = new Map<string, { count: number; resetAt: number }>();
export const messageRateMap = new Map<string, { count: number; resetAt: number }>();
export const adminFailRateMap = new Map<string, { count: number; resetAt: number }>();
export const jukeboxSearchRateMap = new Map<string, { count: number; resetAt: number }>();
export const jukeboxPreviewRateMap = new Map<string, { count: number; resetAt: number }>();
export const contactRateMap = new Map<string, { count: number; resetAt: number }>();

export function getClientKey(request: Request): string {
  return request.headers.get("CF-Connecting-IP") || request.headers.get("X-Forwarded-For") || "anon";
}

export function checkRateLimit(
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

export function isSameOriginPost(request: Request, url: URL): boolean {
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
export function sanitizeDbText(input: unknown, maxLen: number): string {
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

export async function readBoundedJson<T>(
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

export function timingSafeEqual(a: string, b: string): boolean {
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


async function deriveSigningKey(env: Env): Promise<CryptoKey | null> {
  const seed =
    env.SESSION_SECRET?.trim() ||
    [env.PASS_SAHAN?.trim(), env.PASS_SENALI?.trim(), env.PASS_DEV?.trim(), env.ADMIN_TOKEN?.trim()]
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

export async function issueSessionToken(email: string, name: string, env: Env): Promise<string | null> {
  const key = await deriveSigningKey(env);
  if (!key) return null;
  const payload = JSON.stringify({ email, name, exp: Date.now() + SESSION_TTL_MS });
  const payloadB64 = toBase64Url(new TextEncoder().encode(payload));
  const sigBuf = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payloadB64));
  const sigB64 = toBase64Url(new Uint8Array(sigBuf));
  return `${payloadB64}.${sigB64}`;
}

export async function verifySessionToken(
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
    sigBytes as unknown as BufferSource,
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

export async function checkAdminSession(
  request: Request,
  env: Env
): Promise<{ user: { email: string; name: string } } | { error: Response }> {
  const hasAnySecret = Boolean(
    env.PASS_SAHAN?.trim() ||
    env.PASS_SENALI?.trim() ||
    env.PASS_DEV?.trim() ||
    env.ADMIN_TOKEN?.trim()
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


export function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}


const ALLOWED_SEARCH_BOT_RE =
  /(googlebot|googleother|google-inspectiontool|google-site-verification|apis-google|mediapartners-google|bingbot|duckduckbot|applebot(?!-extended)|slurp|yandexbot|twitterbot|facebookexternalhit|facebot|facebookbot|meta-externalfetcher|linkedinbot|discordbot|slackbot|whatsapp|telegrambot|pinterestbot|pinterest)/i;

// Allow AI search/discovery bots to see public metadata & /llms.txt (so AI knows the site exists
// and links readers here), while blocking them from /api/posts (full bodies) and opting out of training.
const AI_DISCOVERY_BOT_RE =
  /(oai-searchbot|chatgpt-user|perplexitybot|perplexity-user|claude-searchbot|claude-user)/i;

// Block AI model-training crawlers & bulk content scrapers completely (403 at edge)
const BLOCKED_SCRAPER_BOT_RE =
  /(gptbot|ccbot|claudebot|claude-web|anthropic-ai|google-extended|bytespider|amazonbot|meta-externalagent|meta-webindexer|applebot-extended|elevenlabscrawler|diffbot|omgilibot|cohere-ai|cohere-training-data-crawler|ai2bot|imagesiftbot|timpibot|webzio-extended|pangubot|velenpublicwebcrawler|scrapy|httrack|ahrefsbot|semrushbot|mj12bot|dotbot|blexbot|dataforseobot|petalbot|python-requests|go-http-client|wget\/|libwww-perl|headlesschrome)/i;

export function isBlockedScraper(request: Request): boolean {
  const ua = request.headers.get("User-Agent") || "";
  if (!ua) return false;
  if (ALLOWED_SEARCH_BOT_RE.test(ua)) return false;
  if (AI_DISCOVERY_BOT_RE.test(ua)) return false;
  return BLOCKED_SCRAPER_BOT_RE.test(ua);
}

export function isAiDiscoveryBot(request: Request): boolean {
  const ua = request.headers.get("User-Agent") || "";
  return Boolean(ua && AI_DISCOVERY_BOT_RE.test(ua));
}

const TRUSTED_SEARCH_ENGINE_RE =
  /(googlebot|googleother|google-inspectiontool|bingbot|duckduckbot|applebot(?!-extended))/i;

export function isTrustedSearchEngine(request: Request): boolean {
  const ua = request.headers.get("User-Agent") || "";
  return Boolean(ua && TRUSTED_SEARCH_ENGINE_RE.test(ua) && !AI_DISCOVERY_BOT_RE.test(ua));
}


export function jsonResponse(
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

