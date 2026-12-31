import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CheckIcon } from "@animateicons/react/lucide/check-icon";
import { LinkIcon } from "@animateicons/react/lucide/link-icon";
import { SendIcon, type SendIconHandle } from "@animateicons/react/lucide/send-icon";
import { ShareIcon } from "@animateicons/react/lucide/share-icon";
import { DownloadIcon } from "@animateicons/react/lucide/download-icon";
import {
  downloadPlatformCard,
  getCleanShareUrl,
  renderPlatformCardBlob,
  type ShareCardOptions
} from "../utils/shareCard";
import { sound } from "../utils/sound";
import { ItalicGlide } from "./ItalicGlide";

interface SharePopoverProps {
  options: ShareCardOptions;
  /** Filename base for downloaded PNG cards */
  filename: string;
  variant?: "editorial" | "universe" | "footer" | "pill" | "inline";
  align?: "right" | "left";
  direction?: "down" | "up";
  label?: string;
}

function WhatsAppSvg() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
    </svg>
  );
}

function InstagramSvg() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
    </svg>
  );
}

function PinterestSvg() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9.5" />
      <path d="M10.5 16.5l1.6-6.2" />
      <path d="M9.6 12.2a2.8 2.8 0 1 1 4.8 1.5c-.6.7-1.7.8-2.4.1" />
    </svg>
  );
}

function XSvg() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 4l16 16" />
      <path d="M20 4L4 20" />
    </svg>
  );
}

function TelegramSvg() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 3L3 10.5l6.5 2.5L19 6l-7.5 9v5l3.5-3.5 4.5 2.5L21 3z" />
    </svg>
  );
}

