import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { sound } from "../utils/sound";
import type { Season, WeatherKind } from "./SeasonalAtmosphere";

export type GreeterAnimal = "cat" | "dog" | "duck";
export type DaylightPhase = "morning" | "afternoon" | "evening" | "night";

const RETURN_STORAGE_KEY = "salt-pixels-seen-before";

const SLEEPY_LINES: Record<GreeterAnimal, string[]> = {
  cat: ["zzz...", "nighty night...", "burrito in a blanket", "five more minutes", "mmm", "go away"],
  duck: ["zzz...", "nighty night", "quack...", "five more quacks", "mimimimi", "tucked in my feathers"],
  dog: ["zzz...", "nighty night...", "woof...", "little snores", "dreaming of sticks", "mmm"]
};

const WOKE_UP_LINES: Record<GreeterAnimal, string[]> = {
  cat: ["hm? oh, Elor!", "you woke the burrito", "this better be good", "staring at you."],
  duck: ["*blink* Elor!", "was dreaming of bread", "oh! hi there!", "is it morning already?"],
  dog: ["OH HI!!", "I WASN'T SLEEPING", "Elor!!", "is it walk time?!"]
};

const DAYLIGHT_LINES: Record<GreeterAnimal, Record<DaylightPhase, string[]>> = {
  cat: {
    morning: ["coffee first, then talk", "sunbeam's on the rug", "too early for opinions", "stretching..."],
    afternoon: ["burrito in a blanket time", "afternoon nap pending", "you've been scrolling a while", "tea?"],
    evening: ["sky's turning peach", "blanket burrito?", "lamp's on, cozy now", "stay a bit"],
    night: ["nighty night...", "why are you still up?", "burrito in a blanket mode", "stars are quiet tonight"]
  },
  duck: {
    morning: ["morning puddle check!", "Elor! good morning", "sun's up, quack", "fresh bread anywhere?"],
    afternoon: ["just vibing by the pond", "did you drink water?", "waddle break", "nice afternoon huh"],
    evening: ["golden hour duck", "almost pajama time", "sunset quack", "sky looks like butter"],
    night: ["nighty night!", "midnight quack", "go sleep soon okay?", "burrito in a blanket?"]
  },
  dog: {
    morning: ["GOOD MORNING!!", "breakfast time??", "big stretchhhh", "ready for today!"],
    afternoon: ["nap or walk? both?", "found a warm spot", "tail still wagging", "you're doing great!"],
    evening: ["dinner soon??", "cozy lamp hours", "stay on the couch", "head in your lap"],
    night: ["nighty night", "guarding the blanket", "little midnight check-in", "sweet dreams soon"]
  }
};

