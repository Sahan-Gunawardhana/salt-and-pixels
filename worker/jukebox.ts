import { DateTime } from "luxon";
import { memoryJukebox, RATE_WINDOW_MS, type Env } from "./types";
import { ensureSchema } from "./db";
import {
  checkAdminSession,
  checkRateLimit,
  isSameOriginPost,
  jsonResponse,
  jukeboxPreviewRateMap,
  jukeboxSearchRateMap,
  readBoundedJson,
  sanitizeDbText,
  verifySessionToken
} from "./security";
import { checkCreatorNoteSafety } from "./community";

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

export async function hashDailyIp(ip: string, dayKey: string): Promise<string> {
  const buf = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`jukebox:${dayKey}:${ip}`)
  );
  return Array.from(new Uint8Array(buf))
    .slice(0, 10)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function handleJukeboxPreview(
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

export async function handleJukeboxSearch(request: Request, url: URL, clientIp: string): Promise<Response> {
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

export async function handleJukebox(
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

