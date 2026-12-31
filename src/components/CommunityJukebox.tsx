import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import "../styles/jukebox.css";
import { ArrowUpRightIcon } from "@animateicons/react/lucide/arrow-up-right-icon";
import { CheckIcon } from "@animateicons/react/lucide/check-icon";
import { Disc3Icon, type Disc3IconHandle } from "@animateicons/react/lucide/disc-3-icon";
import { PlayIcon } from "@animateicons/react/lucide/play-icon";
import { ShareIcon } from "@animateicons/react/lucide/share-icon";
import { DepixelHeading } from "./DepixelHeading";
import { ItalicGlide } from "./ItalicGlide";
import { checkNoteSafety } from "../utils/noteSafety";
import {
  AcousticMoodAnalyzer,
  pickBestMood,
  scoreSongTextAndGenre,
  type AcousticMood
} from "../utils/audioMood";
import { sound } from "../utils/sound";

export interface JukeboxTrack {
  id: string;
  provider: "spotify" | "youtube" | "itunes";
  trackId: string;
  url: string;
  title: string;
  artist: string;
  thumb: string;
  toName?: string;
  tag?: string;
  note: string;
  createdAt: number;
}

interface SearchResult {
  provider: "itunes";
  trackId: string;
  title: string;
  artist: string;
  thumb: string;
  previewUrl: string;
  url: string;
  genre?: string;
}

const DAILY_STORAGE_KEY = "salt-pixels-jukebox-day";
const FEATURE_SPOTIFY_EXPORT = false;

type DuckMoodKey =
  | "idle"
  | "happy"
  | "romantic"
  | "hype"
  | "mellow"
  | "dreamy"
  | "nostalgic"
  | "yearning"
  | "latenight"
  | "sad"
  | "rain"
  | "jam";

const EXACT_AI_MOODS = new Set<string>([
  "happy",
  "romantic",
  "hype",
  "mellow",
  "dreamy",
  "nostalgic",
  "yearning",
  "latenight",
  "sad",
  "rain"
]);

const DUCK_MOOD_DIALOGS: Record<DuckMoodKey, string[]> = {
  idle: [
    "Elor! tap a song",
    "ready when you are",
    "pick a tune, i'll vibe",
    "burrito in a blanket & a song?",
    "drop one for someone today",
    "headphones on standby",
    "what are we listening to?",
    "queue's looking good today",
    "give me a song to nod to",
    "sitting by the speakers",
    "one song before you go?",
    "still warming up my wings",
    "who's on aux today?",
    "tiny dj, big feelings"
  ],
  happy: [
    "ok wait this one's a bop",
    "bobbing my little head",
    "windows down energy",
    "quack quack!!",
    "certified sunny track",
    "dance break on the desk",
    "sunlight in song form",
    "waddling at 120 bpm",
    "oh yeah turn this up",
    "instant serotonin unlocked",
    "main character strutting music",
    "feet tapping under the desk",
    "golden retriever energy right here",
    "smile crept up on me",
    "this one feels like a friday",
    "feathers fully fluffed for this",
    "good mood restored immediately",
    "spin it back when it ends!",
    "sunroof open, no thoughts",
    "pure sunshine on speakers"
  ],
  romantic: [
    "oh this one's pure butterflies",
    "blushing a tiny bit over here",
    "softest love song on the shelf",
    "heart eyes activated",
    "someone's smiling at their screen",
    "sweetest dedication energy",
    "slow dancing in the kitchen",
    "warm cheeks, good song",
    "this one feels like holding hands",
    "little hearts floating off my beak",
    "certified crush soundtrack",
    "sweet enough to melt butter",
    "sending this straight to the heart",
    "tender, warm, and a little shy",
    "love song hours officially open"
  ],
  hype: [
    "OKAY TURN IT UP!!",
    "headbanging with zero chill",
    "bass shaking my little feathers",
    "main character boss walk",
    "instant energy boost",
    "volume dial just broke",
    "dj duckie going full send",
    "this beat goes ridiculously hard",
    "no sitting still during this one",
    "pure adrenaline on the speakers",
    "windows rattling a little bit",
    "certified banger alert",
    "hyped up on a random afternoon",
    "wings up for this drop!!"
  ],
  mellow: [
    "tea's warm, song's warmer",
    "floating a little bit",
    "burrito in a blanket mood",
    "soft and unhurried",
    "closing my eyes for this one",
    "cozy acoustic hours",
    "slow sunday afternoon vibe",
    "like warm toast and honey",
    "taking a deep breath to this",
    "gentle on the ears",
    "candle lit, shoulders dropped",
    "just swaying side to side",
    "feels like golden hour",
    "quiet coffee shop corner",
    "no rush at all right now",
    "softest track on the shelf",
    "wrapping myself in a cardigan",
    "peaceful little pocket of time",
    "warm static and soft strings",
    "this one slows the room down"
  ],
  dreamy: [
    "floating somewhere above the clouds",
    "head in the clouds, wings tucked",
    "stargazing through headphones",
    "soft pink sky kind of song",
    "drifting on a little cloud",
    "feels like a half-remembered dream",
    "weightless for the next three minutes",
    "shimmering guitars & quiet air",
    "daydreaming with my eyes open",
    "like sunlight through sheer curtains",
    "soft haze, good melody",
    "floating gently off the floor"
  ],
  nostalgic: [
    "feels like an old summer evening",
    "polaroid memories right here",
    "taking me way back",
    "warm sepia-toned feelings",
    "remember when life felt like this?",
    "dusty cassette tape magic",
    "golden afternoon throwback",
    "a whole chapter of life in one song",
    "sweet little time machine",
    "old road trip energy",
    "replaying good days in my head",
    "warm nostalgia hitting softly"
  ],
  yearning: [
    "thinking about someone, huh?",
    "main character window stare",
    "this one hits a little close",
    "2am indie feelings right here",
    "quietly yearning",
    "head against the train glass",
    "staring at the ceiling to this",
    "unsent draft energy",
    "quietly replaying this one",
    "miles away, still right here",
    "heart doing a little somersault",
    "late night bus ride soundtrack",
    "replaying old memories to this",
    "bittersweet in the best way",
    "wishing they could hear this too",
    "soft ache, good melody",
    "somebody's name just popped up",
    "moonlight through the blinds",
    "holding onto this chorus",
    "almost texted them, didn't"
  ],
  latenight: [
    "2am empty highway soundtrack",
    "neon streetlights & quiet thoughts",
    "after-hours headphone club",
    "city asleep, speakers awake",
    "midnight drive energy",
    "moonlight on the dashboard",
    "best listened to past midnight",
    "quiet room, glowing screen",
    "night owl hours officially started",
    "streetlamps blurring past the window",
    "late-night thoughts on repeat",
    "cool night air & soft bass"
  ],
  sad: [
    "handing you a tiny tissue",
    "it's okay to sit with this",
    "little raincloud above me",
    "sending a quiet duck hug",
    "heavy heart, soft song",
    "i'll sit right here with you",
    "yeah... this one stings a bit",
    "letting the song carry it",
    "no rushing past the sad ones",
    "tucking you in with a blanket",
    "big feelings for a small duck",
    "take all the time you need",
    "quiet company while this plays",
    "even sad songs feel less lonely shared",
    "gentle pat on the shoulder",
    "soft sigh and a warm mug",
    "this bridge gets me every time",
    "here if you just wanna listen",
    "tiny wing around your shoulder",
    "we'll get through this track together"
  ],
  rain: [
    "cozy rain on the window",
    "puddles & headphones",
    "best kind of rainy song",
    "stay inside with me",
    "little raincoat duck",
    "lo-fi clouds rolling in",
    "watching droplets race on glass",
    "petrichor & soft speakers",
    "overcast sky, warm room",
    "umbrella left by the door",
    "thunder far away, song close by",
    "grey afternoon perfection",
    "steaming mug by the sill",
    "rainy bus window soundtrack",
    "wet pavement and warm streetlights",
    "drizzle tapping on the roof",
    "best weather for this exact track",
    "foggy morning headphone walk",
    "cool air, cozy sweater",
    "clouds rolled in right on cue"
  ],
  jam: [
    "ooh good pick",
    "spinning this one",
    "quack along with me",
    "listening closely",
    "solid taste, honestly",
    "nodding along over here",
    "putting this on repeat in my head",
    "nice addition to the shelf",
    "vibe check passed",
    "playing this with full respect"
  ]
};

