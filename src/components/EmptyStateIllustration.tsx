import { useEffect, useRef } from "react";
import { motion } from "motion/react";
import { CoffeeIcon, type CoffeeIconHandle } from "@animateicons/react/lucide/coffee-icon";
import { SearchXIcon, type SearchXIconHandle } from "@animateicons/react/lucide/search-x-icon";

interface EmptyStateIllustrationProps {
  query: string;
  onReset: () => void;
}

export function EmptyStateIllustration({ query, onReset }: EmptyStateIllustrationProps) {
  const isSearchEmpty = query.trim().length > 0;
  const searchRef = useRef<SearchXIconHandle>(null);
  const coffeeRef = useRef<CoffeeIconHandle>(null);

  useEffect(() => {
    const start = window.setTimeout(() => {
      if (isSearchEmpty) {
        searchRef.current?.startAnimation();
      } else {
        coffeeRef.current?.startAnimation();
      }
    }, 120);

    const interval = window.setInterval(() => {
      if (!isSearchEmpty) coffeeRef.current?.startAnimation();
    }, 2600);

    return () => {
      window.clearTimeout(start);
      window.clearInterval(interval);
    };
  }, [isSearchEmpty, query]);

  return (
    <motion.div
      className="empty-state"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
    >
      <div
        className="empty-icon-stage"
        onMouseEnter={() => {
          if (isSearchEmpty) {
            searchRef.current?.startAnimation();
          } else {
            coffeeRef.current?.startAnimation();
          }
        }}
      >
        {isSearchEmpty ? (
          <SearchXIcon ref={searchRef} size={42} />
        ) : (
          <CoffeeIcon ref={coffeeRef} size={42} />
        )}
      </div>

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