const SEASON_LINES: Record<GreeterAnimal, Record<Season, string[]>> = {
  cat: {
    winter: [
      "Ellor!",
      "cold.",
      "i'm not moving",
      "who's turned the heater off?",
      "your lap will do",
      "i was sitting there",
      "shut the window",
      "under the blanket please",
      "actually, stay"
    ],
    spring: [
      "Ellor!",
      "bird.",
      "ANOTHER BIRD",
      "open the window",
      "that was my moth",
      "something moved",
      "i can hear it",
      "where'd it go?",
      "interesting.",
      "nevermind"
    ],
    summer: [
      "Ellor!",
      "too hot",
      "don't touch me",
      "the tiles are nice",
      "move the fan a little",
      "a little more",
      "perfect.",
      "why is the sun still here?",
      "water?",
      "what"
    ],
    autumn: [
      "Ellor!",
      "crunchy",
      "is that your sweater?",
      "mine now",
      "it's raining again",
      "i like this weather",
      "come sit",
      "don't make it weird",
      "you're alright, i suppose"
    ]
  },
  duck: {
    winter: [
      "Ellor!",
      "quack quack",
      "my feet :(",
      "the water's hard",
      "is that allowed?",
      "where are the fish?",
      "i slipped",
      "Sorreh",
      "can i come inside?",
      "i forgorrr"
    ],
    spring: [
      "Ellor!",
      "quack quack",
      "PUDDLE",
      "i found a rock",
      "do you want it?",
      "there's another duck in the water",
      "he's copying me",
      "oh",
      "i like rain",
      "where does it all go?",
      "i forgorrr"
    ],
    summer: [
      "Ellor!",
      "quack quack",
      "wanna swim?",
      "do fish get thirsty?",
      "i swallowed a bug",
      "Sorreh",
      "nice cloud",
      "look, a frog!",
      "he doesn't talk much",
      "i've been floating for a while",
      "where was i going again?"
    ],
    autumn: [
      "Ellor!",
      "quack quack",
      "leaf",
      "another leaf",
      "that's a lot of leaves",
      "am i supposed to fly somewhere?",
      "i forgorrr",
      "i'll go tomorrow",
      "what's a pumpkin?",
      "Sorreh",
      "stay a little longer?"
    ]
  },
  dog: {
    winter: [
      "Ellor!",
      "SNOW",
      "OUTSIDE?",
      "please?",
      "please please please",
      "okay it's cold",
      "can we go back in?",
      "is that food?",
      "i'll sit here",
      "next to you"
    ],
    spring: [
      "Ellor!",
      "YOU'RE BACK",
      "look what i found!",
      "STICK",
      "can we keep it?",
      "wait",
      "WAIT",
      "SQUIRREL",
      "Sorreh",
      "i missed you",
      "where are we going?"
    ],
    summer: [
      "Ellor!",
      "HI",
      "walk?",
      "car ride?",
      "WINDOW DOWN PLEASE",
      "water water water",
      "i'm tired",
      "actually i'm not",
      "throw it again",
      "AGAIN",
      "you're my favourite"
    ],
    autumn: [
      "Ellor!",
      "CRUNCH",
      "did you hear that?",
      "look at this one!",
      "that's a good stick",
      "i found a better one",
      "can i come too?",
      "where are you going?",
      "oh",
      "i'll wait here",
      "knew you'd come back"
    ]
  }
};

const PETTED_LINES: Record<GreeterAnimal, string[]> = {
  cat: [
    "fine.",
    "a little to the left",
    "there",
    "don't stop",
    "burrito in a blanket vibes",
    "i suppose you're alright",
    "that stays between us"
  ],
  duck: ["hehehe", "quack quack", "ooooo", "i like that", "thank chuu", "feathers all fluffed", "♡"],
  dog: ["YES", "AGAIN", "DON'T STOP", "MORE", "best day ever", "i love you", "!!!"]
};

const RAPID_CLICK_LINES: Record<GreeterAnimal, string[]> = {
  cat: ["what", "what.", "WHAT", "enough", "i'm biting your cursor", "..."],
  duck: ["Elor!", "Ellor?", "quack?", "i'm dizzy", "i'm confused", "Sorreh"],
  dog: ["HI", "HI AGAIN", "HI AGAIN AGAIN", "THIS IS FUN", "KEEP GOING", "WOOF!!"]
};

const RETURN_LINES: Record<GreeterAnimal, string[]> = {
  cat: ["oh, it's you", "been a while", "where were you?", "didn't miss you (maybe a little)"],
  duck: ["Elor!", "i remember you!", "i think", "brought any crumbs?", "i forgorrr"],
  dog: ["YOU", "YOU CAME BACK", "I MISSED YOU", "SO MUCH", "NEVER LEAVE AGAIN"]
};

const EATING_LINES: Record<GreeterAnimal, string[]> = {
  cat: ["cronch cronch", "okay maybe i like you", "fish?? for me??", "*purrs loudly*", "more. now."],
  duck: ["nom nom nom", "BREAD!!", "best day ever!!", "*happy tail wiggle*", "thank u fren!!"],
  dog: ["CHOMP CHOMP!!", "IS THAT A TREAT?!", "BEST HUMAN EVER!!", "*tail wagging 100mph*", "one more?? pls??"]
};

const FULL_LINES: Record<GreeterAnimal, string[]> = {
  cat: ["i'm stuffed...", "food coma incoming", "okay that's enough (for 5 mins)"],
  duck: ["my little tummy is full", "too much bread... worth it", "happy round duck"],
  dog: ["SO FULL!! STILL HAPPY!!", "belly rubs next??", "best snacks ever"]
};