const DUCK_POKE_DIALOGS = [
  "quack!",
  "Elor!",
  "don't poke the dj",
  "burrito in a blanket later?",
  "nighty night... or one more song?",
  "hey! my headphones slipped!",
  "careful, i'm curating vibes",
  "yes yes i hear you",
  "request line is open",
  "ticklish feathers!"
];

function pickDuckMoodGif(
  track: JukeboxTrack | null,
  isPlaying: boolean
): { mood: DuckMoodKey; src: string; alt: string } {
  if (!track || !isPlaying) {
    return {
      mood: "idle",
      src: "/assets/duck-jukebox-idle.gif",
      alt: "Duckie sitting quietly by the jukebox"
    };
  }

  const tag = (track.tag || "").toLowerCase();
  if (tag === "rain" || tag === "rainy") {
    return { mood: "rain", src: "/assets/duck-jukebox-rain.gif", alt: "Duckie listening in the rain" };
  }
  if (tag === "latenight" || tag === "late night") {
    return { mood: "latenight", src: "/assets/duck-jukebox-latenight.gif", alt: "Duckie vibing late at night" };
  }
  if (tag === "happy" || tag === "upbeat" || tag === "drive") {
    return { mood: "happy", src: "/assets/duck-jukebox-happy.gif", alt: "Duckie happily jamming" };
  }
  if (tag === "hype") {
    return { mood: "hype", src: "/assets/duck-jukebox-hype.gif", alt: "Duckie hyped up to the beat" };
  }
  if (tag === "romantic") {
    return { mood: "romantic", src: "/assets/duck-jukebox-romantic.gif", alt: "Duckie swaying to a love song" };
  }
  if (tag === "dreamy") {
    return { mood: "dreamy", src: "/assets/duck-jukebox-dreamy.gif", alt: "Duckie floating dreamily" };
  }
  if (tag === "nostalgic") {
    return { mood: "nostalgic", src: "/assets/duck-jukebox-nostalgic.gif", alt: "Duckie feeling nostalgic" };
  }
  if (tag === "sad") {
    return { mood: "sad", src: "/assets/duck-jukebox-sad.gif", alt: "Duckie listening to a sad song" };
  }
  if (tag === "yearning") {
    return {
      mood: "yearning",
      src: "/assets/duck-jukebox-yearning.gif",
      alt: "Duckie yearning to the music"
    };
  }
  if (tag === "mellow" || tag === "soft") {
    return { mood: "mellow", src: "/assets/duck-jukebox-mellow.gif", alt: "Duckie swaying softly" };
  }

  // Fallback inference when no tag is present
  const hay = `${track.title} ${track.note}`.toLowerCase();
  if (/\b(rain|rainy|storm|drizzle|umbrella|puddle|thunder|monsoon|october|autumn)\b/.test(hay)) {
    return { mood: "rain", src: "/assets/duck-jukebox-rain.gif", alt: "Duckie listening in the rain" };
  }
  if (/\b(miss|about you|wish|wait|longing|remember|love|heart|still)\b/.test(hay)) {
    return {
      mood: "yearning",
      src: "/assets/duck-jukebox-yearning.gif",
      alt: "Duckie yearning to the music"
    };
  }
  if (/\b(sad|cry|tears|alone|broken|hurt|goodbye|sorry|blue)\b/.test(hay)) {
    return { mood: "sad", src: "/assets/duck-jukebox-sad.gif", alt: "Duckie listening to a sad song" };
  }
  if (/\b(happy|sun|dance|party|summer|good|joy|smile|friday|shine)\b/.test(hay)) {
    return { mood: "happy", src: "/assets/duck-jukebox-happy.gif", alt: "Duckie happily jamming" };
  }
  if (/\b(mellow|soft|chill|quiet|coffee|evening|golden|slow|warm|calm)\b/.test(hay)) {
    return { mood: "mellow", src: "/assets/duck-jukebox-mellow.gif", alt: "Duckie swaying softly" };
  }

  return { mood: "jam", src: "/assets/duck-jukebox.gif", alt: "Duckie jamming to music" };
}