export function SharePopover({
  options,
  filename,
  variant = "editorial",
  align = "right",
  direction = "down",
  label = "Share"
}: SharePopoverProps) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [savedStatus, setSavedStatus] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const sendRef = useRef<SendIconHandle>(null);
  const igFileRef = useRef<File | null>(null);
  const pinFileRef = useRef<File | null>(null);

  const canNativeShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const isTouchMobile =
    typeof window !== "undefined" &&
    (window.matchMedia?.("(pointer: coarse)").matches || /iPhone|iPad|iPod|Android/i.test(navigator.userAgent));
  const cleanUrl = getCleanShareUrl(options.cleanPath);
  const safeTitle =
    options.title.length > 90
      ? `${options.title.slice(0, 88).replace(/\s+\S*$/, "")}…`
      : options.title;
  const shareText = `${safeTitle} — salt & pixels`;
  const baseOrigin =
    typeof window !== "undefined" && !window.location.host.endsWith(".workers.dev")
      ? window.location.origin
      : "https://saltandpixels.blog";
  const ogImageUrl = options.coverImage
    ? options.coverImage.startsWith("/")
      ? `${baseOrigin}${options.coverImage}`
      : options.coverImage
    : `${baseOrigin}/assets/og-card.jpg`;

  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(cleanUrl)}`;
  const pinterestUrl = `https://www.pinterest.com/pin/create/button/?url=${encodeURIComponent(cleanUrl)}&media=${encodeURIComponent(ogImageUrl)}&description=${encodeURIComponent(shareText)}`;
  const xUrl = `https://x.com/intent/post?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(cleanUrl)}`;
  const telegramUrl = `https://t.me/share/url?url=${encodeURIComponent(cleanUrl)}&text=${encodeURIComponent(shareText)}`;

  // Pre-render mobile share cards while popover is open so navigator.share({ files })
  // can fire synchronously inside the tap gesture without losing user activation on iOS Safari
  useEffect(() => {
    if (!open || !isTouchMobile) return;
    let cancelled = false;
    renderPlatformCardBlob(options, "instagram")
      .then((blob) => {
        if (!cancelled && blob) {
          igFileRef.current = new File([blob], `${filename}-story.png`, { type: "image/png" });
        }
      })
      .catch(() => {});
    renderPlatformCardBlob(options, "pinterest")
      .then((blob) => {
        if (!cancelled && blob) {
          pinFileRef.current = new File([blob], `${filename}-pin.png`, { type: "image/png" });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, isTouchMobile, options, filename]);

  const closeAfterNav = () => {
    sound.playTabTick();
    window.setTimeout(() => setOpen(false), 220);
  };

  const copyTextSafe = (value: string) => {
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(value).catch(() => {
        const ta = document.createElement("textarea");
        ta.value = value;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        try {
          document.execCommand("copy");
        } catch {
          // ignore
        }
        document.body.removeChild(ta);
      });
      return;
    }
    const ta = document.createElement("textarea");
    ta.value = value;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    try {
      document.execCommand("copy");
    } catch {
      // ignore
    }
    document.body.removeChild(ta);
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const handleCopyCleanLink = () => {
    copyTextSafe(cleanUrl);
    sound.playCopyChime();
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const handleInstagram = () => {
    sound.playCopyChime();
    copyTextSafe(cleanUrl);
    const file = igFileRef.current;
    if (isTouchMobile && file && navigator.share && navigator.canShare?.({ files: [file] })) {
      navigator
        .share({ files: [file], title: options.title, text: shareText })
        .then(() => setOpen(false))
        .catch(() => {});
      return;
    }
    downloadPlatformCard(options, filename, "instagram")
      .then(() => setSavedStatus("Story card saved · link copied"))
      .catch(() => setSavedStatus("Link copied"))
      .finally(() => window.setTimeout(() => setSavedStatus(null), 2600));
  };

  const handlePinterest = (e: React.MouseEvent<HTMLAnchorElement>) => {
    // Pinterest's mobile app hijacks pinterest.com links and drops query params —
    // share the 1000×1500 Pin card + link directly via native share sheet (or save card) on mobile
    if (isTouchMobile) {
      e.preventDefault();
      sound.playCopyChime();
      copyTextSafe(cleanUrl);
      const file = pinFileRef.current;
      if (file && navigator.share && navigator.canShare?.({ files: [file] })) {
        navigator
          .share({ files: [file], title: options.title, text: `${shareText}\n${cleanUrl}` })
          .then(() => setOpen(false))
          .catch(() => {});
        return;
      }
      downloadPlatformCard(options, filename, "pinterest")
        .then(() => setSavedStatus("Pin card saved · link copied"))
        .catch(() => setSavedStatus("Link copied"))
        .finally(() => window.setTimeout(() => setSavedStatus(null), 2600));
      return;
    }
    closeAfterNav();
  };

  const handleSaveCard = async () => {
    sound.playCopyChime();
    try {
      await downloadPlatformCard(options, filename, "whatsapp");
      setSavedStatus("Card saved");
    } catch {
      setSavedStatus("Could not save card");
    }
    window.setTimeout(() => setSavedStatus(null), 2200);
  };

  const handleNativeShare = () => {
    sound.playPageFlip();
    if (!navigator.share) {
      handleCopyCleanLink();
      return;
    }
    // Call synchronously inside user gesture so iOS Safari & mobile Chrome never block it
    navigator
      .share({
        title: options.title,
        text: shareText,
        url: cleanUrl
      })
      .then(() => setOpen(false))
      .catch(() => {
        // user cancelled
      });
  };

  const triggerClass =
    variant === "footer"
      ? "footer-link-item"
      : variant === "universe"
        ? "obs-link"
        : variant === "pill"
          ? "reader-mug-btn"
          : variant === "inline"
            ? "share-inline-btn icon-trigger"
            : "reader-close icon-trigger";

  return (
    <div className="share-popover-anchor" ref={containerRef}>
      <button
        type="button"
        className={triggerClass}
        data-hl={variant === "footer" ? "sky" : undefined}
        aria-expanded={open}
        aria-haspopup="dialog"
        onMouseEnter={() => sendRef.current?.startAnimation()}
        onMouseLeave={() => sendRef.current?.stopAnimation()}
        onClick={() => {
          sound.playTabTick();
          setOpen((v) => !v);
        }}
      >
        {variant === "footer" ? (
          <>
            <span className="footer-item-icon" aria-hidden="true">
              <SendIcon ref={sendRef} size={15} />
            </span>
            <ItalicGlide text={label} className="hl-swipe" />
          </>
        ) : (
          <>
            <SendIcon ref={sendRef} size={14} />
            <span>{label}</span>
          </>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="dialog"
            aria-label="Share"
            className={`share-popover is-${options.theme} align-${align} dir-${direction}`}
            initial={{
              opacity: 0,
              y: direction === "up" ? 14 : -14,
              scale: 0.94,
              filter: "blur(4px)"
            }}
            animate={{
              opacity: 1,
              y: 0,
              scale: 1,
              filter: "blur(0px)"
            }}
            exit={{
              opacity: 0,
              y: direction === "up" ? 10 : -10,
              scale: 0.95,
              filter: "blur(3px)"
            }}
            transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="share-social-grid">
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="share-social-chip"
                onClick={closeAfterNav}
              >
                <WhatsAppSvg />
                <span>WhatsApp</span>
              </a>

              <button
                type="button"
                className="share-social-chip"
                onClick={handleInstagram}
              >
                <InstagramSvg />
                <span>Instagram</span>
              </button>

              <a
                href={pinterestUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="share-social-chip"
                onClick={handlePinterest}
              >
                <PinterestSvg />
                <span>Pinterest</span>
              </a>

              <a
                href={xUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="share-social-chip"
                onClick={closeAfterNav}
              >
                <XSvg />
                <span>X</span>
              </a>

              <a
                href={telegramUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="share-social-chip"
                onClick={closeAfterNav}
              >
                <TelegramSvg />
                <span>Telegram</span>
              </a>

              {canNativeShare && (
                <button type="button" className="share-social-chip" onClick={handleNativeShare}>
                  <ShareIcon size={14} />
                  <span>Other apps</span>
                </button>
              )}
            </div>

            <div className="share-popover-divider" />

            <div className="share-popover-actions">
              <button type="button" className="share-action-btn" onClick={handleCopyCleanLink}>
                {copied ? <CheckIcon size={15} /> : <LinkIcon size={15} />}
                <span>{copied ? "Link copied" : "Copy link"}</span>
              </button>

              <button type="button" className="share-action-btn" onClick={handleSaveCard}>
                {savedStatus ? <CheckIcon size={15} /> : <DownloadIcon size={15} />}
                <span>{savedStatus ?? "Save card"}</span>
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
