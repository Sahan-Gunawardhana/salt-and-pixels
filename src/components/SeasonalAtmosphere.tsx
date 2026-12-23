export type Season = "spring" | "summer" | "autumn" | "winter";

interface SeasonalAtmosphereProps {
  season: Season;
}

// 14 lightweight GPU-only particles (pure CSS transform, zero JS loop)
const PARTICLES = [
  { left: "6%", delay: "0s", dur: "11s", size: 5, drift: "18px" },
  { left: "14%", delay: "-4s", dur: "13s", size: 4, drift: "-14px" },
  { left: "23%", delay: "-2s", dur: "10.5s", size: 6, drift: "22px" },
  { left: "31%", delay: "-7s", dur: "14s", size: 4, drift: "-18px" },
  { left: "40%", delay: "-1s", dur: "12s", size: 5, drift: "16px" },
  { left: "48%", delay: "-5.5s", dur: "11.5s", size: 4, drift: "-20px" },
  { left: "56%", delay: "-3s", dur: "13.5s", size: 6, drift: "24px" },
  { left: "64%", delay: "-8s", dur: "10.8s", size: 4, drift: "-12px" },
  { left: "72%", delay: "-2.2s", dur: "12.8s", size: 5, drift: "18px" },
  { left: "80%", delay: "-6.4s", dur: "11.2s", size: 4, drift: "-16px" },
  { left: "88%", delay: "-1.5s", dur: "13.2s", size: 5, drift: "20px" },
  { left: "94%", delay: "-4.8s", dur: "12.2s", size: 4, drift: "-14px" }
];

export function SeasonalAtmosphere({ season }: SeasonalAtmosphereProps) {
  return (
    <div className={`season-fx season-fx-${season}`} aria-hidden="true">
      {PARTICLES.map((p, idx) => (
        <span
          key={idx}
          className="season-particle"
          style={
            {
              left: p.left,
              width: `${p.size}px`,
              height: season === "autumn" || season === "spring" ? `${p.size + 3}px` : `${p.size}px`,
              animationDelay: p.delay,
              animationDuration: p.dur,
              "--drift": p.drift
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}