function isLocalhost(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1" ||
    window.location.hostname.startsWith("192.168.")
  );
}

function localDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function hasCmsSession(): boolean {
  try {
    return Boolean(sessionStorage.getItem("salt-pixels-desk-session"));
  } catch {
    return false;
  }
}

function readAddedTodayLocal(): boolean {
  if (isLocalhost() || hasCmsSession()) return false;
  try {
    return localStorage.getItem(DAILY_STORAGE_KEY) === localDayKey(new Date());
  } catch {
    return false;
  }
}

function isPreviewUrlExpired(url: string): boolean {
  if (!url) return true;
  const m = url.match(/exp=(\d{9,12})/);
  if (!m) return false;
  const expSec = Number(m[1]);
  if (!Number.isFinite(expSec)) return false;
  return expSec <= Math.floor(Date.now() / 1000) + 30;
}

function extractDeezerId(viewUrl: string, trackId: string): string {
  const m = viewUrl.match(/deezer\.com\/track\/(\d+)/i);
  if (m?.[1]) return m[1];
  const m2 = trackId.match(/^deezer-(\d+)$/i);
  if (m2?.[1]) return m2[1];
  return "";
}

function parseTrackUrls(stored: string): { previewUrl: string; viewUrl: string } {
  const parts = stored.split("|");
  if (parts.length === 2) {
    return { previewUrl: parts[0], viewUrl: parts[1] };
  }
  return { previewUrl: "", viewUrl: stored };
}

function formatSec(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function formatTrackTimestamp(ts: number): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const todayKey = localDayKey(now);
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  const yestKey = localDayKey(yest);
  const key = localDayKey(d);
  const timeStr = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

  if (key === todayKey) return `Today · ${timeStr}`;
  if (key === yestKey) return `Yesterday · ${timeStr}`;
  const dateStr = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return `${dateStr} · ${timeStr}`;
}

