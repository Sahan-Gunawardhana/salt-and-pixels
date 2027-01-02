interface SoundWaveToggleProps {
  soundOn: boolean;
  isNight: boolean;
  onToggle: () => void;
  className?: string;
}

/** Crisp 16x16 pixel-art Mute / Sound On toggle button. */
export function SoundWaveToggle({
  soundOn,
  isNight,
  onToggle,
  className = ""
}: SoundWaveToggleProps) {
  const speakerColor = soundOn
    ? isNight
      ? "#f4c95d"
      : "#c98212"
    : isNight
      ? "#8f9db0"
      : "#676d74";

  return (
    <button
      type="button"
      role="switch"
      aria-checked={soundOn}
      aria-label={soundOn ? "Mute subtle site sounds" : "Enable subtle site sounds"}
      title={soundOn ? "Mute sounds" : "Enable subtle sounds"}
      onClick={onToggle}
      className={`px-ctrl-btn ${soundOn ? "is-on" : "is-muted"} ${className}`.trim()}
    >
      <svg
        className="px-ctrl-svg"
        viewBox="0 0 16 16"
        width="18"
        height="18"
        shapeRendering="crispEdges"
        aria-hidden="true"
      >
        {/* Pixel Speaker Body */}
        <g fill={speakerColor}>
          <rect x="2" y="6" width="3" height="4" />
          <rect x="5" y="5" width="1" height="6" />
          <rect x="6" y="4" width="1" height="8" />
          <rect x="7" y="3" width="1" height="10" />
        </g>

        {soundOn ? (
          /* Pixel Sound Waves */
          <g fill={speakerColor}>
            <rect x="9" y="5" width="1" height="1" />
            <rect x="10" y="6" width="1" height="4" />
            <rect x="9" y="10" width="1" height="1" />
            <rect x="12" y="4" width="1" height="1" />
            <rect x="13" y="5" width="1" height="6" />
            <rect x="12" y="11" width="1" height="1" />
          </g>
        ) : (
          /* Pixel Mute X */
          <g fill={speakerColor}>
            <rect x="10" y="6" width="1" height="1" />
            <rect x="13" y="6" width="1" height="1" />
            <rect x="11" y="7" width="2" height="2" />
            <rect x="10" y="9" width="1" height="1" />
            <rect x="13" y="9" width="1" height="1" />
          </g>
        )}
      </svg>
    </button>
  );
}
