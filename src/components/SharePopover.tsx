import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CheckIcon } from "@animateicons/react/lucide/check-icon";
import { LinkIcon } from "@animateicons/react/lucide/link-icon";
import { SendIcon, type SendIconHandle } from "@animateicons/react/lucide/send-icon";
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
  variant?: "editorial" | "universe" | "footer" | "pill";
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

  const canNativeShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const cleanUrl = getCleanShareUrl(options.cleanPath);
  const shareText = `${options.title} — salt & pixels`;
  const ogImageUrl = `${typeof window !== "undefined" ? window.location.origin : "https://saltandpixels.com"}/assets/og-card.png`;

  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(`${shareText}\n${cleanUrl}`)}`;
  const pinterestUrl = `https://pinterest.com/pin/create/button/?url=${encodeURIComponent(cleanUrl)}&media=${encodeURIComponent(ogImageUrl)}&description=${encodeURIComponent(shareText)}`;
  const xUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(cleanUrl)}`;
  const telegramUrl = `https://t.me/share/url?url=${encodeURIComponent(cleanUrl)}&text=${encodeURIComponent(shareText)}`;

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
    navigator.clipboard?.writeText(cleanUrl).catch(() => {});
    sound.playCopyChime();
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const handleInstagram = async () => {
    sound.playCopyChime();
    navigator.clipboard?.writeText(cleanUrl).catch(() => {});
    await downloadPlatformCard(options, filename, "instagram");
    setSavedStatus("Story card saved · link copied");
    window.setTimeout(() => setSavedStatus(null), 2600);
  };

  const handleSaveCard = async () => {
    sound.playCopyChime();
    await downloadPlatformCard(options, filename, "whatsapp");
    setSavedStatus("Card saved");
    window.setTimeout(() => setSavedStatus(null), 2200);
  };

  const handleNativeShare = async () => {
    sound.playPageFlip();
    try {
      const blob = await renderPlatformCardBlob(options, "whatsapp");
      const file = blob ? new File([blob], `${filename}.png`, { type: "image/png" }) : null;
      const shareData: ShareData = {
        title: options.title,
        text: options.subtitle || options.title,
        url: cleanUrl
      };
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
        shareData.files = [file];
      }
      await navigator.share(shareData);
      setOpen(false);
    } catch {
      // user cancelled
    }
  };

  const triggerClass =
    variant === "footer"
      ? "footer-link-item"
      : variant === "universe"
        ? "obs-link"
        : variant === "pill"
          ? "reader-mug-btn"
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
                onClick={() => {
                  sound.playTabTick();
                  setOpen(false);
                }}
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
                onClick={() => {
                  sound.playTabTick();
                  setOpen(false);
                }}
              >
                <PinterestSvg />
                <span>Pinterest</span>
              </a>

              <a
                href={xUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="share-social-chip"
                onClick={() => {
                  sound.playTabTick();
                  setOpen(false);
                }}
              >
                <XSvg />
                <span>X</span>
              </a>

              <a
                href={telegramUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="share-social-chip"
                onClick={() => {
                  sound.playTabTick();
                  setOpen(false);
                }}
              >
                <TelegramSvg />
                <span>Telegram</span>
              </a>

              {canNativeShare && (
                <button type="button" className="share-social-chip" onClick={handleNativeShare}>
                  <svg
                    width={14}
                    height={14}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.85}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 3v12" />
                    <path d="m8 7 4-4 4 4" />
                    <path d="M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" />
                  </svg>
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