export function CommunityJukebox() {
  const todayStr = useMemo(() => localDayKey(new Date()), []);

  const [tracks, setTracks] = useState<JukeboxTrack[]>([]);
  const [loading, setLoading] = useState(true);
  const [addedToday, setAddedToday] = useState<boolean>(readAddedTodayLocal);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [queryInput, setQueryInput] = useState("");
  const [selectedSong, setSelectedSong] = useState<SearchResult | null>(null);
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [toInput, setToInput] = useState("");
  const [noteInput, setNoteInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [playingId, setPlayingId] = useState<string | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [audioTime, setAudioTime] = useState(0);
  const [audioDur, setAudioDur] = useState(30);
  const freshPreviewsRef = useRef<Record<string, string>>({});
  const refreshedOnceRef = useRef<Set<string>>(new Set());
  const [sharedId, setSharedId] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [duckLineIdx, setDuckLineIdx] = useState(0);
  const [duckFlash, setDuckFlash] = useState<string | null>(null);
  const [detectedMoods, setDetectedMoods] = useState<Record<string, AcousticMood>>({});

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const progressBarRef = useRef<HTMLSpanElement | null>(null);
  const activeCardRef = useRef<HTMLElement | null>(null);
  const eqBarRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const eqBandsRef = useRef<Float32Array>(new Float32Array(7));
  const eqScratchRef = useRef<Uint8Array<ArrayBuffer>>(new Uint8Array(512));
  const duckFlashTimerRef = useRef<number | null>(null);
  const emptyDiscRef = useRef<Disc3IconHandle>(null);
  const analyzerRef = useRef<AcousticMoodAnalyzer | null>(null);

  useEffect(() => {
    if (tracks.length > 0) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      emptyDiscRef.current?.stopAnimation();
      window.setTimeout(() => emptyDiscRef.current?.startAnimation(), 60);
    }, 3400);
    return () => window.clearInterval(id);
  }, [tracks.length]);

  const flashDuckDialog = (line: string, ms = 3200) => {
    setDuckFlash(line);
    if (duckFlashTimerRef.current !== null) window.clearTimeout(duckFlashTimerRef.current);
    duckFlashTimerRef.current = window.setTimeout(() => setDuckFlash(null), ms);
  };

  useEffect(() => {
    return () => {
      if (duckFlashTimerRef.current !== null) window.clearTimeout(duckFlashTimerRef.current);
      analyzerRef.current?.stop();
    };
  }, []);

  useEffect(() => {
    fetch("/api/jukebox", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { tracks?: JukeboxTrack[]; addedToday?: boolean } | null) => {
        if (Array.isArray(data?.tracks)) setTracks(data.tracks);
        if (data?.addedToday && !isLocalhost() && !hasCmsSession()) setAddedToday(true);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const isUrlMode = /^https?:\/\//i.test(queryInput.trim());

  useEffect(() => {
    const q = queryInput.trim();
    if (selectedSong || isUrlMode || q.length < 2) {
      setSearchResults([]);
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        let mapped: SearchResult[] = [];

        // 1. Primary: direct Apple iTunes Search API (permanent non-expiring audio-ssl.itunes.apple.com previews,
        // CORS-enabled, and never rate-limited by Cloudflare datacenter IP pools).
        try {
          const directRes = await fetch(
            `https://itunes.apple.com/search?media=music&entity=song&limit=6&term=${encodeURIComponent(q)}`
          );
          if (directRes.ok) {
            const data = (await directRes.json()) as {
              results?: Array<{
                trackId?: number;
                trackName?: string;
                artistName?: string;
                primaryGenreName?: string;
                artworkUrl100?: string;
                previewUrl?: string;
                trackViewUrl?: string;
              }>;
            };
            mapped = (data.results || [])
              .filter((r) => r.trackId && r.trackName && r.artistName && r.previewUrl)
              .map((r) => ({
                provider: "itunes" as const,
                trackId: String(r.trackId),
                title: String(r.trackName).slice(0, 120),
                artist: String(r.artistName).slice(0, 80),
                thumb: String(r.artworkUrl100 || "").replace("100x100bb", "200x200bb"),
                previewUrl: String(r.previewUrl || ""),
                url: String(r.trackViewUrl || "https://music.apple.com/"),
                genre: String(r.primaryGenreName || "").slice(0, 32)
              }));
          }
        } catch {
          // fall through to Worker search
        }

        // 2. Fallback: same-origin Worker search (Deezer + iTunes)
        if (mapped.length === 0) {
          try {
            const workerRes = await fetch(
              `/api/jukebox/search?q=${encodeURIComponent(q)}`,
              { cache: "no-store" }
            );
            if (workerRes.ok) {
              const wData = (await workerRes.json()) as { results?: SearchResult[] };
              if (Array.isArray(wData.results)) {
                mapped = wData.results;
              }
            }
          } catch {
            // ignore
          }
        }

        if (!cancelled) setSearchResults(mapped);
      } catch {
        if (!cancelled) setSearchResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 280);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [queryInput, selectedSong, isUrlMode]);

  const formSafety = useMemo(() => {
    const cleanTo = toInput.trim().replace(/^to\s+/i, "");
    if (cleanTo) {
      const tCheck = checkNoteSafety("", cleanTo);
      if (!tCheck.ok) return { ...tCheck, which: "to" as const };
    }
    if (noteInput.trim()) {
      const nCheck = checkNoteSafety(noteInput, "");
      if (!nCheck.ok) return { ...nCheck, which: "note" as const };
    }
    return { ok: true as const, which: null };
  }, [toInput, noteInput]);

  const playingTrack = useMemo(
    () => tracks.find((t) => t.id === playingId) ?? null,
    [tracks, playingId]
  );

  const saveFreshPreview = (trackId: string, url: string) => {
    freshPreviewsRef.current[trackId] = url;
  };

  const requestFreshPreview = async (track: JukeboxTrack): Promise<string> => {
    // 1. Primary: direct browser iTunes Search (permanent non-expiring Apple Music 30s preview, never Worker-IP blocked)
    const cleanTitle = track.title.replace(/\s*\([^)]*\)\s*/g, " ").replace(/\s+/g, " ").trim();
    const queries = Array.from(
      new Set([`${cleanTitle} ${track.artist}`.trim(), `${track.title} ${track.artist}`.trim()])
    ).filter((q) => q.length >= 2);

    for (const q of queries) {
      try {
        const res = await fetch(
          `https://itunes.apple.com/search?media=music&entity=song&limit=5&term=${encodeURIComponent(q)}`
        );
        if (res.ok) {
          const data = (await res.json()) as {
            results?: Array<{ previewUrl?: string; artistName?: string; trackName?: string }>;
          };
          const artistLower = track.artist.toLowerCase();
          const hits = (data.results || []).filter(
            (r) => typeof r.previewUrl === "string" && r.previewUrl.startsWith("https://")
          );
          const best =
            hits.find((r) => (r.artistName || "").toLowerCase().includes(artistLower)) || hits[0];
          if (best?.previewUrl) {
            saveFreshPreview(track.id, best.previewUrl);
            return best.previewUrl;
          }
        }
      } catch {
        // try next query or fall back to Worker
      }
    }

    // 2. Fallback: Worker preview endpoint (Deezer + iTunes)
    const { viewUrl } = parseTrackUrls(track.url);
    const deezerId = extractDeezerId(viewUrl, track.trackId);
    const params = new URLSearchParams();
    if (deezerId) params.set("deezerId", deezerId);
    if (track.title) params.set("title", track.title);
    if (track.artist) params.set("artist", track.artist);
    try {
      const res = await fetch(`/api/jukebox/preview?${params.toString()}`, { cache: "no-store" });
      if (!res.ok) return "";
      const data = (await res.json()) as { previewUrl?: string };
      if (data.previewUrl && data.previewUrl.startsWith("https://")) {
        saveFreshPreview(track.id, data.previewUrl);
        return data.previewUrl;
      }
    } catch {
      // ignore
    }
    return "";
  };

  // Quietly pre-heal any expired Deezer preview URLs right after tracks load so tapping Play works instantaneously
  useEffect(() => {
    if (tracks.length === 0) return;
    let cancelled = false;
    const stale = tracks.filter((t) => {
      if (freshPreviewsRef.current[t.id] || refreshedOnceRef.current.has(t.id)) return false;
      const { previewUrl } = parseTrackUrls(t.url);
      return isPreviewUrlExpired(previewUrl);
    });
    if (stale.length === 0) return;

    (async () => {
      for (const track of stale) {
        if (cancelled) return;
        refreshedOnceRef.current.add(track.id);
        await requestFreshPreview(track);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tracks]);

  // Play immediately on click (auto-refreshing expired Deezer signed preview URLs without race-cancelling)
  useEffect(() => {
    let alive = true;
    const audio = audioRef.current;
    setAudioTime(0);
    setAudioDur(30);
    if (progressBarRef.current) {
      progressBarRef.current.style.transform = "scaleX(0)";
    }
    if (!playingTrack) {
      audio?.pause();
      analyzerRef.current?.stop();
      setIsPaused(false);
      return;
    }

    const startPlayback = async () => {
      if (!audio) return;
      let targetUrl =
        freshPreviewsRef.current[playingTrack.id] || parseTrackUrls(playingTrack.url).previewUrl;

      // Refresh expired preview URL if background pre-heal hasn't finished yet
      if (isPreviewUrlExpired(targetUrl)) {
        const refreshed = await requestFreshPreview(playingTrack);
        if (!alive) return;
        if (refreshed) targetUrl = refreshed;
      }
      if (!targetUrl) return;

      if (!analyzerRef.current) analyzerRef.current = new AcousticMoodAnalyzer();
      const attached = analyzerRef.current.attach(audio);
      const hasAiMood = EXACT_AI_MOODS.has((playingTrack.tag || "").toLowerCase());
      let hash = 0;
      for (let i = 0; i < playingTrack.id.length; i++) {
        hash = (hash * 31 + playingTrack.id.charCodeAt(i)) | 0;
      }
      setDuckLineIdx(Math.abs(hash));
      audio.src = targetUrl;
      audio.currentTime = 0;
      try {
        await audio.play();
        if (!alive) return;
        setIsPaused(false);
        if (attached && !hasAiMood) {
          analyzerRef.current?.analyzeTrack(
            playingTrack.id,
            {
              title: playingTrack.title,
              artist: playingTrack.artist,
              note: playingTrack.note,
              toName: playingTrack.toName,
              genreHint: playingTrack.tag || ""
            },
            (mood) => {
              setDetectedMoods((prev) =>
                prev[playingTrack.id] === mood ? prev : { ...prev, [playingTrack.id]: mood }
              );
            }
          );
        }
      } catch {
        if (!alive) return;
        const refreshed = await requestFreshPreview(playingTrack);
        if (!alive) return;
        if (refreshed && refreshed !== targetUrl) {
          audio.src = refreshed;
          audio.currentTime = 0;
          audio
            .play()
            .then(() => {
              if (alive) setIsPaused(false);
            })
            .catch(() => {
              if (alive) setIsPaused(true);
            });
          return;
        }
        setIsPaused(true);
      }
    };

    startPlayback();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playingTrack?.id]);

  // 60fps silky GPU scaleX progress bar + live 4-bar equalizer inside the album art
  useEffect(() => {
    if (!playingTrack || isPaused) {
      eqBarRefs.current.forEach((el) => {
        if (el) el.style.transform = "scaleY(0.22)";
      });
      return;
    }
    let rafId = 0;

    const tick = () => {
      const audio = audioRef.current;
      const bar = progressBarRef.current;
      if (audio && bar && audio.duration > 0) {
        const ratio = Math.min(1, Math.max(0, audio.currentTime / audio.duration));
        bar.style.transform = `scaleX(${ratio})`;
      }
      if (analyzerRef.current?.readWaveEnvelope(eqBandsRef.current, eqScratchRef.current)) {
        const b = eqBandsRef.current;
        const vals = [b[0], b[2] * 1.05, b[4] * 1.15, b[6] * 1.25];
        for (let i = 0; i < 4; i++) {
          const el = eqBarRefs.current[i];
          if (el) {
            const h = Math.max(0.22, Math.min(1, 0.2 + vals[i] * 1.15));
            el.style.transform = `scaleY(${h.toFixed(3)})`;
          }
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playingTrack, isPaused]);

  const handleCardPlay = (track: JukeboxTrack) => {
    sound.playTabTick();
    const { previewUrl, viewUrl } = parseTrackUrls(track.url);

    if (!previewUrl) {
      window.open(viewUrl, "_blank", "noopener,noreferrer");
      return;
    }

    if (playingId === track.id) {
      const audio = audioRef.current;
      if (!audio) return;
      if (isPaused) {
        audio.play().catch(() => {});
        setIsPaused(false);
      } else {
        audio.pause();
        setIsPaused(true);
        flashDuckDialog("paused. i'll wait right here", 2400);
      }
      return;
    }

    setPlayingId(track.id);
    setIsPaused(false);
    setDuckLineIdx((i) => i + 1);
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const audio = audioRef.current;
    if (!audio || !audioDur) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const nextTime = ratio * audioDur;
    audio.currentTime = nextTime;
    setAudioTime(nextTime);
    if (progressBarRef.current) {
      progressBarRef.current.style.transform = `scaleX(${ratio})`;
    }
  };

  const handleShareSong = async (e: React.MouseEvent, track: JukeboxTrack) => {
    e.stopPropagation();
    sound.playCopyChime();
    const { viewUrl } = parseTrackUrls(track.url);
    const ded = track.toName ? ` (to ${track.toName})` : "";
    const shareText = `${track.title} — ${track.artist}${ded}\n${viewUrl}`;

    if (navigator.share) {
      try {
        await navigator.share({
          title: `${track.title} — ${track.artist}`,
          text: shareText,
          url: `${window.location.origin}/#jukebox`
        });
        return;
      } catch {
        // fallback to clipboard
      }
    }

    navigator.clipboard?.writeText(shareText).catch(() => {});
    setSharedId(track.id);
    flashDuckDialog("copied! send it to them", 2400);
    window.setTimeout(() => setSharedId((cur) => (cur === track.id ? null : cur)), 1800);
  };

  const handleExportForSpotify = () => {
    if (tracks.length === 0) return;
    sound.playCopyChime();

    // Clean Spotify-importer-ready format (works with SpotListr, TuneMyMusic, Soundiiz)
    const lines = tracks.map((t) =>
      t.provider === "spotify"
        ? `https://open.spotify.com/track/${t.trackId}`
        : `${t.title} - ${t.artist}`
    );
    const textPayload = lines.join("\n");
    navigator.clipboard?.writeText(textPayload).catch(() => {});

    // Also download a tidy .txt file
    const blob = new Blob([textPayload + "\n"], { type: "text/plain;charset=utf-8" });
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = blobUrl;
    a.download = `salt-and-pixels-playlist-spotify.txt`;
    a.click();
    URL.revokeObjectURL(blobUrl);

    setExportNotice("Copied for Spotify");
    flashDuckDialog("packed for your spotify!", 2800);
    window.setTimeout(() => setExportNotice(null), 2600);
  };

  const canSubmit =
    !submitting && !addedToday && formSafety.ok && (Boolean(selectedSong) || isUrlMode);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    setSubmitting(true);
    setError(null);

    try {
      const cleanTo = toInput.trim().replace(/^to\s+/i, "");
      const payload = selectedSong
        ? {
            itunesTrackId: selectedSong.trackId,
            title: selectedSong.title,
            artist: selectedSong.artist,
            thumb: selectedSong.thumb,
            previewUrl: selectedSong.previewUrl,
            viewUrl: selectedSong.url,
            genre: selectedSong.genre || "",
            toName: cleanTo,
            note: noteInput.trim()
          }
        : {
            url: queryInput.trim(),
            toName: cleanTo,
            note: noteInput.trim()
          };

      const headers: Record<string, string> = { "Content-Type": "application/json" };
      let hasCmsToken = false;
      try {
        const cmsToken = sessionStorage.getItem("salt-pixels-desk-session") || "";
        if (cmsToken) {
          headers["Authorization"] = `Bearer ${cmsToken}`;
          hasCmsToken = true;
        }
      } catch {
        // ignore
      }

      const res = await fetch("/api/jukebox", {
        method: "POST",
        headers,
        body: JSON.stringify(payload)
      });
      const data = (await res.json().catch(() => ({}))) as {
        track?: JukeboxTrack;
        addedToday?: boolean;
        error?: string;
      };

      if (!res.ok || !data.track) {
        setError(data.error || "Couldn't add that song right now.");
        if (res.status === 429 && !isLocalhost()) setAddedToday(true);
        setSubmitting(false);
        return;
      }

      sound.playCopyChime();
      setTracks((prev) => [data.track!, ...prev]);
      setPlayingId(data.track.id);
      flashDuckDialog(
        data.track.toName ? `for ${data.track.toName}... that's sweet` : "ooh, added to the stack!",
        3600
      );
      setQueryInput("");
      setSelectedSong(null);
      setSearchResults([]);
      setToInput("");
      setNoteInput("");
      setDrawerOpen(false);
      if (!isLocalhost() && !hasCmsToken) {
        setAddedToday(true);
        try {
          localStorage.setItem(DAILY_STORAGE_KEY, todayStr);
        } catch {
          // ignore
        }
      }
    } catch {
      setError("Couldn't reach the playlist right now.");
    } finally {
      setSubmitting(false);
    }
  };

  const isMusicPlaying = Boolean(playingTrack) && !isPaused;
  const effectivePlayingTrack = useMemo(() => {
    if (!playingTrack) return null;
    const storedTag = (playingTrack.tag || "").toLowerCase();
    // Trust Workers AI mood stored at submit time; fall back to acoustic/heuristic only for older tracks
    if (EXACT_AI_MOODS.has(storedTag)) {
      return { ...playingTrack, tag: storedTag };
    }
    const acoustic = detectedMoods[playingTrack.id];
    if (acoustic) return { ...playingTrack, tag: acoustic };
    const instantMood = pickBestMood(
      scoreSongTextAndGenre({
        title: playingTrack.title,
        artist: playingTrack.artist,
        note: playingTrack.note,
        toName: playingTrack.toName,
        genreHint: playingTrack.tag || ""
      })
    );
    return { ...playingTrack, tag: instantMood };
  }, [playingTrack, detectedMoods]);
  const duckMood = pickDuckMoodGif(effectivePlayingTrack, isMusicPlaying);

  const duckDialogText = useMemo(() => {
    if (duckFlash) return duckFlash;
    if (isMusicPlaying && playingTrack) {
      const pool = [...DUCK_MOOD_DIALOGS[duckMood.mood]];
      if (playingTrack.toName) {
        pool.unshift(`for ${playingTrack.toName}... that's sweet`);
      }
      return pool[duckLineIdx % pool.length];
    }
    if (!loading && tracks.length === 0) {
      const emptyLines = ["quiet playlist so far...", "drop the first song?", "just me and the crickets"];
      return emptyLines[duckLineIdx % emptyLines.length];
    }
    const hour = new Date().getHours();
    const idlePool =
      hour >= 22 || hour < 5
        ? ["nighty night... or one more?", "late night listening hours", ...DUCK_MOOD_DIALOGS.idle]
        : DUCK_MOOD_DIALOGS.idle;
    return idlePool[duckLineIdx % idlePool.length];
  }, [duckFlash, isMusicPlaying, playingTrack, duckMood.mood, duckLineIdx, loading, tracks.length]);

  const handleDuckPoke = () => {
    sound.playTabTick();
    if (isMusicPlaying) {
      setDuckLineIdx((i) => i + 1);
    } else {
      const nextPoke = DUCK_POKE_DIALOGS[duckLineIdx % DUCK_POKE_DIALOGS.length];
      setDuckLineIdx((i) => i + 1);
      flashDuckDialog(nextPoke, 2600);
    }
  };

  return (
    <section className="section section-jukebox" id="jukebox">
      <audio
        ref={audioRef}
        crossOrigin="anonymous"
        preload="none"
        onTimeUpdate={(e) => setAudioTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setAudioDur(e.currentTarget.duration || 30)}
        onEnded={() => {
          setIsPaused(true);
          if (progressBarRef.current) progressBarRef.current.style.transform = "scaleX(0)";
        }}
      />

      <div className="container">
        <div className="playlist-spread reveal-fade">
          {/* Header + Idle / Playing Duckie GIF */}
          <div className="playlist-head">
            <div className="playlist-head-left">
              <p className="kicker">
                <span>04</span>
                <span className="desk-status">
                  · {tracks.length} {tracks.length === 1 ? "song" : "songs"}
                </span>
              </p>
              <DepixelHeading as="h2" text="Leave a song for someone" className="display-heading" />
              <p className="stationery-sub">
                Drop a song you've been replaying lately.
              </p>
            </div>

            <div className="playlist-head-right">
              <motion.button
                type="button"
                className={`jukebox-duck-mascot jukebox-duck-btn ${isMusicPlaying ? "is-jamming" : ""}`}
                onClick={handleDuckPoke}
                whileTap={{ scale: 0.96 }}
                aria-label="Talk to Duckie"
              >
                <span className="greeter-speech-anchor" aria-live="polite">
                  <AnimatePresence mode="wait">
                    <motion.span
                      key={duckDialogText}
                      className="greeter-speech jukebox-duck-speech"
                      initial={{ opacity: 0, y: 5, scale: 0.92 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -4, scale: 0.92 }}
                      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                    >
                      {duckDialogText}
                    </motion.span>
                  </AnimatePresence>
                </span>
                {isMusicPlaying && (
                  <span className="jukebox-music-notes" aria-hidden="true">
                    <span className="jukebox-note-float n1">♪</span>
                    <span className="jukebox-note-float n2">♫</span>
                  </span>
                )}
                <img
                  src={duckMood.src}
                  alt={duckMood.alt}
                  className="jukebox-duck-gif"
                  width={84}
                  height={84}
                  loading="lazy"
                  decoding="async"
                />
              </motion.button>
            </div>
          </div>

          {/* Clean Action Bar directly above the song cards */}
          {!addedToday && (
            <div className="playlist-action-bar">
              <motion.button
                type="button"
                className={`juke-drop-toggle ${drawerOpen ? "is-open" : ""}`}
                onClick={() => {
                  sound.playTabTick();
                  setDrawerOpen((v) => !v);
                }}
                whileTap={{ scale: 0.96 }}
              >
                {drawerOpen ? "Close" : "+ Add a song"}
              </motion.button>
            </div>
          )}

          {/* Collapsible Minimal & Warm Add-a-Song Form */}
          <AnimatePresence>
            {drawerOpen && !addedToday && (
              <motion.div
                className="playlist-add-panel"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              >
                <form className="jukebox-form" onSubmit={handleAdd}>
                  {selectedSong ? (
                    <div className="jukebox-picked-chip">
                      {selectedSong.thumb && (
                        <img
                          src={selectedSong.thumb}
                          alt=""
                          className="jukebox-thumb"
                          width={38}
                          height={38}
                        />
                      )}
                      <div className="jukebox-info">
                        <strong className="jukebox-title">{selectedSong.title}</strong>
                        <span className="jukebox-meta">{selectedSong.artist}</span>
                      </div>
                      <button
                        type="button"
                        className="jukebox-clear-btn"
                        onClick={() => {
                          sound.playTabTick();
                          setSelectedSong(null);
                          setQueryInput("");
                        }}
                      >
                        Change ×
                      </button>
                    </div>
                  ) : (
                    <div className="jukebox-search-wrap">
                      <input
                        type="text"
                        className="jukebox-url-input"
                        placeholder="Search a song or paste a link..."
                        aria-label="Search a song or paste a link"
                        value={queryInput}
                        onChange={(e) => {
                          setQueryInput(e.target.value);
                          if (error) setError(null);
                        }}
                        disabled={submitting}
                        autoFocus
                      />

                      <AnimatePresence>
                        {(searching || searchResults.length > 0) && (
                          <motion.div
                            className="jukebox-search-dropdown"
                            initial={{ opacity: 0, y: -6 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -4 }}
                            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                          >
                            {searching && searchResults.length === 0 ? (
                              <div className="px-skel-search-list" role="status" aria-label="Finding songs">
                                {[0, 1, 2].map((i) => (
                                  <div key={i} className="jukebox-search-item px-skel-search-row" aria-hidden="true">
                                    <span className="px-skel" style={{ width: 40, height: 40, borderRadius: 6 }} />
                                    <div className="px-skel-col">
                                      <span className="px-skel" style={{ width: i === 1 ? "58%" : "72%", height: 14 }} />
                                      <span className="px-skel" style={{ width: "42%", height: 11 }} />
                                    </div>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              searchResults.map((item, idx) => (
                                <motion.button
                                  key={item.trackId}
                                  type="button"
                                  className="jukebox-search-item"
                                  initial={{ opacity: 0, y: 5 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  transition={{
                                    duration: 0.28,
                                    delay: idx * 0.03,
                                    ease: [0.22, 1, 0.36, 1]
                                  }}
                                  onClick={() => {
                                    sound.playTabTick();
                                    setSelectedSong(item);
                                    setSearchResults([]);
                                    setQueryInput("");
                                    setError(null);
                                  }}
                                >
                                  {item.thumb ? (
                                    <img
                                      src={item.thumb}
                                      alt=""
                                      className="jukebox-search-thumb"
                                      width={40}
                                      height={40}
                                      loading="lazy"
                                    />
                                  ) : (
                                    <span className="jukebox-thumb-fallback">♪</span>
                                  )}
                                  <div className="jukebox-info">
                                    <strong className="jukebox-search-title">{item.title}</strong>
                                    <span className="jukebox-meta">{item.artist}</span>
                                  </div>
                                  <span className="jukebox-pick-arrow" aria-hidden="true">
                                    →
                                  </span>
                                </motion.button>
                              ))
                            )}
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  )}

                  {/* Dedicated To (optional, strictly filtered) */}
                  <div className="playlist-to-row">
                    <span className="playlist-to-prefix" aria-hidden="true">
                      to
                    </span>
                    <input
                      type="text"
                      className={`jukebox-note-input ${
                        !formSafety.ok && formSafety.which === "to" ? "has-warning" : ""
                      }`}
                      placeholder="someone (optional)"
                      aria-label="Dedicated to (optional)"
                      maxLength={32}
                      value={toInput}
                      onChange={(e) => {
                        setToInput(e.target.value);
                        if (error) setError(null);
                      }}
                      disabled={submitting}
                    />
                  </div>

                  {/* Optional Message + Add */}
                  <div className="jukebox-inputs">
                    <input
                      type="text"
                      className={`jukebox-note-input ${
                        !formSafety.ok && formSafety.which === "note" ? "has-warning" : ""
                      }`}
                      placeholder="Little note (optional)"
                      aria-label="Little note (optional)"
                      maxLength={80}
                      value={noteInput}
                      onChange={(e) => {
                        setNoteInput(e.target.value);
                        if (error) setError(null);
                      }}
                      disabled={submitting}
                    />
                    <motion.button
                      type="submit"
                      className="letterbox-send-btn"
                      disabled={!canSubmit}
                      whileHover={canSubmit ? { y: -1 } : undefined}
                      whileTap={canSubmit ? { scale: 0.96 } : undefined}
                    >
                      {submitting ? "Adding..." : "Add"}
                    </motion.button>
                  </div>

                  {!formSafety.ok && formSafety.message && (
                    <p className="letterbox-live-note">{formSafety.message}</p>
                  )}
                  {error && <p className="letterbox-live-note">{error}</p>}
                </form>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Clean 2-Column Editorial Song Grid (matches Recent Writing & Latest) */}
          {loading ? (
            <div className="playlist-scroll-box" role="status" aria-label="Loading jukebox songs">
              <div className="playlist-scroll-items">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="flat-song-card px-skel-song-card" aria-hidden="true">
                    <div className="inline-song-row">
                      <span className="px-skel" style={{ width: 44, height: 44, borderRadius: 8, flexShrink: 0 }} />
                      <div className="px-skel-col" style={{ flex: 1 }}>
                        <span className="px-skel" style={{ width: i === 1 ? "54%" : "68%", height: 15 }} />
                        <span className="px-skel" style={{ width: "38%", height: 11 }} />
                      </div>
                      <span className="px-skel" style={{ width: 42, height: 14, borderRadius: 999 }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : tracks.length === 0 ? (
            <div className="cal-empty-day">
              <div
                className="cal-empty-icon"
                onMouseEnter={() => emptyDiscRef.current?.startAnimation()}
                aria-hidden="true"
              >
                <Disc3Icon ref={emptyDiscRef} size={28} />
              </div>
              <p className="jukebox-empty">Nothing here yet.</p>
              {!addedToday && (
                <div className="cal-empty-actions">
                  <button
                    type="button"
                    className="letterbox-again-btn"
                    onClick={() => {
                      sound.playTabTick();
                      setDrawerOpen(true);
                    }}
                  >
                    Add a song →
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="playlist-scroll-box">
                <div className="playlist-scroll-items">
                  {tracks.map((track) => {
                    const active = playingId === track.id;
                    const playingNow = active && !isPaused;
                    const { viewUrl } = parseTrackUrls(track.url);
                    const timestamp = formatTrackTimestamp(track.createdAt);

                    return (
                      <article
                        key={track.id}
                        ref={active ? activeCardRef : undefined}
                        className={`flat-song-card ${active ? "is-playing" : ""}`}
                        role="button"
                        tabIndex={0}
                        aria-label={`${playingNow ? "Pause" : "Play"} ${track.title} by ${track.artist}`}
                        onClick={() => handleCardPlay(track)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            handleCardPlay(track);
                          }
                        }}
                      >
                        <div className="inline-song-row">
                          <div className={`inline-song-art-wrap ${playingNow ? "is-live" : ""}`}>
                            {track.thumb ? (
                              <img
                                src={track.thumb}
                                alt=""
                                className="inline-song-art"
                                width={44}
                                height={44}
                                loading="lazy"
                                decoding="async"
                              />
                            ) : (
                              <span className="inline-song-art-fallback">♪</span>
                            )}
                            <span className="inline-song-art-icon" aria-hidden="true">
                              {playingNow ? (
                                <span className="art-live-eq">
                                  {[0, 1, 2, 3].map((i) => (
                                    <span
                                      key={i}
                                      ref={(el) => {
                                        eqBarRefs.current[i] = el;
                                      }}
                                      className="art-live-eq-bar"
                                    />
                                  ))}
                                </span>
                              ) : (
                                <PlayIcon size={13} />
                              )}
                            </span>
                          </div>

                          <div className="inline-song-meta">
                            <div className="inline-song-main-line">
                              <strong className="inline-song-title">
                                <ItalicGlide text={track.title} />
                              </strong>
                              <span className="inline-song-artist-sep">·</span>
                              <span className="inline-song-artist-name">{track.artist}</span>
                            </div>
                            <div className="inline-song-sub-line">
                              {track.toName && (
                                <span className="inline-song-dedication">
                                  <span className="song-to-word">to </span>
                                  {track.toName}
                                </span>
                              )}
                              {track.note && (
                                <span className="inline-song-note">“{track.note}”</span>
                              )}
                              {timestamp && <span className="song-card-time">{timestamp}</span>}
                            </div>
                          </div>

                          {/* Minimal inline actions: time, share, open */}
                          <div className="flat-song-controls" onClick={(e) => e.stopPropagation()}>
                            {active && (
                              <span className="flat-song-time">{formatSec(audioTime)}</span>
                            )}
                            <button
                              type="button"
                              className="flat-ctrl-btn icon-trigger"
                              onClick={(e) => handleShareSong(e, track)}
                              aria-label={`Share ${track.title}`}
                              title={sharedId === track.id ? "Copied" : "Share song"}
                            >
                              {sharedId === track.id ? <CheckIcon size={13} /> : <ShareIcon size={13} />}
                            </button>
                            <a
                              href={viewUrl}
                              target="_blank"
                              rel="noopener noreferrer nofollow"
                              className="jukebox-ext-link icon-trigger"
                              title="Open full song"
                            >
                              <ArrowUpRightIcon size={14} />
                            </a>
                          </div>
                        </div>

                        {/* Smooth 60fps progress bar along the bottom of the card */}
                        {active && (
                          <div
                            className="flat-card-progress"
                            role="slider"
                            aria-label="Seek song"
                            aria-valuemin={0}
                            aria-valuemax={Math.round(audioDur)}
                            aria-valuenow={Math.round(audioTime)}
                            tabIndex={0}
                            onClick={handleSeek}
                          >
                            <span ref={progressBarRef} className="flat-card-progress-fill" />
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              </div>

              {/* Clean Footer Action Row */}
              <div className="song-editorial-foot">
                <span className="song-foot-count">
                  {tracks.length} {tracks.length === 1 ? "song" : "songs"}
                </span>

                {FEATURE_SPOTIFY_EXPORT && (
                  <button
                    type="button"
                    className="song-foot-link"
                    onClick={handleExportForSpotify}
                  >
                    {exportNotice || "Export to Spotify ↗"}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
