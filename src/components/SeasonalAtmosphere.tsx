export type Season = "spring" | "summer" | "autumn" | "winter";
export type WeatherKind = "clear" | "cloudy" | "fog" | "rain" | "storm" | "snow";

interface SeasonalAtmosphereProps {
  season: Season;
  weather?: WeatherKind;
}

// 12 lightweight GPU-only particles (pure CSS transform, zero JS loop)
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

const RAIN_DROPS = [
  { left: "5%", delay: "0s", dur: "1.45s", len: 24 },
  { left: "11%", delay: "-0.7s", dur: "1.32s", len: 18 },
  { left: "18%", delay: "-0.3s", dur: "1.55s", len: 28 },
  { left: "25%", delay: "-1.1s", dur: "1.28s", len: 20 },
  { left: "33%", delay: "-0.5s", dur: "1.48s", len: 26 },
  { left: "41%", delay: "-0.9s", dur: "1.35s", len: 19 },
  { left: "49%", delay: "-0.2s", dur: "1.52s", len: 25 },
  { left: "57%", delay: "-1.2s", dur: "1.3s", len: 21 },
  { left: "64%", delay: "-0.6s", dur: "1.44s", len: 27 },
  { left: "72%", delay: "-0.85s", dur: "1.38s", len: 20 },
  { left: "79%", delay: "-0.15s", dur: "1.5s", len: 24 },
  { left: "86%", delay: "-1.0s", dur: "1.34s", len: 18 },
  { left: "93%", delay: "-0.4s", dur: "1.46s", len: 23 }
];

export function SeasonalAtmosphere({ season, weather = "clear" }: SeasonalAtmosphereProps) {
  if (weather === "rain" || weather === "storm") {
    return (
      <div className={`season-fx season-fx-${weather}`} aria-hidden="true">
        {weather === "storm" && <span className="weather-storm-shimmer" />}
        {RAIN_DROPS.map((d, idx) => (
          <span
            key={idx}
            className="weather-rain-drop"
            style={{
              left: d.left,
              height: `${d.len}px`,
              animationDelay: d.delay,
              animationDuration: d.dur
            }}
          />
        ))}
      </div>
    );
  }

  if (weather === "fog" || weather === "cloudy") {
    return (
      <div className={`season-fx season-fx-${weather}`} aria-hidden="true">
        <span className="weather-mist-band is-top" />
        <span className="weather-mist-band is-mid" />
      </div>
    );
  }

  const effectiveSeason = weather === "snow" ? "winter" : season;

  return (
    <div className={`season-fx season-fx-${effectiveSeason}`} aria-hidden="true">
      {PARTICLES.map((p, idx) => (
        <span
          key={idx}
          className="season-particle"
          style={
            {
              left: p.left,
              width: `${p.size}px`,
              height:
                effectiveSeason === "autumn" || effectiveSeason === "spring"
                  ? `${p.size + 3}px`
                  : `${p.size}px`,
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
