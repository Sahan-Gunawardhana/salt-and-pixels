import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { DateTime } from "luxon";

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
  const handler = (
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
        greeting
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
  const VALID_REACTIONS = new Set(["heart", "coffee", "spark", "smile"]);
  const VALID_CATEGORIES = new Set([
    "salt & ink.",
    "salt & silence.",
    "salt & curiosity.",
    "salt & elsewhere.",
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
    const staticUrls = ["/", "/ink", "/silence", "/curiosity", "/elsewhere", "/static"]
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
            published: data.published !== false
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
      server.middlewares.use("/api/admin", adminPostsHandler);
    }
  };
}

export default defineConfig({
  plugins: [react(), serverClockPlugin()],
  server: {
    port: 5173
  }
});
