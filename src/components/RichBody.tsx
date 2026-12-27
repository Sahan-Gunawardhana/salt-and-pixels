import { useState, type ReactNode } from "react";
import { sound } from "../utils/sound";

/**
 * Splits raw editor text into blocks on blank lines while keeping
 * fenced code blocks (``` ... ```) intact even if they contain blank lines.
 */
export function splitRichBlocks(raw: string): string[] {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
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

    if (inFence) {
      buf.push(line);
    } else if (line.trim() === "") {
      flush();
    } else {
      buf.push(line);
    }
  }

  flush();
  return blocks;
}

/**
 * Renders safe inline formatting: **bold**, *italic*, `code`, and [text](https://url).
 */
function renderInline(text: string): ReactNode[] {
  const tokenRe =
    /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g;
  const parts = text.split(tokenRe);

  return parts.map((part, idx) => {
    if (!part) return null;
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return <em key={idx}>{part.slice(1, -1)}</em>;
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code key={idx} className="rich-inline-code">
          {part.slice(1, -1)}
        </code>
      );
    }
    const linkMatch = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
    if (linkMatch) {
      return (
        <a
          key={idx}
          href={linkMatch[2]}
          target="_blank"
          rel="noopener noreferrer"
          className="rich-inline-link"
        >
          {linkMatch[1]}
        </a>
      );
    }
    return part;
  });
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard?.writeText(code).catch(() => {});
    sound.playCopyChime();
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="rich-code-block">
      <div className="rich-code-head">
        <span className="rich-code-lang">{lang || "code"}</span>
        <button type="button" className="rich-code-copy" onClick={handleCopy}>
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="rich-code-pre">
        <code>{code}</code>
      </pre>
    </div>
  );
}

interface RichBodyProps {
  blocks: string[];
  className?: string;
  fontSize?: number;
  preserveLineBreaks?: boolean;
}

export function RichBody({
  blocks,
  className = "reader-content",
  fontSize,
  preserveLineBreaks = false
}: RichBodyProps) {
  return (
    <div className={className} style={fontSize ? { fontSize: `${fontSize}px` } : undefined}>
      {blocks.map((rawBlock, idx) => {
        const block = rawBlock.trim();
        if (!block) return null;

        // Horizontal divider: --- or ***
        if (/^([-*_]){3,}$/.test(block)) {
          return (
            <div key={idx} className="rich-divider" aria-hidden="true">
              <span>·</span>
              <span>·</span>
              <span>·</span>
            </div>
          );
        }

        // Standalone photograph block: ![Caption](/api/media/id) or ![Caption](https://...)
        const photoMatch = block.match(/^!\[([^\]]*)\]\((\/api\/media\/[a-zA-Z0-9_-]+|https:\/\/[^\s)]+)\)$/);
        if (photoMatch) {
          const [, caption, src] = photoMatch;
          return (
            <figure key={idx} className="rich-photo-figure">
              <img
                src={src}
                alt={caption || "Photograph"}
                className="rich-photo-img"
                loading="lazy"
                decoding="async"
              />
              {caption && <figcaption className="rich-photo-caption">{caption}</figcaption>}
            </figure>
          );
        }

        // Fenced code block: ```lang\n...\n```
        if (block.startsWith("```")) {
          const lines = block.split("\n");
          const lang = lines[0].slice(3).trim();
          const lastIsFence = lines.length > 1 && lines[lines.length - 1].trim().startsWith("```");
          const code = lines.slice(1, lastIsFence ? -1 : undefined).join("\n");
          return <CodeBlock key={idx} lang={lang} code={code} />;
        }

        // Large-quotation blockquote: > text (no left accent bar!)
        if (block.startsWith("> ")) {
          const quoteText = block
            .split("\n")
            .map((l) => l.replace(/^>\s?/, ""))
            .join("\n")
            .trim();
          return (
            <blockquote key={idx} className="rich-quote">
              <span className="rich-quote-mark" aria-hidden="true">
                “
              </span>
              <p className="rich-quote-text">{renderInline(quoteText)}</p>
            </blockquote>
          );
        }

        // Subheading: ## Heading or ### Heading
        if (/^#{2,3}\s+/.test(block)) {
          const headingText = block.replace(/^#{2,3}\s+/, "").trim();
          return (
            <h3 key={idx} className="rich-heading">
              {renderInline(headingText)}
            </h3>
          );
        }

        // Margin note / callout: ! note text
        if (block.startsWith("! ")) {
          const noteText = block.replace(/^!\s+/, "").trim();
          return (
            <aside key={idx} className="rich-note">
              <span className="rich-note-label">note</span>
              <p>{renderInline(noteText)}</p>
            </aside>
          );
        }

        // Bullet list: lines starting with - or *
        const lines = block.split("\n");
        if (lines.every((l) => /^[-*]\s+/.test(l.trim()))) {
          return (
            <ul key={idx} className="rich-list">
              {lines.map((l, li) => (
                <li key={li}>{renderInline(l.trim().replace(/^[-*]\s+/, ""))}</li>
              ))}
            </ul>
          );
        }

        // Standard paragraph (preserving single line breaks for poems when requested)
        if (preserveLineBreaks && lines.length > 1) {
          return (
            <p key={idx} className="rich-stanza">
              {lines.map((l, li) => (
                <span key={li}>
                  {renderInline(l)}
                  {li < lines.length - 1 && <br />}
                </span>
              ))}
            </p>
          );
        }

        return <p key={idx}>{renderInline(block)}</p>;
      })}
    </div>
  );
}