const SEARCH_DOG_LINES = [
  "sniffing around...",
  "looking for it!!",
  "on the trail!",
  "where'd it go..."
];

const RAIN_DOG_LINES = [
  "rainy day paws",
  "puddles outside!",
  "cozy inside though",
  "waiting for the sun"
];

const ANIMAL_ASSETS: Record<
  GreeterAnimal,
  {
    name: string;
    treat: string;
    awake: string;
    sleep: string;
    eating: string;
    alt: string;
    sleepAlt: string;
    eatingAlt: string;
  }
> = {
  cat: {
    name: "Ginger",
    treat: "feed",
    awake: "/assets/greeter-cat.gif",
    sleep: "/assets/greeter-cat-sleep.gif",
    eating: "/assets/greeter-cat-eating.gif",
    alt: "Ginger the pixel-art cat",
    sleepAlt: "Ginger sleeping",
    eatingAlt: "Ginger eating a snack"
  },
  duck: {
    name: "Duckie",
    treat: "feed",
    awake: "/assets/greeter-duck.gif",
    sleep: "/assets/greeter-duck-sleep.gif",
    eating: "/assets/greeter-duck-eating.gif",
    alt: "Duckie the pixel-art duck",
    sleepAlt: "Duckie sleeping",
    eatingAlt: "Duckie eating crumbs"
  },
  dog: {
    name: "Sunny",
    treat: "feed",
    awake: "/assets/greeter-dog.gif",
    sleep: "/assets/greeter-dog-sleep.gif",
    eating: "/assets/greeter-dog-eating.gif",
    alt: "Sunny the pixel-art dog",
    sleepAlt: "Sunny sleeping",
    eatingAlt: "Sunny eating a treat"
  }
};

type SpecialMode = "normal" | "petted" | "rapid" | "returning" | "woke" | "eating";

interface SectionGreeterProps {
  animal: GreeterAnimal;
  season?: Season;
  daylight?: DaylightPhase;
  isNight?: boolean;
  weather?: WeatherKind;
  isSearching?: boolean;
}

