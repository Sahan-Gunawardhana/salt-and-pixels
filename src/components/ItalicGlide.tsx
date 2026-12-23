interface ItalicGlideProps {
  text: string;
  className?: string;
}

/**
 * Single-element smooth slant glide (zero double-text ghosting).
 */
export function ItalicGlide({ text, className = "" }: ItalicGlideProps) {
  return <span className={`italic-glide ${className}`}>{text}</span>;
}
