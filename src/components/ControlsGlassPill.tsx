import type React from "react";
import { EclipseThemeToggle } from "./EclipseThemeToggle";
import { SoundWaveToggle } from "./SoundWaveToggle";

interface ControlsGlassPillProps {
  isNight: boolean;
  onToggleNight: (e: React.MouseEvent<HTMLButtonElement>) => void;
  soundOn: boolean;
  onToggleSound: () => void;
  className?: string;
}

/** Unified 16-bit pixel-art control pill housing Day/Night and Sound toggles. */
export function ControlsGlassPill({
  isNight,
  onToggleNight,
  soundOn,
  onToggleSound,
  className = ""
}: ControlsGlassPillProps) {
  return (
    <div
      className={`px-controls-pill ${isNight ? "is-night" : "is-day"} ${className}`.trim()}
      role="group"
      aria-label="Theme and sound controls"
    >
      <EclipseThemeToggle isNight={isNight} onToggle={onToggleNight} />
      <span className="px-controls-divider" aria-hidden="true" />
      <SoundWaveToggle soundOn={soundOn} isNight={isNight} onToggle={onToggleSound} />
    </div>
  );
}
