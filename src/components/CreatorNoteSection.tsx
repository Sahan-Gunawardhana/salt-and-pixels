import { useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { SendIcon } from "@animateicons/react/lucide/send-icon";
import { checkNoteSafety, extractSafeLinkPreviews } from "../utils/noteSafety";
import { DepixelHeading } from "./DepixelHeading";
import { sound } from "../utils/sound";

export function CreatorNoteSection() {
  const [sender, setSender] = useState("");
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [focused, setFocused] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);

  const liveSafety = useMemo(() => {
    if (!text.trim() && !sender.trim()) return { ok: true as const };
    return checkNoteSafety(text, sender);
  }, [text, sender]);

  const linkPreviews = useMemo(() => extractSafeLinkPreviews(text), [text]);
  const canSend = !sending && text.trim().length >= 2 && liveSafety.ok;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = text.trim();
    if (cleaned.length < 2 || !liveSafety.ok) return;

    setSending(true);
    setServerError(null);

    try {
      const res = await fetch("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sender: sender.trim(),
          text: cleaned
        })
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setServerError(data.error || "Couldn't send that right now.");
        setSending(false);
        return;
      }

      sound.playCopyChime();
      setSent(true);
      setSender("");
      setText("");
    } catch {
      setServerError("Couldn't reach the server right now.");
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="section section-letterbox" id="note">
      <div className="container">
        <div className={`stationery-spread reveal-fade ${focused ? "is-writing" : ""}`}>
          <div className="stationery-head">
            <div>
              <p className="kicker">
                <span>05</span>
                <span className="desk-status">· private note</span>
              </p>
              <DepixelHeading as="h2" text="Leave us a note" className="display-heading" />
              <p className="stationery-sub">
                Got a song we should hear, a random thought, or just wanna say hi? Drop it here. It stays private, nothing goes public.
              </p>
            </div>

            <div className="stationery-stamp" aria-hidden="true">
              <span className="stationery-stamp-top">AIR MAIL</span>
              <span className="stationery-stamp-mid">✉</span>
              <span className="stationery-stamp-bot">PRIVATE</span>
            </div>
          </div>

          <div className="stationery-body">
            <AnimatePresence mode="wait">
              {sent ? (
                <motion.div
                  key="sent"
                  className="stationery-sent"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ type: "spring", stiffness: 300, damping: 28 }}
                >
                  <div className="letterbox-mail-stage" aria-hidden="true">
                    <svg className="letterbox-mail-trail" viewBox="0 0 180 40" fill="none">
                      <motion.path
                        d="M 8 28 Q 56 6, 108 22 T 168 12"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeDasharray="4 5"
                        strokeLinecap="round"
                        initial={{ pathLength: 0, opacity: 0 }}
                        animate={{ pathLength: 1, opacity: 0.55 }}
                        transition={{ duration: 0.9, delay: 0.15, ease: [0.22, 1, 0.36, 1] }}
                      />
                    </svg>

                    <motion.div
                      className="letterbox-envelope"
                      initial={{ x: -54, y: 14, rotate: -10, scale: 0.85, opacity: 0 }}
                      animate={{
                        x: [-54, 8, 56, 72],
                        y: [14, -4, 4, -8],
                        rotate: [-10, -4, 4, -6],
                        scale: [0.85, 1.04, 1, 0.96],
                        opacity: [0, 1, 1, 1]
                      }}
                      transition={{ duration: 1.15, ease: [0.22, 1, 0.36, 1] }}
                    >
                      <svg width="44" height="32" viewBox="0 0 44 32" fill="none">
                        <rect
                          x="1.5"
                          y="3.5"
                          width="41"
                          height="27"
                          rx="4"
                          fill="var(--paper)"
                          stroke="currentColor"
                          strokeWidth="1.6"
                        />
                        <motion.path
                          d="M 2.5 5 L 22 18.5 L 41.5 5"
                          stroke="currentColor"
                          strokeWidth="1.6"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          initial={{ pathLength: 0 }}
                          animate={{ pathLength: 1 }}
                          transition={{ duration: 0.45, delay: 0.15 }}
                        />
                        <motion.circle
                          cx="22"
                          cy="17"
                          r="3.2"
                          fill="var(--accent-butter)"
                          initial={{ scale: 0 }}
                          animate={{ scale: [0, 1.35, 1] }}
                          transition={{ duration: 0.4, delay: 0.48 }}
                        />
                      </svg>
                    </motion.div>
                  </div>

                  <p className="stationery-sent-title">Got it — thanks for stopping by &lt;3</p>
                  <button
                    type="button"
                    className="letterbox-again-btn"
                    onClick={() => {
                      sound.playTabTick();
                      setSent(false);
                    }}
                  >
                    Send another →
                  </button>
                </motion.div>
              ) : (
                <motion.form
                  key="form"
                  className="stationery-form"
                  onSubmit={handleSubmit}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.24 }}
                >
                  <div
                    className={`stationery-ruled-pad ${
                      !liveSafety.ok && liveSafety.field !== "sender" ? "has-warning" : ""
                    }`}
                  >
                    <div ref={mirrorRef} className="stationery-magic-mirror" aria-hidden="true">
                      {text.length === 0 ? (
                        <span className="letterbox-magic-placeholder">Say anything...</span>
                      ) : (
                        Array.from(text).map((ch, idx) => (
                          <span key={idx} className="magic-ink-char">
                            {ch}
                          </span>
                        ))
                      )}
                      {focused && <span className="magic-ink-caret" />}
                    </div>

                    <textarea
                      className="stationery-textarea"
                      aria-label="Leave us a note"
                      maxLength={500}
                      rows={4}
                      value={text}
                      onFocus={() => setFocused(true)}
                      onBlur={() => setFocused(false)}
                      onScroll={(e) => {
                        if (mirrorRef.current) {
                          mirrorRef.current.scrollTop = e.currentTarget.scrollTop;
                        }
                      }}
                      onChange={(e) => {
                        setText(e.target.value);
                        if (serverError) setServerError(null);
                      }}
                      disabled={sending}
                    />

                    {text.length > 0 && (
                      <span className="stationery-count" aria-hidden="true">
                        {text.length}/500
                      </span>
                    )}
                  </div>

                  {/* Live Safe Link Previews */}
                  <AnimatePresence>
                    {linkPreviews.length > 0 && (
                      <motion.div
                        className="letterbox-link-previews"
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.24 }}
                      >
                        {linkPreviews.map((link) => (
                          <div key={link.url} className="link-preview-card">
                            <span className="link-preview-badge" aria-hidden="true">
                              {link.badge}
                            </span>
                            <div className="link-preview-meta">
                              <span className="link-preview-site">
                                {link.siteName} · {link.kindLabel}
                              </span>
                              <span className="link-preview-path">{link.pathLabel}</span>
                            </div>
                          </div>
                        ))}
                      </motion.div>
                    )}
                  </AnimatePresence>

                  <div className="stationery-signoff">
                    <label className="stationery-sig-wrap">
                      <span className="stationery-sig-dash" aria-hidden="true">
                        —
                      </span>
                      <input
                        type="text"
                        className={`stationery-sig-input ${
                          !liveSafety.ok && liveSafety.field === "sender" ? "has-warning" : ""
                        }`}
                        placeholder="Name (optional)"
                        maxLength={40}
                        value={sender}
                        onFocus={() => setFocused(true)}
                        onBlur={() => setFocused(false)}
                        onChange={(e) => {
                          setSender(e.target.value);
                          if (serverError) setServerError(null);
                        }}
                        disabled={sending}
                      />
                    </label>

                    <motion.button
                      type="submit"
                      className="letterbox-send-btn icon-trigger"
                      disabled={!canSend}
                      whileHover={canSend ? { y: -1 } : undefined}
                      whileTap={canSend ? { scale: 0.96 } : undefined}
                    >
                      <span>{sending ? "Sending..." : "Send"}</span>
                      <SendIcon size={14} />
                    </motion.button>
                  </div>

                  {/* Single-Style Filter Notice (only appears when tripped) */}
                  <AnimatePresence mode="wait">
                    {!liveSafety.ok && liveSafety.message && (
                      <motion.p
                        key={`warn-${liveSafety.kind}-${liveSafety.message}`}
                        className="letterbox-live-note"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.18 }}
                      >
                        {liveSafety.message.split(" ").map((word, idx) => (
                          <motion.span
                            key={`${word}-${idx}`}
                            className="ink-reveal-word"
                            initial={{ opacity: 0, y: 5, filter: "blur(3px)" }}
                            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                            transition={{
                              duration: 0.32,
                              delay: Math.min(idx * 0.03, 0.34),
                              ease: [0.22, 1, 0.36, 1]
                            }}
                          >
                            {word}{" "}
                          </motion.span>
                        ))}
                      </motion.p>
                    )}
                  </AnimatePresence>

                  {serverError && <p className="letterbox-live-note">{serverError}</p>}
                </motion.form>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </section>
  );
}
