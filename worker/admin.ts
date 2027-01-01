import {
  ALLOWED_ACCOUNTS,
  MAX_CMS_POST_BYTES,
  MAX_POST_BYTES,
  RATE_WINDOW_MS,
  VALID_CATEGORIES,
  memoryJukebox,
  memoryMessages,
  memoryPosts,
  memoryState,
  recentVisitors,
  type DbPostRow,
  type Env
} from "./types";
import {
  ensureSchema,
  estimateReadTime,
  formatTodayDate,
  invalidatePublishedPostsCache,
  parseBodyParagraphs,
  rowToPost,
  sanitizeArticleLayout,
  sanitizeChapters,
  sanitizeCoverImageUrl,
  slugifyTitle
} from "./db";
import {
  adminFailRateMap,
  checkAdminSession,
  checkRateLimit,
  isSameOriginPost,
  issueSessionToken,
  jsonResponse,
  readBoundedJson,
  sanitizeDbText,
  timingSafeEqual
} from "./security";
import {
  getSavedPinterestSource,
  invalidatePinterestCache,
  normalizePinterestInput
} from "./pinterest";
import { CATEGORY_TO_SLUG, pingIndexNow } from "./seo";

export async function handleAdminRoutes(
  request: Request,
  url: URL,
  env: Env,
  clientIp: string,
  ctx?: { waitUntil(promise: Promise<unknown>): void }
): Promise<Response> {
  if (request.method !== "GET" && !isSameOriginPost(request, url)) {
    return jsonResponse({ error: "Forbidden." }, 403);
  }

  // POST /api/admin/login — email + password login for the 2 allowlisted accounts
  if (url.pathname === "/api/admin/login" && request.method === "POST") {
    const hasAnySecret = Boolean(
      env.PASS_SAHAN?.trim() ||
        env.PASS_SENALI?.trim() ||
        env.PASS_DEV?.trim() ||
        env.ADMIN_TOKEN?.trim()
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
        "SELECT id, issue, category, date, read_time, title, excerpt, body_json, chapters_json, published, nsfw, cover_image, layout, created_at FROM posts ORDER BY created_at DESC LIMIT 300"
      ).all<DbPostRow>();
      return jsonResponse({ posts: results.map((r) => rowToPost(r, true)) });
    }
    const posts = Array.from(memoryPosts.values())
      .sort((a, b) => b.created_at - a.created_at)
      .map((r) => rowToPost(r, true));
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
      chapters?: unknown;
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
    const chapters = category === "salt & stories." ? sanitizeChapters(parsed.data.chapters) : [];
    // Strip any D1/data-URI embedded images while allowing zero-storage external HTTPS & /frames/ image URLs
    const rawBody = parseBodyParagraphs(parsed.data.body)
      .map((p) => p.replace(/!\[[^\]]*\]\((?:\/api\/media\/[^)]*|data:[^)]*)\)/gi, "").trim())
      .filter(Boolean);
    const body = rawBody.length > 0 ? rawBody : chapters[0]?.body ?? [];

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
    const allReadBlocks =
      chapters.length > 0 ? chapters.flatMap((c) => c.body) : body;
    const readTime = String(parsed.data.readTime || "").trim().slice(0, 20) || estimateReadTime(allReadBlocks);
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
        "INSERT INTO posts (id, issue, category, date, read_time, title, excerpt, body_json, chapters_json, published, nsfw, cover_image, layout, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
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
          JSON.stringify(chapters),
          published,
          nsfw,
          coverImage,
          layout,
          createdAt
        )
        .run();
      const row = await env.DB.prepare(
        "SELECT id, issue, category, date, read_time, title, excerpt, body_json, chapters_json, published, nsfw, cover_image, layout, created_at FROM posts WHERE id = ?"
      )
        .bind(id)
        .first<DbPostRow>();
      invalidatePublishedPostsCache();
      if (published === 1) {
        const roomSlug = CATEGORY_TO_SLUG[category] || "ink";
        const ping = pingIndexNow(url.origin, [`/p/${encodeURIComponent(id)}`, `/${roomSlug}`, "/"]);
        ctx?.waitUntil(ping);
      }
      return jsonResponse({ post: row ? rowToPost(row, true) : null }, 201);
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
      chapters_json: JSON.stringify(chapters),
      published,
      nsfw,
      cover_image: coverImage,
      layout,
      created_at: createdAt
    };
    memoryPosts.set(id, row);
    return jsonResponse({ post: rowToPost(row, true) }, 201);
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
        chapters?: unknown;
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
      const chapters = category === "salt & stories." ? sanitizeChapters(parsed.data.chapters) : [];
      // Strip any D1/data-URI embedded images while allowing zero-storage external HTTPS & /frames/ image URLs
      const rawBody = parseBodyParagraphs(parsed.data.body)
        .map((p) => p.replace(/!\[[^\]]*\]\((?:\/api\/media\/[^)]*|data:[^)]*)\)/gi, "").trim())
        .filter(Boolean);
      const body = rawBody.length > 0 ? rawBody : chapters[0]?.body ?? [];

      if (!title) return jsonResponse({ error: "Title is required." }, 400);
      if (!VALID_CATEGORIES.has(category)) {
        return jsonResponse({ error: "Pick a valid salt & room." }, 400);
      }
      if (body.length === 0) {
        return jsonResponse({ error: "Write at least one paragraph." }, 400);
      }

      const date = String(parsed.data.date || "").trim().slice(0, 32) || formatTodayDate();
      const allReadBlocks = chapters.length > 0 ? chapters.flatMap((c) => c.body) : body;
      const readTime = String(parsed.data.readTime || "").trim().slice(0, 20) || estimateReadTime(allReadBlocks);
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
          "UPDATE posts SET issue = ?, category = ?, date = ?, read_time = ?, title = ?, excerpt = ?, body_json = ?, chapters_json = ?, published = ?, nsfw = ?, cover_image = ?, layout = ? WHERE id = ?"
        )
          .bind(
            issue,
            category,
            date,
            readTime,
            title,
            excerpt,
            JSON.stringify(body),
            JSON.stringify(chapters),
            published,
            nsfw,
            coverImage,
            layout,
            id
          )
          .run();
        const row = await env.DB.prepare(
          "SELECT id, issue, category, date, read_time, title, excerpt, body_json, chapters_json, published, nsfw, cover_image, layout, created_at FROM posts WHERE id = ?"
        )
          .bind(id)
          .first<DbPostRow>();
        if (!row) return jsonResponse({ error: "Post not found." }, 404);
        invalidatePublishedPostsCache();
        if (published === 1) {
          const roomSlug = CATEGORY_TO_SLUG[category] || "ink";
          const ping = pingIndexNow(url.origin, [`/p/${encodeURIComponent(id)}`, `/${roomSlug}`, "/"]);
          ctx?.waitUntil(ping);
        }
        return jsonResponse({ post: rowToPost(row, true) });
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
        chapters_json: JSON.stringify(chapters),
        published,
        nsfw,
        cover_image: coverImage,
        layout
      };
      memoryPosts.set(id, updated);
      return jsonResponse({ post: rowToPost(updated, true) });
    }

    if (request.method === "DELETE") {
      if (env.DB) {
        await env.DB.batch([
          env.DB.prepare("DELETE FROM posts WHERE id = ?").bind(id),
          env.DB.prepare("DELETE FROM reactions WHERE post_id = ?").bind(id)
        ]);
        invalidatePublishedPostsCache();
        const ping = pingIndexNow(url.origin, [`/p/${encodeURIComponent(id)}`, "/"]);
        ctx?.waitUntil(ping);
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
    memoryState.visitors = 0;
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
      memoryState.pinterestSource = normalizedSource;
    }
    invalidatePinterestCache();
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

