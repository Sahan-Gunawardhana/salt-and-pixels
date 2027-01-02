import { memoryState, type Env, type PinterestPin } from "./types";
import { ensureSchema } from "./db";
import { jsonResponse } from "./security";

let pinterestCache: { rssUrl: string; expiresAt: number; pins: PinterestPin[] } | null = null;

export function invalidatePinterestCache(): void {
  pinterestCache = null;
}

export function normalizePinterestInput(
  raw: string
): { sourceUrl: string; rssUrl: string; widgetUrl: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Support plain username or @username
  if (/^@?[a-zA-Z0-9_.-]{2,64}$/.test(trimmed)) {
    const user = trimmed.replace(/^@/, "");
    return {
      sourceUrl: `https://www.pinterest.com/${user}/`,
      rssUrl: `https://www.pinterest.com/${user}/feed.rss`,
      widgetUrl: `https://widgets.pinterest.com/v3/pidgets/users/${encodeURIComponent(user)}/pins/`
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
      rssUrl: `https://www.pinterest.com/${user}/feed.rss`,
      widgetUrl: `https://widgets.pinterest.com/v3/pidgets/users/${encodeURIComponent(user)}/pins/`
    };
  }

  const board = segments[1];
  if (!/^[a-zA-Z0-9_.-]{1,80}$/.test(board)) return null;
  return {
    sourceUrl: `https://www.pinterest.com/${user}/${board}/`,
    rssUrl: `https://www.pinterest.com/${user}/${board}.rss`,
    widgetUrl: `https://widgets.pinterest.com/v3/pidgets/boards/${encodeURIComponent(user)}/${encodeURIComponent(board)}/pins/`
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

export async function getSavedPinterestSource(env: Env): Promise<string> {
  if (env.DB) {
    await ensureSchema(env.DB);
    const row = await env.DB.prepare("SELECT value FROM meta WHERE key = 'pinterest_source'")
      .first<{ value: string }>();
    return (row?.value || "").trim();
  }
  return memoryState.pinterestSource;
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

export async function handlePublicPinterest(request: Request, env: Env): Promise<Response> {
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

    // 1. Primary: Pinterest's official public widget JSON API (returns all board pins reliably,
    // unlike Pinterest's legacy .rss feed which silently drops newer/uploaded pins).
    try {
      const widgetRes = await fetch(norm.widgetUrl, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
          Accept: "application/json"
        },
        signal: AbortSignal.timeout(5000)
      });
      if (widgetRes.ok) {
        const wData = (await widgetRes.json()) as {
          status?: string;
          data?: {
            pins?: Array<{
              id?: string;
              description?: string;
              images?: Record<string, { url?: string; width?: number; height?: number }>;
            }>;
          };
        };
        const rawPins = Array.isArray(wData?.data?.pins) ? wData.data!.pins! : [];
        const cleanText = (s: string) =>
          s
            .replace(/https?:\/\/\S+/gi, "")
            .replace(/#[a-zA-Z0-9_]+/g, "")
            .replace(/\s+/g, " ")
            .trim();

        for (const p of rawPins.slice(0, 40)) {
          const imgs = p.images || {};
          const rawUrl =
            imgs["736x"]?.url || imgs["564x"]?.url || imgs["474x"]?.url || imgs["236x"]?.url || "";
          if (!rawUrl.startsWith("https://i.pinimg.com/")) continue;
          const imageUrl = rawUrl.replace(/\/(?:236x|474x|564x)\//, "/736x/");
          const desc = cleanText(String(p.description || ""));
          const id = String(p.id || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(-24) || `pin-${pins.length}`;
          pins.push({
            id,
            title: (desc || "Frame").slice(0, 90),
            caption: "",
            imageUrl,
            pinUrl: p.id ? `https://www.pinterest.com/pin/${encodeURIComponent(p.id)}/` : norm.sourceUrl,
            date: ""
          });
        }
      }
    } catch {
      // fall through to RSS / HTML
    }

    // 2. Fallback: Pinterest RSS feed
    if (pins.length === 0) {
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
    }

    // 3. Final fallback: board HTML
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
