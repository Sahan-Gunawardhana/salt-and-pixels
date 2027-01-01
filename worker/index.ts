import { RATE_WINDOW_MS, type Env } from "./types";
import {
  apiRateMap,
  checkRateLimit,
  getClientKey,
  isAiDiscoveryBot,
  isBlockedScraper,
  jsonResponse
} from "./security";
import {
  INDEXNOW_KEY,
  ROOM_SEO,
  handleIndexNowKey,
  handleLlmsTxt,
  handleOgImage,
  handleRobots,
  handleRssFeed,
  handleSeoHtml,
  handleSitemap
} from "./seo";
import { handlePublicPinterest } from "./pinterest";
import {
  handleJukebox,
  handleJukeboxPreview,
  handleJukeboxSearch
} from "./jukebox";
import {
  handleContactEmail,
  handleCreatorMessages,
  handlePublicPosts,
  handleReactions,
  handleServerTime,
  handleVisitors
} from "./community";
import { handleAdminRoutes } from "./admin";

const SCANNER_PATH_RE =
  /^\/(?:\.env|\.git|\.svn|\.hg|wp-admin|wp-login|wp-content|wp-includes|administrator|phpmyadmin|xmlrpc\.php)/i;
const SCANNER_EXT_RE = /\.(?:php|asp|aspx|jsp|sql|bak|old|orig|swp)$/i;

export default {
  async fetch(
    request: Request,
    env: Env,
    ctx?: { waitUntil(promise: Promise<unknown>): void }
  ): Promise<Response> {
    try {
      const url = new URL(request.url);

      if (url.pathname === `/${INDEXNOW_KEY}.txt`) return handleIndexNowKey();
      if (url.pathname === "/robots.txt") return handleRobots(url);
      if (url.pathname === "/sitemap.xml") return handleSitemap(url, env);
      if (url.pathname === "/llms.txt") return handleLlmsTxt(url, env);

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

      if (url.pathname === "/rss.xml") return handleRssFeed(url, env);

      // Immediately 404 common vulnerability/scanner probes so SPA fallback never returns 200
      if (SCANNER_PATH_RE.test(url.pathname) || SCANNER_EXT_RE.test(url.pathname)) {
        return new Response("Not found.", {
          status: 404,
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "X-Robots-Tag": "noindex, nofollow"
          }
        });
      }

      const cleanPath = url.pathname.replace(/\/+$/, "") || "/";
      if (cleanPath === "/" || cleanPath.startsWith("/p/") || Boolean(ROOM_SEO[cleanPath.slice(1)])) {
        return handleSeoHtml(request, url, env);
      }

      if (
        (url.pathname.startsWith("/og/") || url.pathname.startsWith("/api/og-image/")) &&
        (request.method === "GET" || request.method === "HEAD")
      ) {
        return handleOgImage(request, url, env);
      }

      if (url.pathname.startsWith("/api/")) {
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
        const globalLimit = checkRateLimit(apiRateMap, clientIp, 60, RATE_WINDOW_MS);
        if (!globalLimit.allowed) {
          return jsonResponse(
            { error: "Rate limit exceeded." },
            429,
            { "Retry-After": String(globalLimit.retryAfterSec) }
          );
        }

        if (url.pathname === "/api/server-time") return handleServerTime(request, url);
        if (url.pathname === "/api/visitors") return handleVisitors(request, url, env, clientIp);
        if (url.pathname === "/api/reactions") return handleReactions(request, url, env, clientIp);
        if (url.pathname === "/api/posts") return handlePublicPosts(request, env);
        if (url.pathname === "/api/contact") return handleContactEmail(request, url, clientIp);
        if (url.pathname === "/api/messages") return handleCreatorMessages(request, url, env, clientIp);
        if (url.pathname === "/api/jukebox/preview") return handleJukeboxPreview(request, url, clientIp);
        if (url.pathname === "/api/jukebox/search") return handleJukeboxSearch(request, url, clientIp);
        if (url.pathname === "/api/jukebox") return handleJukebox(request, url, env, clientIp);
        if (url.pathname === "/api/pinterest") return handlePublicPinterest(request, env);
        if (url.pathname.startsWith("/api/admin/")) return handleAdminRoutes(request, url, env, clientIp, ctx);
        return jsonResponse({ error: "Not found." }, 404);
      }

      return env.ASSETS.fetch(request);
    } catch {
      return jsonResponse({ error: "Internal server error." }, 500);
    }
  }
};