export function SectionGreeter({
  animal,
  season = "winter",
  daylight = "afternoon",
  isNight = false,
  weather = "clear",
  isSearching = false
}: SectionGreeterProps) {
  const [mode, setMode] = useState<SpecialMode>(() => {
    try {
      return localStorage.getItem(RETURN_STORAGE_KEY) ? "returning" : "normal";
    } catch {
      return "normal";
    }
  });
  const [lineIdx, setLineIdx] = useState(() => Math.floor(Math.random() * 4));
  const [isIdleSleep, setIsIdleSleep] = useState(false);
  const [wokenUp, setWokenUp] = useState(false);
  const [isEating, setIsEating] = useState(false);
  const [feedCount, setFeedCount] = useState(0);
  const [tossKey, setTossKey] = useState(0);

  const wakeTimerRef = useRef<number | null>(null);
  const eatTimerRef = useRef<number | null>(null);
  const eatDelayRef = useRef<number | null>(null);
  const modeResetTimerRef = useRef<number | null>(null);
  const lastClickTimeRef = useRef<number>(0);
  const rapidCountRef = useRef<number>(0);
  const petDistanceRef = useRef<number>(0);
  const lastPetPosRef = useRef<{ x: number; y: number } | null>(null);
  const petStepRef = useRef<number>(0);

  // Mark visitor as seen & detect returning when switching back to this tab
  useEffect(() => {
    try {
      localStorage.setItem(RETURN_STORAGE_KEY, "1");
    } catch {
      // ignore
    }

    let hiddenAt = 0;
    const onVisibility = () => {
      if (document.hidden) {
        hiddenAt = Date.now();
      } else if (hiddenAt > 0 && Date.now() - hiddenAt > 4000) {
        setMode("returning");
        setLineIdx(0);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  // Auto-sleep after 25s of idle
  useEffect(() => {
    let idleTimer = window.setTimeout(() => setIsIdleSleep(true), 25_000);
    const resetIdle = () => {
      setIsIdleSleep(false);
      window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => setIsIdleSleep(true), 25_000);
    };

    window.addEventListener("pointerdown", resetIdle, { passive: true });
    window.addEventListener("keydown", resetIdle, { passive: true });
    window.addEventListener("scroll", resetIdle, { passive: true });

    return () => {
      window.clearTimeout(idleTimer);
      window.removeEventListener("pointerdown", resetIdle);
      window.removeEventListener("keydown", resetIdle);
      window.removeEventListener("scroll", resetIdle);
    };
  }, []);

  useEffect(() => {
    setWokenUp(false);
  }, [isNight]);

  useEffect(() => {
    return () => {
      if (wakeTimerRef.current !== null) window.clearTimeout(wakeTimerRef.current);
      if (eatTimerRef.current !== null) window.clearTimeout(eatTimerRef.current);
      if (eatDelayRef.current !== null) window.clearTimeout(eatDelayRef.current);
      if (modeResetTimerRef.current !== null) window.clearTimeout(modeResetTimerRef.current);
    };
  }, []);

  const scheduleModeReset = (ms = 5000) => {
    if (modeResetTimerRef.current !== null) window.clearTimeout(modeResetTimerRef.current);
    modeResetTimerRef.current = window.setTimeout(() => {
      setMode("normal");
      setLineIdx(0);
      rapidCountRef.current = 0;
    }, ms);
  };

  const handleFeed = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    sound.playTabTick();
    setTossKey((k) => k + 1);

    const nextCount = feedCount + 1;
    setFeedCount(nextCount);
    setWokenUp(true);

    if (eatDelayRef.current !== null) window.clearTimeout(eatDelayRef.current);
    eatDelayRef.current = window.setTimeout(() => {
      sound.playCopyChime();
      setIsEating(true);
      setMode("eating");
      setLineIdx(
        nextCount >= 4
          ? (nextCount - 4) % FULL_LINES[animal].length
          : (nextCount - 1) % EATING_LINES[animal].length
      );
    }, 260);

    if (eatTimerRef.current !== null) window.clearTimeout(eatTimerRef.current);
    eatTimerRef.current = window.setTimeout(() => {
      setIsEating(false);
      setMode("normal");
      setLineIdx(0);
    }, 5000);

    if (wakeTimerRef.current !== null) window.clearTimeout(wakeTimerRef.current);
    wakeTimerRef.current = window.setTimeout(() => setWokenUp(false), 18_000);
  };

  const shouldSleep = (isNight || daylight === "night" || isIdleSleep) && !wokenUp && !isEating;
  const isDogSearching = animal === "dog" && isSearching && !isEating;
  const isDogRainy =
    animal === "dog" && (weather === "rain" || weather === "storm") && !shouldSleep && !isEating && !isDogSearching;
  const asset = ANIMAL_ASSETS[animal];

  const activeGifSrc = isEating
    ? asset.eating
    : isDogSearching
      ? "/assets/greeter-dog-search.gif"
      : shouldSleep
        ? asset.sleep
        : isDogRainy
          ? "/assets/greeter-dog-rain.gif"
          : asset.awake;

  const activeGifAlt = isEating
    ? asset.eatingAlt
    : isDogSearching
      ? "Sunny searching"
      : shouldSleep
        ? asset.sleepAlt
        : isDogRainy
          ? "Sunny on a rainy day"
          : asset.alt;

  // Blend seasonal lines with time-of-day lines so pets say different things at different points of the day
  const normalPool = (() => {
    const seasonal = SEASON_LINES[animal][season];
    const timed = DAYLIGHT_LINES[animal][isNight ? "night" : daylight];
    const merged: string[] = [];
    const maxLen = Math.max(seasonal.length, timed.length);
    for (let i = 0; i < maxLen; i++) {
      if (i < timed.length) merged.push(timed[i]);
      if (i < seasonal.length) merged.push(seasonal[i]);
    }
    return merged;
  })();

  const activeLines = isEating
    ? feedCount >= 4
      ? FULL_LINES[animal]
      : EATING_LINES[animal]
    : isDogSearching
      ? SEARCH_DOG_LINES
      : shouldSleep
        ? SLEEPY_LINES[animal]
        : isDogRainy && mode === "normal"
          ? RAIN_DOG_LINES
          : mode === "woke"
            ? WOKE_UP_LINES[animal]
            : mode === "petted"
              ? PETTED_LINES[animal]
              : mode === "rapid"
                ? RAPID_CLICK_LINES[animal]
                : mode === "returning"
                  ? RETURN_LINES[animal]
                  : normalPool;

  const currentLine = activeLines[lineIdx % activeLines.length];

  const handleClick = () => {
    sound.playTabTick();
    const now = Date.now();

    if (shouldSleep) {
      // Tap a sleeping pet: cycle sleepy line on first tap, or wake up with a cute reaction on second tap
      if (lineIdx < SLEEPY_LINES[animal].length - 1 && now - lastClickTimeRef.current > 900) {
        setLineIdx((i) => i + 1);
        lastClickTimeRef.current = now;
        return;
      }
      setWokenUp(true);
      setMode("woke");
      setLineIdx(Math.floor(Math.random() * WOKE_UP_LINES[animal].length));
      lastClickTimeRef.current = now;
      scheduleModeReset(3800);
      if (wakeTimerRef.current !== null) window.clearTimeout(wakeTimerRef.current);
      wakeTimerRef.current = window.setTimeout(() => setWokenUp(false), 18_000);
      return;
    }

    // Detect repeated rapid clicks (< 950ms apart)
    if (now - lastClickTimeRef.current < 950) {
      rapidCountRef.current += 1;
    } else {
      rapidCountRef.current = 1;
    }
    lastClickTimeRef.current = now;

    if (rapidCountRef.current >= 3) {
      const rapidIndex = Math.min(
        RAPID_CLICK_LINES[animal].length - 1,
        rapidCountRef.current - 3
      );
      setMode("rapid");
      setLineIdx(rapidIndex);
      scheduleModeReset(4200);
      return;
    }

    if (mode === "returning") {
      if (lineIdx + 1 < RETURN_LINES[animal].length) {
        setLineIdx((i) => i + 1);
      } else {
        setMode("normal");
        setLineIdx(0);
      }
      return;
    }

    if (mode !== "normal") {
      setMode("normal");
      setLineIdx(0);
      return;
    }

    setLineIdx((i) => (i + 1) % normalPool.length);
  };

  // Gentle petting detection: stroking cursor back and forth across the pet
  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (shouldSleep) return;
    const prev = lastPetPosRef.current;
    if (prev) {
      petDistanceRef.current += Math.hypot(e.clientX - prev.x, e.clientY - prev.y);
      if (petDistanceRef.current > 110) {
        petDistanceRef.current = 0;
        setMode("petted");
        setLineIdx(petStepRef.current % PETTED_LINES[animal].length);
        petStepRef.current += 1;
        scheduleModeReset(4500);
      }
    }
    lastPetPosRef.current = { x: e.clientX, y: e.clientY };
  };

  const handlePointerLeave = () => {
    lastPetPosRef.current = null;
    petDistanceRef.current = 0;
  };

  const bowlPalette =
    animal === "cat"
      ? { rim: "#e07a5f", body: "#c45a3e", dark: "#8c3723", food: "#7eb6d9" }
      : animal === "duck"
        ? { rim: "#f2c95c", body: "#d4a22a", dark: "#8c6514", food: "#f6df98" }
        : { rim: "#6fa8dc", body: "#457bb0", dark: "#274f78", food: "#e8cfa6" };

  return (
    <div className="section-greeter-wrap">
      <motion.button
        type="button"
        className={`greeter-bowl-btn ${isEating ? "is-eating" : ""}`}
        onClick={handleFeed}
        whileHover={{ y: -2, scale: 1.06 }}
        whileTap={{ scale: 0.9 }}
        aria-label={`Toss a snack to ${asset.name}`}
        title={`Toss a snack to ${asset.name}`}
      >
        {/* Flying 16-bit snack arcing from bowl into the pet */}
        <AnimatePresence>
          {tossKey > 0 && (
            <motion.svg
              key={tossKey}
              className="greeter-tossed-snack"
              width="14"
              height="14"
              viewBox="0 0 7 7"
              shapeRendering="crispEdges"
              aria-hidden="true"
              initial={{ x: 0, y: 0, scale: 0.85, rotate: 0, opacity: 1 }}
              animate={{
                x: [0, 16, 36],
                y: [0, -32, -12],
                scale: [0.9, 1.2, 0.55],
                rotate: [0, -20, 18],
                opacity: [1, 1, 0]
              }}
              transition={{ duration: 0.44, ease: [0.22, 1, 0.36, 1] }}
            >
              {animal === "cat" ? (
                <>
                  {/* Tiny pixel fish */}
                  <rect x="0" y="2" width="1" height="3" fill="#5e9ec7" />
                  <rect x="1" y="3" width="1" height="1" fill="#5e9ec7" />
                  <rect x="2" y="2" width="3" height="3" fill="#8bc7eb" />
                  <rect x="5" y="3" width="1" height="1" fill="#8bc7eb" />
                  <rect x="4" y="2" width="1" height="1" fill="#1a1c1e" />
                </>
              ) : animal === "duck" ? (
                <>
                  {/* Tiny golden bread piece */}
                  <rect x="1" y="1" width="5" height="1" fill="#c98520" />
                  <rect x="1" y="2" width="5" height="3" fill="#f7e3a8" />
                  <rect x="2" y="5" width="3" height="1" fill="#c98520" />
                </>
              ) : (
                <>
                  {/* Tiny pixel bone */}
                  <rect x="0" y="2" width="1" height="1" fill="#f5ead4" />
                  <rect x="0" y="4" width="1" height="1" fill="#f5ead4" />
                  <rect x="1" y="3" width="5" height="1" fill="#efe0c2" />
                  <rect x="6" y="2" width="1" height="1" fill="#f5ead4" />
                  <rect x="6" y="4" width="1" height="1" fill="#f5ead4" />
                </>
              )}
            </motion.svg>
          )}
        </AnimatePresence>

        {/* Crisp 16-bit Pixel Snack Bowl */}
        <svg
          className="greeter-bowl-svg"
          width="26"
          height="20"
          viewBox="0 0 13 10"
          shapeRendering="crispEdges"
          aria-hidden="true"
        >
          {/* Little snack mound peeking above the rim (empties while eating) */}
          {!isEating && (
            <>
              <rect x="4" y="1" width="5" height="1" fill={bowlPalette.food} />
              <rect x="3" y="2" width="7" height="1" fill={bowlPalette.food} />
            </>
          )}
          {/* Bowl rim */}
          <rect x="1" y="3" width="11" height="1" fill={bowlPalette.dark} />
          <rect x="2" y="4" width="9" height="1" fill={bowlPalette.rim} />
          {/* Bowl body */}
          <rect x="1" y="5" width="11" height="3" fill={bowlPalette.body} />
          <rect x="2" y="5" width="2" height="1" fill={bowlPalette.rim} />
          {/* Bowl base shadow */}
          <rect x="2" y="8" width="9" height="1" fill={bowlPalette.dark} />
        </svg>
      </motion.button>

      <motion.button
        type="button"
        className={`section-greeter ${shouldSleep ? "is-sleeping" : ""} ${isEating ? "is-eating" : ""}`}
        aria-label={shouldSleep ? `Wake up ${asset.name}` : `Say hi to ${asset.name}`}
        initial={{ opacity: 0, scale: 0.94 }}
        whileInView={{ opacity: 1, scale: 1 }}
        viewport={{ once: true, amount: 0.35 }}
        whileTap={{ scale: 0.95 }}
        transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
        onClick={handleClick}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
      >
        <span className="greeter-speech-anchor" aria-live="polite">
          <AnimatePresence mode="wait">
            <motion.span
              key={`${isEating ? "eat" : isDogSearching ? "search" : shouldSleep ? "sleep" : mode}-${season}-${lineIdx}`}
              className="greeter-speech"
              initial={{ opacity: 0, y: 6, scale: 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4, scale: 0.92 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            >
              {currentLine}
            </motion.span>
          </AnimatePresence>
        </span>

        <img
          src={activeGifSrc}
          alt={activeGifAlt}
          className="section-greeter-gif"
          width={84}
          height={84}
          loading="lazy"
        />
      </motion.button>
    </div>
  );
}
