import { motion } from "motion/react";

interface EmptyStateIllustrationProps {
  query: string;
  onReset: () => void;
}

export function EmptyStateIllustration({ query, onReset }: EmptyStateIllustrationProps) {
  const isSearchEmpty = query.trim().length > 0;

  return (
    <motion.div
      className="empty-state"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
    >
      <img
        src="/assets/cat-searching.gif"
        alt="Ginger looking around"
        className="empty-cat-gif"
        width={84}
        height={84}
        loading="lazy"
        decoding="async"
      />

      <p className="empty-title">
        {isSearchEmpty ? `Nothing came up for “${query.trim()}”.` : "Nothing written here yet."}
      </p>
      <p className="empty-sub">
        {isSearchEmpty
          ? "Try another word or clear the search."
          : "Check back soon — we're still getting settled in."}
      </p>
      <button type="button" className="text-cta" onClick={onReset}>
        {isSearchEmpty ? "Clear filters" : "View all writing"}
      </button>
    </motion.div>
  );
}
