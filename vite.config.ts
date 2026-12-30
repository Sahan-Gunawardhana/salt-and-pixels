import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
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

const THIRTY_MINUTES_MS = 30 * 60 * 1000;
// Anchor to the server's current 30-minute window so slot 0 starts on the opening headline
const SERVER_ANCHOR_SLOT = Math.floor(Date.now() / THIRTY_MINUTES_MS);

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

/**
 * Uses Luxon's IANA timezone calendar (day-of-year equinox/solstice boundaries)
 * to accurately compute the astronomical season in both hemispheres.
 */
function computeSeason(dt: DateTime, tz: string): Season {
  const isSouthern = SOUTHERN_PREFIXES.some((p) => tz.startsWith(p));
  const doy = dt.ordinal; // 1..366
  // Astronomical equinox/solstice boundaries (~Mar 20, Jun 21, Sep 22, Dec 21)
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

function serverClockPlugin(): Plugin {
  let localWeatherCache: { weather: string; expiresAt: number } | null = null;

  const lookupLocalWeather = async (): Promise<string> => {
    const now = Date.now();
    if (localWeatherCache && now < localWeatherCache.expiresAt) {
      return localWeatherCache.weather;
    }
    try {
      const geoRes = await fetch("https://ipwho.is/");
      const geo = (await geoRes.json()) as { latitude?: number; longitude?: number };
      const lat = Number(geo.latitude);
      const lon = Number(geo.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return "clear";
      const rLat = Math.round(lat * 4) / 4;
      const rLon = Math.round(lon * 4) / 4;
      const wRes = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${rLat}&longitude=${rLon}&current=weather_code`
      );
      const wData = (await wRes.json()) as { current?: { weather_code?: number } };
      const code = Number(wData.current?.weather_code ?? 0);
      const weather =
        code >= 95
          ? "storm"
          : (code >= 71 && code <= 77) || code === 85 || code === 86
            ? "snow"
            : (code >= 51 && code <= 67) || (code >= 80 && code <= 82)
              ? "rain"
              : code === 45 || code === 48
                ? "fog"
                : code === 2 || code === 3
                  ? "cloudy"
                  : "clear";
      localWeatherCache = { weather, expiresAt: now + 20 * 60_000 };
      return weather;
    } catch {
      return "clear";
    }
  };

  const handler = async (
    req: { url?: string },
    res: { setHeader: (k: string, v: string) => void; end: (s: string) => void }
  ) => {
    const serverNow = Date.now();
    const currentSlot = Math.floor(serverNow / THIRTY_MINUTES_MS);
    const slotOffset = currentSlot - SERVER_ANCHOR_SLOT;
    const msIntoSlot = serverNow % THIRTY_MINUTES_MS;
    const nextChangeInMs = THIRTY_MINUTES_MS - msIntoSlot;

    let tz = "UTC";
    try {
      const parsed = new URL(req.url || "/", "http://localhost");
      const requested = parsed.searchParams.get("tz");
      if (requested && DateTime.now().setZone(requested).isValid) {
        tz = requested;
      }
    } catch {
      tz = "UTC";
    }

    const zoned = DateTime.fromMillis(serverNow, { zone: tz });
    const month = zoned.month;
    const hour = zoned.hour;
    const daylight = computeDaylight(hour);
    const isNight = daylight === "night";
    const season = computeSeason(zoned, tz);
    const greeting = computeGreeting(hour);
    const weather = await lookupLocalWeather();

    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.end(
      JSON.stringify({
        serverNow,
        slot: slotOffset,
        nextChangeInMs,
        timeZone: tz,
        hour,
        month,
        daylight,
        isNight,
        season,
        greeting,
        weather
      })
    );
  };

  // =========================================================================
  // Secure Free-Text Anonymous Notes API (/api/notes) — Cloudflare D1-ready
  // Layer 1: strict length, URL/HTML strip, hate-speech/slur blocklist, hashed IP rate limit
  // =========================================================================
  const NOTES_FILE = path.resolve(process.cwd(), "notes-store.json");
  const VISITORS_FILE = path.resolve(process.cwd(), "visitors-store.json");
  const REACTIONS_FILE = path.resolve(process.cwd(), "reactions-store.json");
  const POSTS_FILE = path.resolve(process.cwd(), "posts-store.json");
  const MESSAGES_FILE = path.resolve(process.cwd(), "messages-store.json");
  const JUKEBOX_FILE = path.resolve(process.cwd(), "jukebox-store.json");

  const classifySongByGenre = (genre = ""): string => {
    // Store the clean raw iTunes genre so the client Mood Engine can combine exact genre + title + acoustics
    return genre.trim().slice(0, 32);
  };

  interface StoredTrack {
    id: string;
    provider: "spotify" | "youtube" | "itunes";
    trackId: string;
    url: string;
    title: string;
    artist: string;
    thumb: string;
    toName?: string;
    tag?: string;
    note: string;
    dayKey: string;
    ipHash: string;
    createdAt: number;
  }

  const loadJukebox = (): StoredTrack[] => {
    try {
      if (fs.existsSync(JUKEBOX_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(JUKEBOX_FILE, "utf8"));
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // start empty
    }
    return [];
  };

  const saveJukebox = (tracks: StoredTrack[]) => {
    fs.writeFileSync(JUKEBOX_FILE, JSON.stringify(tracks.slice(0, 100), null, 2), "utf8");
  };

  const parseMusicLink = (
    rawUrl: string
  ): { provider: "spotify" | "youtube"; trackId: string; canonicalUrl: string } | null => {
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
  };

  const findItunesPreview = async (title: string, artist: string): Promise<string> => {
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
  };

  const fetchMusicMeta = async (provider: "spotify" | "youtube", canonicalUrl: string) => {
    try {
      const oembedUrl =
        provider === "spotify"
          ? `https://open.spotify.com/oembed?url=${encodeURIComponent(canonicalUrl)}`
          : `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`;
      const res = await fetch(oembedUrl);
      if (!res.ok) throw new Error("oembed");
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
  };

  const jukeboxHandler = async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    const parsedReqUrl = new URL(req.url || "/", "http://localhost");

    if (parsedReqUrl.pathname === "/search" && req.method === "GET") {
      const q = (parsedReqUrl.searchParams.get("q") || "").trim().slice(0, 80);
      if (q.length < 2) {
        res.end(JSON.stringify({ results: [] }));
        return;
      }
      try {
        const apiRes = await fetch(
          `https://itunes.apple.com/search?media=music&entity=song&limit=6&term=${encodeURIComponent(q)}`
        );
        if (!apiRes.ok) {
          res.end(JSON.stringify({ results: [] }));
          return;
        }
        const data = (await apiRes.json()) as {
          results?: Array<{
            trackId?: number;
            trackName?: string;
            artistName?: string;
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
            url: String(r.trackViewUrl || "https://music.apple.com/")
          }));
        res.end(JSON.stringify({ results }));
      } catch {
        res.end(JSON.stringify({ results: [] }));
      }
      return;
    }

    const dayKey = new Date().toISOString().slice(0, 10);
    const rawIp = String(req.socket?.remoteAddress || "local");
    const ipHash = crypto
      .createHash("sha256")
      .update(`jukebox:${dayKey}:${rawIp}`)
      .digest("hex")
      .slice(0, 20);

    if (req.method === "GET") {
      const all = loadJukebox();
      // Local dev bypass: allow adding unlimited test songs on localhost
      res.end(
        JSON.stringify({
          tracks: all.slice(0, 60).map(({ dayKey: _d, ipHash: _i, ...pub }) => pub),
          addedToday: false
        })
      );
      return;
    }

    if (req.method === "POST") {
      try {
        const data = await readJsonBody(req, 1024);
        let provider: "spotify" | "youtube" | "itunes";
        let trackId: string;
        let canonicalUrl: string;
        let meta: { title: string; artist: string; thumb: string; genre?: string };

        if (data.itunesTrackId) {
          const tid = String(data.itunesTrackId).trim();
          if (!/^\d{4,16}$/.test(tid)) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: "Invalid song selection." }));
            return;
          }
          const lookupRes = await fetch(`https://itunes.apple.com/lookup?id=${encodeURIComponent(tid)}`);
          const lookupData = (await lookupRes.json()) as {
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
          const item = lookupData.results?.[0];
          if (!item?.trackId || !item.trackName) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: "Couldn't find that song." }));
            return;
          }
          const preview =
            typeof item.previewUrl === "string" && item.previewUrl.startsWith("https://")
              ? item.previewUrl
              : "";
          const viewUrl =
            typeof item.trackViewUrl === "string" && item.trackViewUrl.startsWith("https://")
              ? item.trackViewUrl
              : "https://music.apple.com/";
          provider = "itunes";
          trackId = String(item.trackId);
          canonicalUrl = preview ? `${preview}|${viewUrl}` : viewUrl;
          meta = {
            title: String(item.trackName).slice(0, 120),
            artist: String(item.artistName || "Apple Music").slice(0, 80),
            thumb: String(item.artworkUrl100 || "").replace("100x100bb", "200x200bb").slice(0, 300),
            genre: String(item.primaryGenreName || "")
          };
        } else {
          const music = parseMusicLink(String(data.url || ""));
          if (!music) {
            res.statusCode = 400;
            res.end(
              JSON.stringify({ error: "Search for a song or paste a direct Spotify / YouTube link." })
            );
            return;
          }
          provider = music.provider;
          trackId = music.trackId;
          const fetched = await fetchMusicMeta(music.provider, music.canonicalUrl);
          canonicalUrl = fetched.previewUrl
            ? `${fetched.previewUrl}|${music.canonicalUrl}`
            : music.canonicalUrl;
          meta = { title: fetched.title, artist: fetched.artist, thumb: fetched.thumb };
        }

        const rawTo = String(data.toName || "")
          .trim()
          .replace(/^to\s+/i, "")
          .slice(0, 32);
        const rawNote = String(data.note || "").trim().slice(0, 80);

        if (rawTo) {
          const toErr = checkCreatorNoteSafety(rawTo, "");
          if (toErr) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: toErr }));
            return;
          }
        }
        if (rawNote) {
          const noteErr = checkCreatorNoteSafety("", rawNote);
          if (noteErr) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: noteErr }));
            return;
          }
        }
        const cleanTo = rawTo.replace(/<[^>]*>/g, "");
        const cleanNote = rawNote.replace(/<[^>]*>/g, "");
        const cleanTag = classifySongByGenre(meta.genre || "");
        const existing = loadJukebox();
        // Local dev bypass: 1/day limit disabled locally for testing (enforced in prod Worker)
        if (existing.some((t) => t.provider === provider && t.trackId === trackId)) {
          res.statusCode = 409;
          res.end(JSON.stringify({ error: "That track is already on the playlist!" }));
          return;
        }
        const track: StoredTrack = {
          id: `t-${Date.now().toString(36)}-${crypto.randomBytes(2).toString("hex")}`,
          provider,
          trackId,
          url: canonicalUrl,
          title: meta.title,
          artist: meta.artist,
          thumb: meta.thumb,
          toName: cleanTo,
          tag: cleanTag,
          note: cleanNote,
          dayKey,
          ipHash,
          createdAt: Date.now()
        };
        saveJukebox([track, ...existing]);
        const { dayKey: _d, ipHash: _i, ...pub } = track;
        res.statusCode = 201;
        res.end(JSON.stringify({ track: pub, addedToday: false }));
      } catch {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "Invalid request." }));
      }
      return;
    }

    res.statusCode = 405;
    res.end(JSON.stringify({ error: "Method not allowed." }));
  };

  interface StoredMessage {
    id: string;
    sender: string;
    text: string;
    read: boolean;
    createdAt: number;
  }

  const loadMessages = (): StoredMessage[] => {
    try {
      if (fs.existsSync(MESSAGES_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(MESSAGES_FILE, "utf8"));
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // start empty
    }
    return [];
  };

  const saveMessages = (msgs: StoredMessage[]) => {
    fs.writeFileSync(MESSAGES_FILE, JSON.stringify(msgs.slice(0, 200), null, 2), "utf8");
  };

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

  const checkCreatorNoteSafety = (sender: string, text: string): string | null => {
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
    if (urls.length > 2) return "Keep it to at most two links.";
    for (const u of urls) {
      try {
        const parsed = new URL(u);
        if (parsed.protocol !== "https:") return "Only https:// links are allowed.";
        if (parsed.username || parsed.password) return "Obfuscated links aren't allowed.";
        const host = parsed.hostname.toLowerCase();
        if (!host.includes(".") || /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":")) {
          return "Direct IP links aren't allowed.";
        }
        if (host.split(".").some((l) => l.startsWith("xn--"))) return "Punycode links aren't allowed.";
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
  };

  const publicMessagesHandler = async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "POST") {
      res.statusCode = 405;
      res.end(JSON.stringify({ error: "Method not allowed." }));
      return;
    }
    try {
      const data = await readJsonBody(req, 1024);
      const rawSender = String(data.sender || "").trim().slice(0, 40);
      const rawText = String(data.text || "").trim().slice(0, 500);
      if (rawText.length < 2) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "Write a short note first." }));
        return;
      }
      const filterErr = checkCreatorNoteSafety(rawSender, rawText);
      if (filterErr) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: filterErr }));
        return;
      }
      const sender = rawSender.replace(/<[^>]*>/g, "");
      const text = rawText.replace(/<[^>]*>/g, "");
      const msg: StoredMessage = {
        id: `m-${Date.now().toString(36)}-${crypto.randomBytes(2).toString("hex")}`,
        sender,
        text,
        read: false,
        createdAt: Date.now()
      };
      saveMessages([msg, ...loadMessages()]);
      res.statusCode = 201;
      res.end(JSON.stringify({ ok: true, id: msg.id }));
    } catch {
      res.statusCode = 400;
      res.end(JSON.stringify({ error: "Invalid request." }));
    }
  };
  const VALID_REACTIONS = new Set(["heart", "coffee", "spark", "smile"]);
  const VALID_CATEGORIES = new Set([
    "salt & ink.",
    "salt & stories.",
    "salt & silence.",
    "salt & curiosity.",
    "salt & frames.",
    "salt & static."
  ]);

  interface StoredPost {
    id: string;
    issue: string;
    category: string;
    date: string;
    readTime: string;
    title: string;
    excerpt: string;
    body: string[];
    published: boolean;
    nsfw?: boolean;
    coverImage?: string;
    layout?: "classic" | "split" | "bottom" | "centered";
    createdAt: number;
  }

  const loadPosts = (): StoredPost[] => {
    try {
      if (fs.existsSync(POSTS_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(POSTS_FILE, "utf8"));
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // start empty
    }
    return [];
  };

  const savePosts = (posts: StoredPost[]) => {
    fs.writeFileSync(POSTS_FILE, JSON.stringify(posts, null, 2), "utf8");
  };

  const slugifyTitle = (title: string): string => {
    const base = title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48);
    return base || `post-${Date.now().toString(36)}`;
  };

  const parseBodyParagraphs = (raw: unknown): string[] => {
    if (Array.isArray(raw)) return raw.map((s) => String(s).trim()).filter(Boolean).slice(0, 200);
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
  };

  const estimateReadTime = (paragraphs: string[]): string => {
    const words = paragraphs.join(" ").trim().split(/\s+/).filter(Boolean).length;
    return `${Math.max(1, Math.round(words / 200))} min`;
  };

  const readJsonBody = (req: IncomingMessage, maxBytes = 65_536): Promise<Record<string, unknown>> =>
    new Promise((resolve, reject) => {
      let raw = "";
      let tooLarge = false;
      req.on("data", (chunk: Buffer) => {
        raw += chunk.toString("utf8");
        if (raw.length > maxBytes) tooLarge = true;
      });
      req.on("end", () => {
        if (tooLarge) return reject(new Error("TOO_LARGE"));
        try {
          resolve(raw ? (JSON.parse(raw) as Record<string, unknown>) : {});
        } catch {
          reject(new Error("INVALID_JSON"));
        }
      });
    });

  const publicPostsHandler = (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (req.method !== "GET") {
      res.statusCode = 405;
      res.end(JSON.stringify({ error: "Method not allowed." }));
      return;
    }
    const posts = loadPosts()
      .filter((p) => p.published)
      .sort((a, b) => b.createdAt - a.createdAt);
    res.end(JSON.stringify({ posts }));
  };

  const ALLOWED_ACCOUNTS: Record<string, { name: string; envKey: string }> = {
    "t.sahan.gunawardhana@gmail.com": { name: "Sahan", envKey: "PASS_SAHAN" },
    "senalilakshrini@gmail.com": { name: "Senali", envKey: "PASS_SENALI" }
  };

  const DEV_SIGNING_SECRET = process.env.SESSION_SECRET || "salt-pixels-local-dev-secret";

  const signDevToken = (email: string, name: string): string => {
    const payloadB64 = Buffer.from(
      JSON.stringify({ email, name, exp: Date.now() + 7 * 24 * 60 * 60 * 1000 })
    ).toString("base64url");
    const sig = crypto
      .createHmac("sha256", DEV_SIGNING_SECRET)
      .update(payloadB64)
      .digest("base64url");
    return `${payloadB64}.${sig}`;
  };

  const verifyDevToken = (token: string): { email: string; name: string } | null => {
    const [payloadB64, sig] = token.split(".");
    if (!payloadB64 || !sig) return null;
    const expected = crypto
      .createHmac("sha256", DEV_SIGNING_SECRET)
      .update(payloadB64)
      .digest("base64url");
    if (sig !== expected) return null;
    try {
      const parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as {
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
  };

  const escapeXml = (str: string): string =>
    str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");

  const rssHandler = (req: IncomingMessage, res: ServerResponse) => {
    const origin = `http://${req.headers.host || "localhost:5173"}`;
    const posts = loadPosts()
      .filter((p) => p.published)
      .sort((a, b) => b.createdAt - a.createdAt);
    const lastBuild = posts[0]?.createdAt
      ? new Date(posts[0].createdAt).toUTCString()
      : new Date().toUTCString();
    const items = posts
      .map((p) => {
        const link = `${origin}/#${encodeURIComponent(p.id)}`;
        const pubDate = new Date(p.createdAt || Date.now()).toUTCString();
        const htmlBody = p.body
          .map((para) =>
            para.startsWith("> ")
              ? `<blockquote>${escapeXml(para.slice(2))}</blockquote>`
              : `<p>${escapeXml(para)}</p>`
          )
          .join("");
        return `    <item>
      <title>${escapeXml(p.title)}</title>
      <link>${escapeXml(link)}</link>
      <guid isPermaLink="true">${escapeXml(link)}</guid>
      <pubDate>${pubDate}</pubDate>
      <category>${escapeXml(p.category)}</category>
      <description>${escapeXml(p.excerpt)}</description>
      <content:encoded><![CDATA[${htmlBody}]]></content:encoded>
    </item>`;
      })
      .join("\n");
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel>
    <title>salt &amp; pixels</title>
    <link>${escapeXml(origin)}</link>
    <description>Personal blog for quiet thoughts, poems, trip notes, research rabbit holes, and small experiments.</description>
    <language>en</language>
    <lastBuildDate>${lastBuild}</lastBuildDate>
    <atom:link href="${escapeXml(origin)}/rss.xml" rel="self" type="application/rss+xml" />
${items}
  </channel>
</rss>`;
    res.setHeader("Content-Type", "application/rss+xml; charset=utf-8");
    res.end(xml);
  };

  const sitemapHandler = (req: IncomingMessage, res: ServerResponse) => {
    const origin = `http://${req.headers.host || "localhost:5173"}`;
    const posts = loadPosts()
      .filter((p) => p.published)
      .sort((a, b) => b.createdAt - a.createdAt);
    const staticUrls = ["/", "/ink", "/stories", "/silence", "/curiosity", "/frames", "/static"]
      .map((p) => `  <url><loc>${escapeXml(`${origin}${p}`)}</loc></url>`)
      .join("\n");
    const postUrls = posts
      .map((p) => `  <url><loc>${escapeXml(`${origin}/#${encodeURIComponent(p.id)}`)}</loc></url>`)
      .join("\n");
    res.setHeader("Content-Type", "application/xml; charset=utf-8");
    res.end(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${staticUrls}\n${postUrls}\n</urlset>`);
  };

  const adminPostsHandler = async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");

    const reqPath = (req.url || "/").split("?")[0];

    if (reqPath === "/login" && req.method === "POST") {
      try {
        const data = await readJsonBody(req);
        const email = String(data.email || "").trim().toLowerCase();
        const password = String(data.password || "").trim();
        const account = ALLOWED_ACCOUNTS[email];
        if (!account) {
          res.statusCode = 401;
          res.end(JSON.stringify({ error: "Invalid credentials." }));
          return;
        }
        const expected = (process.env[account.envKey] || process.env.ADMIN_TOKEN || "dev").trim();
        if (!password || password !== expected) {
          res.statusCode = 401;
          res.end(JSON.stringify({ error: "Invalid credentials." }));
          return;
        }
        const token = signDevToken(email, account.name);
        res.end(JSON.stringify({ token, user: { email, name: account.name } }));
      } catch {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "Invalid request." }));
      }
      return;
    }

    const header = String(req.headers.authorization || "");
    const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
    const user = verifyDevToken(token);
    if (!user) {
      res.statusCode = 401;
      res.end(JSON.stringify({ error: "Please sign in." }));
      return;
    }

    if (reqPath === "/me" && req.method === "GET") {
      res.end(JSON.stringify({ user }));
      return;
    }

    if (reqPath === "/messages" && req.method === "GET") {
      res.end(JSON.stringify({ messages: loadMessages() }));
      return;
    }

    const msgMatch = reqPath.match(/^\/messages\/([a-zA-Z0-9_-]{1,64})$/);
    if (msgMatch) {
      const mid = msgMatch[1];
      const existing = loadMessages();
      if (req.method === "PATCH") {
        saveMessages(existing.map((m) => (m.id === mid ? { ...m, read: true } : m)));
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      if (req.method === "DELETE") {
        saveMessages(existing.filter((m) => m.id !== mid));
        res.end(JSON.stringify({ deleted: mid }));
        return;
      }
    }

    const jukeboxMatch = reqPath.match(/^\/jukebox\/([a-zA-Z0-9_-]{1,64})$/);
    if (jukeboxMatch && req.method === "DELETE") {
      const tid = jukeboxMatch[1];
      saveJukebox(loadJukebox().filter((t) => t.id !== tid));
      res.end(JSON.stringify({ deleted: tid }));
      return;
    }

    if (reqPath === "/posts" && req.method === "GET") {
      const posts = loadPosts().sort((a, b) => b.createdAt - a.createdAt);
      res.end(JSON.stringify({ posts }));
      return;
    }

    if (reqPath === "/posts" && req.method === "POST") {
      try {
        const data = await readJsonBody(req);
        const title = String(data.title || "").trim().slice(0, 180);
        const category = String(data.category || "").trim();
        const body = parseBodyParagraphs(data.body);
        if (!title || !VALID_CATEGORIES.has(category) || body.length === 0) {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: "Title, room, and at least one paragraph are required." }));
          return;
        }
        const existing = loadPosts();
        let id = slugifyTitle(String(data.id || title));
        if (existing.some((p) => p.id === id)) {
          id = `${id.slice(0, 40)}-${(Date.now() % 10000).toString(36)}`;
        }
        const post: StoredPost = {
          id,
          issue: String(data.issue || "").trim() || `No. ${String(existing.length + 1).padStart(2, "0")}`,
          category,
          date: String(data.date || "").trim() || DateTime.now().toFormat("LLL d, yyyy"),
          readTime: String(data.readTime || "").trim() || estimateReadTime(body),
          title,
          excerpt: String(data.excerpt || "").trim() || body[0].replace(/^>\s*/, "").slice(0, 160),
          body,
          published: data.published !== false,
          nsfw: data.nsfw === true,
          coverImage: typeof data.coverImage === "string" ? data.coverImage.trim().slice(0, 600) : "",
          layout:
            data.layout === "split" || data.layout === "bottom" || data.layout === "centered"
              ? data.layout
              : "classic",
          createdAt: Date.now()
        };
        savePosts([post, ...existing]);
        res.statusCode = 201;
        res.end(JSON.stringify({ post }));
      } catch {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "Invalid request." }));
      }
      return;
    }

    if (reqPath === "/media" && req.method === "POST") {
      res.statusCode = 403;
      res.end(JSON.stringify({ error: "Direct image uploads are disabled — use salt & frames. or free stock URLs." }));
      return;
    }

    if (reqPath === "/stock-search" && req.method === "GET") {
      const fullUrl = new URL(req.url || "/", "http://localhost");
      const source = (fullUrl.searchParams.get("source") || "art").toLowerCase();
      const q = (fullUrl.searchParams.get("q") || "meadow").trim().slice(0, 80) || "meadow";
      const category =
        source === "openverse" ? "photograph" : "digitized_artwork,illustration";
      const queryTerm = source === "art" && !/\b(painting|art|sketch|illustration)\b/i.test(q) ? `${q} painting` : q;
      try {
        const r = await fetch(
          `https://api.openverse.org/v1/images/?q=${encodeURIComponent(queryTerm)}&license=cc0,pdm&category=${category}&extension=jpg,png,webp&page_size=14`,
          { headers: { Accept: "application/json", "User-Agent": "salt-and-pixels/1.0" } }
        );
        if (!r.ok) {
          res.end(JSON.stringify({ results: [] }));
          return;
        }
        const data = (await r.json()) as {
          results?: Array<{ id?: string; title?: string; url?: string; thumbnail?: string; creator?: string }>;
        };
        const results = (data.results || [])
          .filter(
            (item) =>
              typeof item.url === "string" &&
              item.url.startsWith("https://") &&
              !/\.svg(\?|$)/i.test(item.url)
          )
          .slice(0, 12)
          .map((item) => ({
            id: String(item.id || item.url),
            title: String(item.title || "Public domain image").slice(0, 80),
            credit: String(item.creator || "Public Domain (CC0)").slice(0, 60),
            url: item.url!,
            thumb: item.thumbnail || item.url!
          }));
        res.end(JSON.stringify({ results }));
      } catch {
        res.end(JSON.stringify({ results: [] }));
      }
      return;
    }

    if (reqPath === "/visitors/reset" && req.method === "POST") {
      fs.writeFileSync(VISITORS_FILE, JSON.stringify({ count: 0 }, null, 2), "utf8");
      res.statusCode = 200;
      res.end(JSON.stringify({ count: 0 }));
      return;
    }

    const pinterestFile = path.resolve(process.cwd(), "pinterest-source.json");
    if (reqPath === "/pinterest" && req.method === "GET") {
      let source = "";
      try {
        if (fs.existsSync(pinterestFile)) {
          source = String(JSON.parse(fs.readFileSync(pinterestFile, "utf8")).source || "");
        }
      } catch {
        // ignore
      }
      res.statusCode = 200;
      res.end(JSON.stringify({ source }));
      return;
    }

    if (reqPath === "/pinterest" && req.method === "POST") {
      try {
        const data = await readJsonBody(req);
        const raw = String(data.source || "").trim();
        fs.writeFileSync(pinterestFile, JSON.stringify({ source: raw }, null, 2), "utf8");
        res.statusCode = 200;
        res.end(JSON.stringify({ source: raw }));
      } catch {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "Invalid request." }));
      }
      return;
    }

    const match = reqPath.match(/^\/posts\/([a-zA-Z0-9_-]{1,64})$/);
    if (match) {
      const id = match[1];
      const existing = loadPosts();
      const idx = existing.findIndex((p) => p.id === id);

      if (req.method === "PUT") {
        if (idx === -1) {
          res.statusCode = 404;
          res.end(JSON.stringify({ error: "Post not found." }));
          return;
        }
        try {
          const data = await readJsonBody(req);
          const title = String(data.title || "").trim().slice(0, 180);
          const category = String(data.category || "").trim();
          const body = parseBodyParagraphs(data.body);
          if (!title || !VALID_CATEGORIES.has(category) || body.length === 0) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: "Title, room, and at least one paragraph are required." }));
            return;
          }
          const updated: StoredPost = {
            ...existing[idx],
            issue: String(data.issue || "").trim() || existing[idx].issue,
            category,
            date: String(data.date || "").trim() || existing[idx].date,
            readTime: String(data.readTime || "").trim() || estimateReadTime(body),
            title,
            excerpt: String(data.excerpt || "").trim() || body[0].replace(/^>\s*/, "").slice(0, 160),
            body,
            published: data.published !== false,
            nsfw: data.nsfw === true,
            coverImage: typeof data.coverImage === "string" ? data.coverImage.trim().slice(0, 600) : "",
            layout:
              data.layout === "split" || data.layout === "bottom" || data.layout === "centered"
                ? data.layout
                : "classic"
          };
          existing[idx] = updated;
          savePosts(existing);
          res.end(JSON.stringify({ post: updated }));
        } catch {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: "Invalid request." }));
        }
        return;
      }

      if (req.method === "DELETE") {
        savePosts(existing.filter((p) => p.id !== id));
        res.end(JSON.stringify({ deleted: id }));
        return;
      }
    }

    res.statusCode = 404;
    res.end(JSON.stringify({ error: "Not found." }));
  };

  const loadReactions = (): Record<string, Record<string, number>> => {
    try {
      if (fs.existsSync(REACTIONS_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(REACTIONS_FILE, "utf8"));
        if (parsed && typeof parsed === "object") return parsed;
      }
    } catch {
      // start empty
    }
    return {};
  };

  const saveReactions = (store: Record<string, Record<string, number>>) => {
    fs.writeFileSync(REACTIONS_FILE, JSON.stringify(store, null, 2), "utf8");
  };

  const reactionsHandler = (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");

    if (req.method === "GET") {
      const parsedUrl = new URL(req.url || "/", "http://localhost");
      const id = parsedUrl.searchParams.get("id");
      const store = loadReactions();
      if (id) {
        res.end(JSON.stringify({ id, counts: store[id] || {} }));
      } else {
        res.end(JSON.stringify({ reactions: store }));
      }
      return;
    }

    if (req.method === "POST") {
      let rawBody = "";
      req.on("data", (chunk: Buffer) => {
        rawBody += chunk.toString("utf8");
      });
      req.on("end", () => {
        try {
          const payload = JSON.parse(rawBody);
          const id = String(payload?.id || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
          const key = String(payload?.key || "");
          const delta = payload?.delta === -1 ? -1 : 1;

          if (!id || !VALID_REACTIONS.has(key)) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: "Invalid reaction." }));
            return;
          }

          const store = loadReactions();
          const entry = store[id] || {};
          entry[key] = Math.max(0, (entry[key] || 0) + delta);
          store[id] = entry;
          saveReactions(store);
          res.end(JSON.stringify({ id, counts: entry }));
        } catch {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: "Invalid JSON." }));
        }
      });
      return;
    }

    res.statusCode = 405;
    res.end(JSON.stringify({ error: "Method not allowed." }));
  };
  const MAX_NOTES = 200;
  const RATE_LIMIT_MS = 5_000;
  const VISITOR_DEDUPE_MS = 30 * 60 * 1000;
  const ipRateMap = new Map<string, number>();
  const recentVisitors = new Map<string, number>();
  const sseClients = new Set<ServerResponse>();

  const broadcastStarBorn = (note: StoredNote) => {
    const payload = `event: star-born\ndata: ${JSON.stringify(note)}\n\n`;
    for (const client of sseClients) {
      try {
        client.write(payload);
      } catch {
        sseClients.delete(client);
      }
    }
  };

  const notesStreamHandler = (req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== "GET") {
      res.statusCode = 405;
      res.end();
      return;
    }
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Content-Type-Options": "nosniff"
    });
    res.write(": connected\n\n");
    sseClients.add(res);

    const keepAlive = setInterval(() => {
      try {
        res.write(": keepalive\n\n");
      } catch {
        clearInterval(keepAlive);
        sseClients.delete(res);
      }
    }, 25_000);

    req.on("close", () => {
      clearInterval(keepAlive);
      sseClients.delete(res);
    });
  };

  const loadVisitorCount = (): number => {
    try {
      if (fs.existsSync(VISITORS_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(VISITORS_FILE, "utf8"));
        if (typeof parsed?.count === "number" && Number.isFinite(parsed.count) && parsed.count >= 0) {
          return Math.floor(parsed.count);
        }
      }
    } catch {
      // start at 0
    }
    return 0;
  };

  const saveVisitorCount = (count: number) => {
    fs.writeFileSync(VISITORS_FILE, JSON.stringify({ count }, null, 2), "utf8");
  };

  const visitorsHandler = (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");

    if (req.method === "GET") {
      res.end(JSON.stringify({ count: loadVisitorCount() }));
      return;
    }

    if (req.method === "POST") {
      const now = Date.now();
      // Ephemeral daily-salted hash in memory only — zero cookies, zero IP storage
      const dayKey = new Date(now).toISOString().slice(0, 10);
      const rawSig = `${dayKey}|${req.socket?.remoteAddress || "local"}|${req.headers["user-agent"] || ""}`;
      const visitorHash = crypto.createHash("sha256").update(rawSig).digest("hex").slice(0, 16);

      // Prune stale in-memory entries periodically
      if (recentVisitors.size > 2000) {
        for (const [key, ts] of recentVisitors) {
          if (now - ts > VISITOR_DEDUPE_MS) recentVisitors.delete(key);
        }
      }

      let count = loadVisitorCount();
      const lastSeen = recentVisitors.get(visitorHash) ?? 0;
      if (now - lastSeen > VISITOR_DEDUPE_MS) {
        count += 1;
        saveVisitorCount(count);
        recentVisitors.set(visitorHash, now);
      }

      res.end(JSON.stringify({ count }));
      return;
    }

    res.statusCode = 405;
    res.end(JSON.stringify({ error: "Method not allowed." }));
  };

  // Fast Layer-1 safety blocklist (pair with Perspective API / OpenAI Moderation in prod)
  const BLOCKED_PATTERN =
    /\b(nazi|hitler|swastika|heil|kike|nigger|nigga|faggot|chink|spic|retard|rape|kill\s+yourself|kys|white\s+power|1488)\b|https?:\/\/|www\.|\.[a-z]{2,}\//i;

  interface StoredNote {
    id: string;
    text: string;
    timeLabel: string;
    season: string;
    tint: string;
    x: number;
    y: number;
    z: number;
    createdAt: number;
  }

  const loadNotes = (): StoredNote[] => {
    try {
      if (fs.existsSync(NOTES_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(NOTES_FILE, "utf8"));
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // start empty
    }
    return [];
  };

  const saveNotes = (notes: StoredNote[]) => {
    fs.writeFileSync(NOTES_FILE, JSON.stringify(notes.slice(0, MAX_NOTES), null, 2), "utf8");
  };

  const notesHandler = (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");

    if (req.method === "GET") {
      res.end(JSON.stringify({ notes: loadNotes() }));
      return;
    }

    if (req.method === "POST") {
      const rawIp = String(req.socket?.remoteAddress || "local");
      const ipHash = crypto.createHash("sha256").update(rawIp).digest("hex").slice(0, 16);
      const lastPost = ipRateMap.get(ipHash) ?? 0;
      if (Date.now() - lastPost < RATE_LIMIT_MS) {
        res.statusCode = 429;
        res.end(JSON.stringify({ error: "Give it a few seconds before leaving another note." }));
        return;
      }

      let rawBody = "";
      let tooLarge = false;
      req.on("data", (chunk: Buffer) => {
        rawBody += chunk.toString("utf8");
        if (rawBody.length > 600) tooLarge = true;
      });

      req.on("end", () => {
        if (tooLarge) {
          res.statusCode = 413;
          res.end(JSON.stringify({ error: "Note is too long." }));
          return;
        }
        try {
          const payload = JSON.parse(rawBody);
          const cleaned = String(payload?.text || "")
            .replace(/<[^>]*>/g, "")
            .replace(/\s+/g, " ")
            .trim();

          if (cleaned.length < 3 || cleaned.length > 180) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: "Keep notes between 3 and 180 characters." }));
            return;
          }

          if (BLOCKED_PATTERN.test(cleaned)) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: "That note tripped the safety filter (no hate speech or links)." }));
            return;
          }

          const safeTime = String(payload?.timeLabel || "just now")
            .replace(/[^0-9a-zA-Z:. ]/g, "")
            .slice(0, 14);
          const safeSeason = ["spring", "summer", "autumn", "winter"].includes(payload?.season)
            ? payload.season
            : "winter";

          const existing = loadNotes();
          const safeTint = ["gold", "rose", "ice", "amethyst"].includes(payload?.tint)
            ? payload.tint
            : "gold";

          // Place randomly across wide 3D space, avoiding clumping near existing stars
          let gx = 0;
          let gy = 0;
          let gz = 0;
          for (let attempt = 0; attempt < 24; attempt++) {
            const u = Math.random();
            const v = Math.random();
            const theta = 2 * Math.PI * u;
            const phi = Math.acos(2 * v - 1);
            const r = 8 + Math.random() * 26;
            const cx = Number((r * Math.sin(phi) * Math.cos(theta)).toFixed(2));
            const cy = Number((r * Math.sin(phi) * Math.sin(theta) * 0.68).toFixed(2));
            const cz = Number((r * Math.cos(phi)).toFixed(2));

            const tooClose = existing.some((n) => {
              const dx = (n.x ?? 0) - cx;
              const dy = (n.y ?? 0) - cy;
              const dz = (n.z ?? 0) - cz;
              return Math.hypot(dx, dy, dz) < 7.5;
            });
            gx = cx;
            gy = cy;
            gz = cz;
            if (!tooClose) break;
          }

          const newNote: StoredNote = {
            id: `n-${crypto.randomBytes(5).toString("hex")}`,
            text: cleaned,
            timeLabel: safeTime || "just now",
            season: safeSeason,
            tint: safeTint,
            x: gx,
            y: gy,
            z: gz,
            createdAt: Date.now()
          };

          const updated = [newNote, ...existing].slice(0, MAX_NOTES);
          saveNotes(updated);
          ipRateMap.set(ipHash, Date.now());
          broadcastStarBorn(newNote);

          const strangers = existing.length > 0 ? existing : [newNote];
          const received = strangers[Math.floor(Math.random() * strangers.length)];

          res.statusCode = 201;
          res.end(JSON.stringify({ note: newNote, received }));
        } catch {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: "Invalid request." }));
        }
      });
      return;
    }

    res.statusCode = 405;
    res.end(JSON.stringify({ error: "Method not allowed." }));
  };

  return {
    name: "server-clock-api",
    configureServer(server) {
      server.middlewares.use("/api/server-time", handler);
      server.middlewares.use("/api/notes/stream", notesStreamHandler);
      server.middlewares.use("/api/notes", notesHandler);
      server.middlewares.use("/api/visitors", visitorsHandler);
      server.middlewares.use("/api/reactions", reactionsHandler);
      server.middlewares.use("/rss.xml", rssHandler);
      server.middlewares.use("/sitemap.xml", sitemapHandler);
      server.middlewares.use("/api/posts", publicPostsHandler);
      server.middlewares.use("/api/messages", publicMessagesHandler);
      server.middlewares.use("/api/jukebox", jukeboxHandler);
      server.middlewares.use("/api/pinterest", async (_req, res) => {
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        const pinterestFile = path.resolve(process.cwd(), "pinterest-source.json");
        let raw = "";
        try {
          if (fs.existsSync(pinterestFile)) {
            raw = String(JSON.parse(fs.readFileSync(pinterestFile, "utf8")).source || "").trim();
          }
        } catch {
          // ignore
        }
        if (!raw) {
          res.end(JSON.stringify({ configured: false, sourceUrl: "", pins: [] }));
          return;
        }
        const cleaned = raw.replace(/^@/, "").replace(/^https?:\/\/(www\.)?pinterest\.com\//i, "").replace(/\.rss$/i, "").replace(/\/+$/, "");
        const parts = cleaned.split("/").filter(Boolean);
        if (parts.length === 0) {
          res.end(JSON.stringify({ configured: false, sourceUrl: "", pins: [] }));
          return;
        }
        const rssUrl =
          parts.length === 1
            ? `https://www.pinterest.com/${parts[0]}/feed.rss`
            : `https://www.pinterest.com/${parts[0]}/${parts[1]}.rss`;
        const sourceUrl =
          parts.length === 1
            ? `https://www.pinterest.com/${parts[0]}/`
            : `https://www.pinterest.com/${parts[0]}/${parts[1]}/`;
        try {
          const r = await fetch(rssUrl, { headers: { "User-Agent": "Mozilla/5.0" } });
          const xml = await r.text();
          const pins: Array<{ id: string; title: string; caption: string; imageUrl: string; pinUrl: string; date: string }> = [];
          const itemRe = /<item>([\s\S]*?)<\/item>/gi;
          let m: RegExpExecArray | null;
          while ((m = itemRe.exec(xml)) !== null && pins.length < 40) {
            const b = m[1];
            const desc = (b.match(/<description>([\s\S]*?)<\/description>/i)?.[1] || "")
              .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
            const img = desc.match(/<img[^>]+src=["'](https:\/\/i\.pinimg\.com\/[^"']+)["']/i)?.[1];
            const link = (b.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || "").trim();
            if (!img || !link) continue;
            const title = (b.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").trim();
            const caption = desc.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 180);
            pins.push({
              id: `pin-${pins.length}`,
              title: title || caption.slice(0, 60) || "Untitled frame",
              caption: caption && caption !== title ? caption : "",
              imageUrl: img.replace(/\/236x\//, "/736x/"),
              pinUrl: link,
              date: ""
            });
          }
          res.end(JSON.stringify({ configured: true, sourceUrl, pins }));
        } catch {
          res.end(JSON.stringify({ configured: true, sourceUrl, pins: [] }));
        }
      });
      const mediaHandler = (req: IncomingMessage, res: ServerResponse) => {
        const mediaId = (req.url || "").replace(/^\/+/, "").split("?")[0].replace(/[^a-zA-Z0-9_-]/g, "");
        const mediaDir = path.resolve(process.cwd(), "media-store");
        const candidates: Array<[string, string]> = [
          [`${mediaId}.webp`, "image/webp"],
          [`${mediaId}.jpg`, "image/jpeg"],
          [`${mediaId}.png`, "image/png"]
        ];
        for (const [fname, mime] of candidates) {
          const full = path.join(mediaDir, fname);
          if (fs.existsSync(full)) {
            res.setHeader("Content-Type", mime);
            res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
            res.end(fs.readFileSync(full));
            return;
          }
        }
        res.statusCode = 404;
        res.end("Not found");
      };
      server.middlewares.use("/api/media", mediaHandler);
      server.middlewares.use("/api/admin", adminPostsHandler);
    },
    configurePreviewServer(server) {
      server.middlewares.use("/api/server-time", handler);
      server.middlewares.use("/api/notes/stream", notesStreamHandler);
      server.middlewares.use("/api/notes", notesHandler);
      server.middlewares.use("/api/visitors", visitorsHandler);
      server.middlewares.use("/api/reactions", reactionsHandler);
      server.middlewares.use("/rss.xml", rssHandler);
      server.middlewares.use("/sitemap.xml", sitemapHandler);
      server.middlewares.use("/api/posts", publicPostsHandler);
      server.middlewares.use("/api/messages", publicMessagesHandler);
      server.middlewares.use("/api/jukebox", jukeboxHandler);
      server.middlewares.use("/api/pinterest", async (_req, res) => {
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        const pinterestFile = path.resolve(process.cwd(), "pinterest-source.json");
        let raw = "";
        try {
          if (fs.existsSync(pinterestFile)) {
            raw = String(JSON.parse(fs.readFileSync(pinterestFile, "utf8")).source || "").trim();
          }
        } catch {
          // ignore
        }
        if (!raw) {
          res.end(JSON.stringify({ configured: false, sourceUrl: "", pins: [] }));
          return;
        }
        const cleaned = raw.replace(/^@/, "").replace(/^https?:\/\/(www\.)?pinterest\.com\//i, "").replace(/\.rss$/i, "").replace(/\/+$/, "");
        const parts = cleaned.split("/").filter(Boolean);
        if (parts.length === 0) {
          res.end(JSON.stringify({ configured: false, sourceUrl: "", pins: [] }));
          return;
        }
        const rssUrl =
          parts.length === 1
            ? `https://www.pinterest.com/${parts[0]}/feed.rss`
            : `https://www.pinterest.com/${parts[0]}/${parts[1]}.rss`;
        const sourceUrl =
          parts.length === 1
            ? `https://www.pinterest.com/${parts[0]}/`
            : `https://www.pinterest.com/${parts[0]}/${parts[1]}/`;
        try {
          const r = await fetch(rssUrl, { headers: { "User-Agent": "Mozilla/5.0" } });
          const xml = await r.text();
          const pins: Array<{ id: string; title: string; caption: string; imageUrl: string; pinUrl: string; date: string }> = [];
          const itemRe = /<item>([\s\S]*?)<\/item>/gi;
          let m: RegExpExecArray | null;
          while ((m = itemRe.exec(xml)) !== null && pins.length < 40) {
            const b = m[1];
            const desc = (b.match(/<description>([\s\S]*?)<\/description>/i)?.[1] || "")
              .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
            const img = desc.match(/<img[^>]+src=["'](https:\/\/i\.pinimg\.com\/[^"']+)["']/i)?.[1];
            const link = (b.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || "").trim();
            if (!img || !link) continue;
            const title = (b.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").trim();
            const caption = desc.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 180);
            pins.push({
              id: `pin-${pins.length}`,
              title: title || caption.slice(0, 60) || "Untitled frame",
              caption: caption && caption !== title ? caption : "",
              imageUrl: img.replace(/\/236x\//, "/736x/"),
              pinUrl: link,
              date: ""
            });
          }
          res.end(JSON.stringify({ configured: true, sourceUrl, pins }));
        } catch {
          res.end(JSON.stringify({ configured: true, sourceUrl, pins: [] }));
        }
      });
      const mediaHandler = (req: IncomingMessage, res: ServerResponse) => {
        const mediaId = (req.url || "").replace(/^\/+/, "").split("?")[0].replace(/[^a-zA-Z0-9_-]/g, "");
        const mediaDir = path.resolve(process.cwd(), "media-store");
        const candidates: Array<[string, string]> = [
          [`${mediaId}.webp`, "image/webp"],
          [`${mediaId}.jpg`, "image/jpeg"],
          [`${mediaId}.png`, "image/png"]
        ];
        for (const [fname, mime] of candidates) {
          const full = path.join(mediaDir, fname);
          if (fs.existsSync(full)) {
            res.setHeader("Content-Type", mime);
            res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
            res.end(fs.readFileSync(full));
            return;
          }
        }
        res.statusCode = 404;
        res.end("Not found");
      };
      server.middlewares.use("/api/media", mediaHandler);
      server.middlewares.use("/api/admin", adminPostsHandler);
    }
  };
}

export default defineConfig({
  plugins: [react(), serverClockPlugin()],
  esbuild: {
    drop: ["console", "debugger"],
    legalComments: "none"
  },
  build: {
    target: "es2020",
    sourcemap: false,
    cssCodeSplit: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return undefined;
          if (id.includes("/react/") || id.includes("/react-dom/") || id.includes("/scheduler/")) {
            return "vendor-react";
          }
          if (id.includes("/gsap/")) return "vendor-gsap";
          if (id.includes("/framer-motion/") || id.includes("/@animateicons/")) {
            return "vendor-icons";
          }
          if (id.includes("/motion/") || id.includes("/motion-dom/") || id.includes("/motion-utils/")) {
            return "vendor-motion";
          }
          return undefined;
        }
      }
    }
  },
  server: {
    port: 5173
  }
});
