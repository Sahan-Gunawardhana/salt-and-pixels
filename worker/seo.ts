import { type Env } from "./types";
import { loadPublishedPosts } from "./db";
import { escapeXml, isTrustedSearchEngine } from "./security";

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

export const ROOM_SEO: Record<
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

export const CATEGORY_TO_SLUG: Record<string, string> = {
  "salt & ink.": "ink",
  "salt & stories.": "stories",
  "salt & silence.": "silence",
  "salt & curiosity.": "curiosity",
  "salt & frames.": "frames",
  "salt & static.": "static"
};

export const INDEXNOW_KEY = "7f4c9a2e8b1d6e0f3a5c8d2b4e7f9a1c";
const COPYRIGHT_NOTICE =
  "© 2027 salt & pixels. All rights reserved. No part of this publication may be used for AI training without prior written permission.";

export function handleIndexNowKey(): Response {
  return new Response(INDEXNOW_KEY, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=86400, s-maxage=86400"
    }
  });
}

export async function pingIndexNow(origin: string, paths: string[]): Promise<void> {
  try {
    const parsedOrigin = new URL(origin);
    if (
      parsedOrigin.hostname === "localhost" ||
      parsedOrigin.hostname === "127.0.0.1" ||
      parsedOrigin.hostname.endsWith(".workers.dev")
    ) {
      return;
    }
    const urlList = Array.from(
      new Set(paths.map((p) => (p.startsWith("http") ? p : `${parsedOrigin.origin}${p}`)))
    ).slice(0, 20);
    if (urlList.length === 0) return;

    await fetch("https://api.indexnow.org/indexnow", {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        host: parsedOrigin.host,
        key: INDEXNOW_KEY,
        keyLocation: `${parsedOrigin.origin}/${INDEXNOW_KEY}.txt`,
        urlList
      }),
      signal: AbortSignal.timeout(3500)
    });
  } catch {
    // Non-fatal: never block publishing on search engine ping
  }
}

function buildSmartMetaDescription(excerpt: string, blocks: string[], category: string): string {
  const cleanExcerpt = excerpt.replace(/\s+/g, " ").trim();
  const firstBody = (
    blocks.find(
      (b) =>
        b.trim() &&
        !b.startsWith("```") &&
        !b.trim().startsWith("![") &&
        !/^[-*_]{3,}$/.test(b.trim())
    ) || ""
  )
    .replace(/^(?:>|!|#{1,3}|[-*])\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();

  let combined = cleanExcerpt || firstBody;
  if (cleanExcerpt && cleanExcerpt.length < 85 && firstBody && !firstBody.startsWith(cleanExcerpt)) {
    const sep = /[.!?…]$/.test(cleanExcerpt) ? " " : " — ";
    combined = `${cleanExcerpt}${sep}${firstBody}`;
  }
  if (!combined) {
    combined = `Read on ${category} at salt & pixels.`;
  }
  if (combined.length <= 158) return combined;
  const cut = combined.slice(0, 155);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 100 ? cut.slice(0, lastSpace) : cut).trim()}…`;
}

function safeJsonLd(obj: unknown): string {
  return JSON.stringify(obj).replace(/</g, "\\u003c");
}

export async function handleLlmsTxt(url: URL, env: Env): Promise<Response> {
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
- ${COPYRIGHT_NOTICE}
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

export async function handleSeoHtml(request: Request, url: URL, env: Env): Promise<Response> {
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
    const isPinterestCrawler = /pinterest/i.test(request.headers.get("User-Agent") || "");
    // Prefer explicit coverImage for messaging/social previews, but never carry over article images to Pinterest
    let rawCover = isPinterestCrawler ? "" : post.coverImage || "";
    if (!rawCover && !isPinterestCrawler) {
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
    }
    const allSeoBlocks =
      post.chapters && post.chapters.length > 0
        ? post.chapters.flatMap((c) => c.body)
        : post.body;
    const cleanDesc = buildSmartMetaDescription(post.excerpt || "", allSeoBlocks, post.category);
    const isoDate = post.createdAt ? new Date(post.createdAt).toISOString() : undefined;
    const wordCount = allSeoBlocks.join(" ").trim().split(/\s+/).filter(Boolean).length;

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
          copyrightYear: 2027,
          copyrightNotice: COPYRIGHT_NOTICE,
          copyrightHolder: { "@id": `${origin}/#organization` },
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
      ? post.chapters && post.chapters.length > 0
        ? post.chapters
            .map(
              (c) =>
                `<section><h2>${escapeXml(c.title)}</h2>${renderBlocksAsSemanticHtml(c.body)}</section>`
            )
            .join("")
        : renderBlocksAsSemanticHtml(post.body)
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
          copyrightYear: 2027,
          copyrightNotice: COPYRIGHT_NOTICE,
          copyrightHolder: { "@id": `${origin}/#organization` },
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

export async function handleRssFeed(url: URL, env: Env): Promise<Response> {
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
    <copyright>${escapeXml(COPYRIGHT_NOTICE)}</copyright>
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

export async function handleSitemap(url: URL, env: Env): Promise<Response> {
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
      lastmod: latestOverallIso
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

export function handleRobots(url: URL): Response {
  const txt = `# ${COPYRIGHT_NOTICE}
# Cloudflare Content Signals: allow search discovery, prohibit AI training & full-text ingestion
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



export async function handleOgImage(request: Request, url: URL, env: Env): Promise<Response> {
  const edgeCache = (caches as unknown as { default?: Cache }).default;
  const cacheKey = new Request(url.toString(), { method: "GET" });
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
  return env.ASSETS.fetch(new Request(`${url.origin}/assets/og-card.jpg`, { method: request.method }));
}
