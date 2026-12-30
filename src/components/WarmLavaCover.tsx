import { useMemo } from "react";
import type { Category } from "../data/essays";
import { getWarmDesignSpec } from "../utils/warmCoverEngine";

interface WarmLavaCoverProps {
  seedText: string;
  category?: Category | string;
  className?: string;
}

export function WarmLavaCover({ seedText, category, className = "" }: WarmLavaCoverProps) {
  const spec = useMemo(() => getWarmDesignSpec(seedText, category), [seedText, category]);

  return (
    <div
      className={`warm-lava-cover ${className}`}
      style={{
        background: `linear-gradient(135deg, ${spec.bg} 0%, ${spec.bgAlt} 100%)`
      }}
      aria-hidden="true"
    >
      <div className="warm-lava-blobs">
        {spec.blobs.map((b, i) => (
          <span
            key={i}
            className={`warm-lava-blob is-path-${i % 3}`}
            style={
              {
                left: `${Math.round((b.cx / 600) * 100)}%`,
                top: `${Math.round((b.cy / 340) * 100)}%`,
                width: `${Math.round((b.rx * 2.25) / 6)}%`,
                height: `${Math.round((b.ry * 2.35) / 3.4)}%`,
                background: `radial-gradient(circle at 38% 36%, ${b.color}, ${b.color}cc 58%, transparent 78%)`,
                opacity: b.opacity,
                animationDuration: `${b.dur}s`,
                animationDelay: `${-(i * 2.3)}s`,
                "--lava-dx": `${Math.round(b.dx * 0.45)}px`,
                "--lava-dy": `${Math.round(b.dy * 0.45)}px`
              } as React.CSSProperties
            }
          />
        ))}
      </div>
      <div className="warm-lava-grain" />
    </div>
  );
}
