import type React from "react";

interface EclipseThemeToggleProps {
  isNight: boolean;
  onToggle: (e: React.MouseEvent<HTMLButtonElement>) => void;
  className?: string;
}

/** Crisp 16x16 pixel-art Day/Night toggle button (Sun <-> Crescent Moon + stars). */
export function EclipseThemeToggle({
  isNight,
  onToggle,
  className = ""
}: EclipseThemeToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={isNight}
      aria-label={isNight ? "Switch to day theme" : "Switch to night theme"}
      title={isNight ? "Switch to day" : "Switch to night"}
      onClick={onToggle}
      className={`px-ctrl-btn ${isNight ? "is-night" : "is-day"} ${className}`.trim()}
    >
      <svg
        className="px-ctrl-svg"
        viewBox="0 0 16 16"
        width="18"
        height="18"
        shapeRendering="crispEdges"
        aria-hidden="true"
      >
        {isNight ? (
          /* 16-bit Pixel Crescent Moon + 2 tiny stars */
          <>
            <g fill="#f3efe4">
              <rect x="6" y="3" width="3" height="1" />
              <rect x="4" y="4" width="3" height="1" />
              <rect x="3" y="5" width="3" height="1" />
              <rect x="3" y="6" width="2" height="4" />
              <rect x="3" y="10" width="3" height="1" />
              <rect x="4" y="11" width="4" height="1" />
              <rect x="6" y="12" width="4" height="1" />
              <rect x="10" y="11" width="2" height="1" />
            </g>
            <g fill="#f4c95d">
              <rect x="11" y="3" width="1" height="1" />
              <rect x="10" y="4" width="3" height="1" />
              <rect x="11" y="5" width="1" height="1" />
              <rect x="12" y="8" width="1" height="1" />
            </g>
          </>
        ) : (
          /* 16-bit Pixel Golden Sun */
          <>
            <g fill="#d98a12">
              <rect x="7" y="1" width="2" height="2" />
              <rect x="7" y="13" width="2" height="2" />
              <rect x="1" y="7" width="2" height="2" />
              <rect x="13" y="7" width="2" height="2" />
              <rect x="3" y="3" width="1" height="1" />
              <rect x="12" y="3" width="1" height="1" />
              <rect x="3" y="12" width="1" height="1" />
              <rect x="12" y="12" width="1" height="1" />
            </g>
            <g fill="#f4b938">
              <rect x="6" y="4" width="4" height="1" />
              <rect x="5" y="5" width="6" height="1" />
              <rect x="4" y="6" width="8" height="4" />
              <rect x="5" y="10" width="6" height="1" />
              <rect x="6" y="11" width="4" height="1" />
            </g>
            <rect x="6" y="6" width="2" height="2" fill="#fff2b8" />
          </>
        )}
      </svg>
    </button>
  );
}
