import {
  RegExpMatcher,
  englishDataset,
  englishRecommendedTransformers
} from "obscenity";

export type SafetyIssueKind = "hate" | "profanity" | "malware_link" | "injection" | "invalid_name";

export interface SafetyResult {
  ok: boolean;
  kind?: SafetyIssueKind;
  field?: "text" | "sender";
  message?: string;
}

export interface SafeLinkPreview {
  url: string;
  host: string;
  siteName: string;
  kindLabel: string;
  badge: string;
  pathLabel: string;
}

// Library-backed profanity matcher (handles leetspeak, homoglyphs, accents, stretched chars)
const obscenityMatcher = new RegExpMatcher({
  ...englishDataset.build(),
  ...englishRecommendedTransformers
});

// SQL Injection & XSS / script injection patterns (defense-in-depth alongside parameterized D1)
const SQLI_PATTERN =
  /(\b(union\s+all\s+select|union\s+select|select\s+.+\s+from|drop\s+(table|database)|delete\s+from|insert\s+into|update\s+\w+\s+set|alter\s+table|truncate\s+table|information_schema|xp_cmdshell|waitfor\s+delay|benchmark\s*\(|sleep\s*\()\b|('|"|`)\s*(or|and)\s*('|"|`)?\d+\s*=\s*\d+|('|"|`)\s*(or|and)\s+\1?\w+\1?\s*=\s*\1?\w+|;\s*--|\/\*[\s\S]*?\*\/)/i;

const XSS_PATTERN =
  /(<\s*\/?\s*(script|iframe|object|embed|svg|img|link|style|meta|form|input)\b|\bon(error|load|click|mouseover|focus|blur|submit)\s*=|\b(document\.cookie|window\.location|localStorage|sessionStorage|eval\s*\(|alert\s*\())/i;

// Threats, death wishes, hate speech & hostile abuse patterns beyond standard profanity
const HOSTILITY_PATTERN =
  /\b(kys|nazi\w*|hitler\w*|swastika\w*|heil\b|white\s*power|1488|lynch\w*)\b|\b(kill\s*(your\s*self|ur\s*self|yourself|urself|you|u\b)|go\s+die|please\s+die|die\s+please|just\s+die|die\s+already|hope\s+(you|u)\s+die|wish\s+(you|u)\s+(would\s+)?die|should\s+die|drop\s+dead|end\s+(your\s*self|yourself|urself)|off\s+(your\s*self|yourself|urself)|hang\s+(your\s*self|yourself|urself)|shoot\s+(your\s*self|yourself|urself)|cut\s+(your\s*self|yourself|urself)|unalive\s+(your\s*self|yourself|urself)|drink\s+bleach|jump\s+off\s+a\s+(bridge|cliff|building)|burn\s+in\s+hell|rot\s+in\s+hell|go\s+to\s+hell|i\s+hate\s+(you|u)\b|everyone\s+hates\s+(you|u)\b|nobody\s+(likes|loves|cares\s+about)\s+(you|u)\b|(you\s+are|youre|ur)\s+(worthless|trash|garbage|pathetic|disgusting|ugly|stupid|a\s+loser)|piece\s+of\s+(trash|garbage)|you\s+suck|shut\s+up|stfu\b|gtfo\b)\b/i;

const QUIRKY_HATE_LINES = [
  "So much hate for how tall you are.",
  "Big feelings for someone typing on a screen. Take a sip of water first.",
  "Whoa, who stole your parking spot? Leave the venom outside.",
  "Your villain arc can wait — this is just a cozy little blog.",
  "That much hostility and not even a hello first? Bold.",
  "Easy, tiger. Ginger the cat is judging you from the windowsill."
];

const QUIRKY_PROFANITY_LINES = [
  "Watch the language, Duckie is literally right there.",
  "Not the sailor mouth in front of the pixel pets.",
  "Spicy vocabulary for today. Soften it a tiny bit?",
  "So much spice for a quiet notebook. Try saying it a bit nicer.",
  "Ginger just flattened her ears at that word."
];

const QUIRKY_LINK_LINES = [
  "Nice try, hackerman. Paste a normal https:// link instead.",
  "That link looks like it wants to sell me a bridge. Direct https:// links only."
];

const BLOCKED_HOSTS = new Set([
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
  "02ip.ru",
  "bmwforum.co",
  "leancoding.co",
  "spottyfly.com"
]);

const RISKY_TLDS = new Set([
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
const URL_EXTRACT_RE = /https?:\/\/[^\s<>"')]+/gi;
const SAFE_NAME_RE = /^[\p{L}\p{N}\s.'_-]{1,40}$/u;

function pickStable(lines: string[], seedText: string): string {
  const key = seedText.trim().slice(0, 14).toLowerCase();
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) | 0;
  }
  return lines[Math.abs(hash) % lines.length];
}

function normalizeForHostility(raw: string): string {
  return raw
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .toLowerCase()
    .replace(/0/g, "o")
    .replace(/[1!|]/g, "i")
    .replace(/3/g, "e")
    .replace(/[4@]/g, "a")
    .replace(/[5$]/g, "s")
    .replace(/7/g, "t")
    .replace(/([a-z])\1{2,}/g, "$1$1")
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ");
}

export function isUrlSafe(rawUrl: string): { safe: boolean; reason?: string; parsed?: URL } {
  if (DANGEROUS_SCHEME_RE.test(rawUrl)) {
    return { safe: false, reason: QUIRKY_LINK_LINES[0] };
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { safe: false, reason: "That link looks a little broken." };
  }
  if (parsed.protocol !== "https:") {
    return { safe: false, reason: "Only https:// links are allowed on the desk." };
  }
  if (parsed.username || parsed.password) {
    return { safe: false, reason: QUIRKY_LINK_LINES[0] };
  }
  const host = parsed.hostname.toLowerCase();
  if (!host || !host.includes(".")) {
    return { safe: false, reason: "That doesn't look like a real domain." };
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":")) {
    return { safe: false, reason: QUIRKY_LINK_LINES[0] };
  }
  if (host.split(".").some((label) => label.startsWith("xn--"))) {
    return { safe: false, reason: QUIRKY_LINK_LINES[0] };
  }
  if (
    BLOCKED_HOSTS.has(host) ||
    Array.from(BLOCKED_HOSTS).some((blocked) => host.endsWith(`.${blocked}`))
  ) {
    return {
      safe: false,
      reason: "No mystery shorteners — paste the actual link so we know where it goes."
    };
  }
  const tld = host.split(".").pop() || "";
  if (RISKY_TLDS.has(tld) || MALWARE_EXT_RE.test(parsed.pathname)) {
    return { safe: false, reason: QUIRKY_LINK_LINES[1] };
  }
  return { safe: true, parsed };
}

export function checkNoteSafety(text: string, sender = ""): SafetyResult {
  const trimmedSender = sender.trim();
  const combined = `${trimmedSender} ${text}`;

  // 1. SQL injection & XSS check on BOTH name and note
  if (SQLI_PATTERN.test(trimmedSender)) {
    return {
      ok: false,
      kind: "injection",
      field: "sender",
      message: "Nice try, Bobby Tables — parameterized queries already beat you to it."
    };
  }
  if (XSS_PATTERN.test(trimmedSender) || DANGEROUS_SCHEME_RE.test(trimmedSender)) {
    return {
      ok: false,
      kind: "injection",
      field: "sender",
      message: "Not the script tag in the name box. Nice try though."
    };
  }
  if (SQLI_PATTERN.test(text)) {
    return {
      ok: false,
      kind: "injection",
      field: "text",
      message: "Nice try, Bobby Tables — parameterized queries already beat you to it."
    };
  }
  if (XSS_PATTERN.test(text) || DANGEROUS_SCHEME_RE.test(text)) {
    return {
      ok: false,
      kind: "injection",
      field: "text",
      message: "Not the script tag on a cozy little blog. Nice try though."
    };
  }

  // 2. Strict Name / Recipient field validation (no links/domains, no weird symbols, no hate/profanity even spaced or obfuscated)
  if (trimmedSender) {
    if (
      URL_EXTRACT_RE.test(trimmedSender) ||
      /www\./i.test(trimmedSender) ||
      /\b[a-z0-9-]{2,}\.(com|net|org|io|co|gg|me|xyz|ly|to|tv|app|dev|ai|link)\b/i.test(trimmedSender)
    ) {
      return {
        ok: false,
        kind: "invalid_name",
        field: "sender",
        message: "Keep links out of the name box."
      };
    }
    if (!SAFE_NAME_RE.test(trimmedSender)) {
      return {
        ok: false,
        kind: "invalid_name",
        field: "sender",
        message: "Keep the name simple — letters, numbers, spaces, or a dot/hyphen."
      };
    }
    const normSender = normalizeForHostility(trimmedSender);
    const collapsedSender = normSender.replace(/\s+/g, "");
    if (HOSTILITY_PATTERN.test(normSender) || HOSTILITY_PATTERN.test(collapsedSender)) {
      return {
        ok: false,
        kind: "hate",
        field: "sender",
        message: pickStable(QUIRKY_HATE_LINES, trimmedSender)
      };
    }
    if (
      obscenityMatcher.hasMatch(trimmedSender) ||
      obscenityMatcher.hasMatch(normSender) ||
      obscenityMatcher.hasMatch(collapsedSender)
    ) {
      return {
        ok: false,
        kind: "profanity",
        field: "sender",
        message: pickStable(QUIRKY_PROFANITY_LINES, trimmedSender)
      };
    }
  }

  // 3. Validate any URLs in the message
  const urls = text.match(URL_EXTRACT_RE) || [];
  if (urls.length > 2) {
    return {
      ok: false,
      kind: "malware_link",
      field: "text",
      message: "Easy on the links — one or two max so it feels like a note, not a flyer."
    };
  }
  for (const u of urls) {
    const check = isUrlSafe(u);
    if (!check.safe) {
      return {
        ok: false,
        kind: "malware_link",
        field: "text",
        message: check.reason || QUIRKY_LINK_LINES[0]
      };
    }
  }

  // 4. Hostility & profanity check on message text (with valid URLs stripped)
  const textWithoutUrls = combined.replace(URL_EXTRACT_RE, " ");
  if (HOSTILITY_PATTERN.test(normalizeForHostility(textWithoutUrls))) {
    return {
      ok: false,
      kind: "hate",
      field: "text",
      message: pickStable(QUIRKY_HATE_LINES, textWithoutUrls)
    };
  }

  if (obscenityMatcher.hasMatch(textWithoutUrls)) {
    return {
      ok: false,
      kind: "profanity",
      field: "text",
      message: pickStable(QUIRKY_PROFANITY_LINES, textWithoutUrls)
    };
  }

  return { ok: true };
}

export function extractSafeLinkPreviews(text: string): SafeLinkPreview[] {
  const matches = text.match(URL_EXTRACT_RE) || [];
  const seen = new Set<string>();
  const previews: SafeLinkPreview[] = [];

  for (const raw of matches) {
    const cleanUrl = raw.replace(/[.,!?;:]+$/, "");
    if (seen.has(cleanUrl)) continue;
    const check = isUrlSafe(cleanUrl);
    if (!check.safe || !check.parsed) continue;
    seen.add(cleanUrl);

    const host = check.parsed.hostname.replace(/^www\./, "");
    const path = check.parsed.pathname.replace(/\/+$/, "");

    let siteName = host;
    let kindLabel = "Link";
    let badge = "↗";

    if (host.includes("spotify.com")) {
      siteName = "Spotify";
      kindLabel = path.includes("/track/")
        ? "Song"
        : path.includes("/playlist/")
          ? "Playlist"
          : path.includes("/album/")
            ? "Album"
            : "Music";
      badge = "♪";
    } else if (host === "youtu.be" || host.includes("youtube.com")) {
      siteName = "YouTube";
      kindLabel = path.includes("/shorts/") ? "Short" : "Video";
      badge = "▶";
    } else if (host.includes("music.apple.com")) {
      siteName = "Apple Music";
      kindLabel = "Music";
      badge = "♪";
    } else if (host.includes("soundcloud.com")) {
      siteName = "SoundCloud";
      kindLabel = "Track";
      badge = "♪";
    } else if (host.includes("github.com")) {
      siteName = "GitHub";
      kindLabel = "Repository";
      badge = "</>";
    } else if (host.includes("wikipedia.org")) {
      siteName = "Wikipedia";
      kindLabel = "Article";
      badge = "W";
    } else if (host.includes("substack.com")) {
      siteName = "Substack";
      kindLabel = "Essay";
      badge = "✦";
    } else if (host.includes("letterboxd.com")) {
      siteName = "Letterboxd";
      kindLabel = "Film";
      badge = "★";
    } else if (host.includes("goodreads.com")) {
      siteName = "Goodreads";
      kindLabel = "Book";
      badge = "▤";
    }

    const pathLabel =
      path && path !== "/"
        ? decodeURIComponent(path.slice(1)).replace(/[-_]+/g, " ").slice(0, 56)
        : host;

    previews.push({
      url: cleanUrl,
      host,
      siteName,
      kindLabel,
      badge,
      pathLabel
    });

    if (previews.length >= 2) break;
  }

  return previews;
}
