import type { Category } from "../data/essays";

/**
 * 100% Free, On-Device Neural TTS powered by Kokoro-82M (kokoro-js) in a dedicated Web Worker.
 * - Zero Cloudflare Workers AI Neurons
 * - Zero D1 storage
 * - Zero impact on homepage load (lazy-loaded only when a reader opens a post)
 * - Warm, distinct Kokoro voice per salt & pixels space, streamed sentence-by-sentence
 */

export type TtsState = "idle" | "loading" | "playing" | "paused";

interface VoiceProfile {
  voice: string;
  speed: number;
  pauseMs: number;
  isPoetry?: boolean;
}

const ROOM_VOICE_PROFILES: Record<Category, VoiceProfile> = {
  "salt & ink.": { voice: "af_heart", speed: 0.9, pauseMs: 360, isPoetry: true },
  "salt & stories.": { voice: "bf_emma", speed: 0.94, pauseMs: 280 },
  "salt & silence.": { voice: "bm_george", speed: 0.9, pauseMs: 340 },
  "salt & curiosity.": { voice: "af_bella", speed: 0.95, pauseMs: 260 },
  "salt & frames.": { voice: "af_nicole", speed: 0.92, pauseMs: 300 },
  "salt & static.": { voice: "am_michael", speed: 0.96, pauseMs: 240 }
};

function cleanSpokenBlock(raw: string, isPoetry = false): string {
  const t = raw.trim();
  if (!t || t.startsWith("```") || t.startsWith("![") || /^[-*_]{3,}$/.test(t)) return "";
  let cleaned = t
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^>\s*/gm, "")
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/[*_`~]/g, "")
    .replace(/\s*[—–]\s*/g, ", ")
    .replace(/\s*--\s*/g, ", ");

  if (isPoetry) {
    cleaned = cleaned
      .split(/\n+/)
      .map((line) => line.trim())
      .filter(Boolean)
      .join(", ");
  }

  cleaned = cleaned.replace(/,\s*,/g, ",").replace(/\s+/g, " ").trim();
  if (cleaned && !/[.!?]$/.test(cleaned)) {
    cleaned += ".";
  }
  return cleaned;
}

export function buildSpeechChunks(
  title: string,
  body: string[],
  isPoetry = false
): string[] {
  const MAX_CHUNK = 320;
  const paragraphs = body.map((b) => cleanSpokenBlock(b, isPoetry)).filter(Boolean);
  const chunks: string[] = [];

  const cleanTitle = title.trim();
  if (cleanTitle) {
    chunks.push(/[.!?]$/.test(cleanTitle) ? cleanTitle : `${cleanTitle}.`);
  }

  for (const para of paragraphs) {
    if (para.length <= MAX_CHUNK) {
      chunks.push(para);
      continue;
    }
    const sentences = para.match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g) || [para];
    let buf = "";
    for (const s of sentences) {
      const piece = s.trim();
      if (!piece) continue;
      const next = buf ? `${buf} ${piece}` : piece;
      if (next.length > MAX_CHUNK && buf) {
        chunks.push(buf);
        buf = piece;
      } else {
        buf = next;
      }
    }
    if (buf) chunks.push(buf);
  }
  return chunks;
}

export class NaturalTtsPlayer {
  private worker: Worker | null = null;
  private audio: HTMLAudioElement | null = null;
  private state: TtsState = "idle";
  private runId = 0;
  private queue: Array<{ index: number; url: string }> = [];
  private objectUrls: string[] = [];
  private workerDone = false;
  private isPlayingAudio = false;
  private pauseTimer: number | null = null;
  private profile: VoiceProfile = ROOM_VOICE_PROFILES["salt & ink."];
  private loadPercent = 0;
  private onChange: (
    state: TtsState,
    meta: { loadPercent: number; error?: string }
  ) => void;

  constructor(
    onChange: (state: TtsState, meta: { loadPercent: number; error?: string }) => void
  ) {
    this.onChange = onChange;
  }

  private ensureWorker(): Worker | null {
    if (typeof window === "undefined" || typeof Worker === "undefined") return null;
    if (this.worker) return this.worker;

    const w = new Worker(new URL("../workers/kokoroTts.worker.ts", import.meta.url), {
      type: "module"
    });

    w.addEventListener("message", (e: MessageEvent) => {
      const msg = e.data as
        | { type: "progress"; percent: number }
        | { type: "ready"; runId: number }
        | { type: "chunk"; runId: number; index: number; wavBuffer: ArrayBuffer }
        | { type: "done"; runId: number }
        | { type: "error"; runId: number; message: string };

      if (msg.type === "progress") {
        this.loadPercent = msg.percent;
        if (this.state === "loading") {
          this.emit("loading");
        }
        return;
      }

      if ("runId" in msg && msg.runId !== this.runId) return;

      if (msg.type === "ready") {
        this.loadPercent = 100;
        if (this.state === "loading") this.emit("loading");
        return;
      }

      if (msg.type === "chunk") {
        const blob = new Blob([msg.wavBuffer], { type: "audio/wav" });
        const url = URL.createObjectURL(blob);
        this.objectUrls.push(url);
        this.queue.push({ index: msg.index, url });
        if (!this.isPlayingAudio && this.state !== "paused") {
          this.drainQueue(msg.runId);
        }
        return;
      }

      if (msg.type === "done") {
        this.workerDone = true;
        if (!this.isPlayingAudio && this.queue.length === 0) {
          this.stop();
        }
        return;
      }

      if (msg.type === "error") {
        this.stop(msg.message);
      }
    });

    this.worker = w;
    return w;
  }

  /**
   * Warm up just the lightweight JS/phonemizer runtime in the background when a reader
   * opens an article — zero model weights downloaded until they actually tap Listen.
   */
  warmEssentials() {
    const w = this.ensureWorker();
    w?.postMessage({ type: "warm" });
  }

  private emit(next: TtsState, error?: string) {
    this.state = next;
    this.onChange(next, { loadPercent: this.loadPercent, error });
  }

  private drainQueue(runId: number) {
    if (runId !== this.runId || this.state === "paused") return;
    const next = this.queue.shift();
    if (!next) {
      this.isPlayingAudio = false;
      if (this.workerDone) {
        this.stop();
      }
      return;
    }

    if (!this.audio) this.audio = new Audio();
    const audio = this.audio;
    this.isPlayingAudio = true;

    audio.onended = () => {
      if (runId !== this.runId) return;
      const gapMs = next.index === 0 ? 420 : this.profile.pauseMs;
      this.pauseTimer = window.setTimeout(() => {
        this.pauseTimer = null;
        if (runId === this.runId && this.state !== "paused") {
          this.drainQueue(runId);
        }
      }, gapMs);
    };

    audio.onerror = () => {
      if (runId !== this.runId) return;
      this.drainQueue(runId);
    };

    audio.src = next.url;
    audio
      .play()
      .then(() => {
        if (runId === this.runId) this.emit("playing");
      })
      .catch(() => {
        if (runId === this.runId) this.stop("Tap Listen again to allow audio playback.");
      });
  }

  start(title: string, body: string[], category?: Category) {
    this.stop();
    const profile =
      (category && ROOM_VOICE_PROFILES[category]) || ROOM_VOICE_PROFILES["salt & ink."];
    const chunks = buildSpeechChunks(title, body, Boolean(profile.isPoetry));
    if (chunks.length === 0) return;

    const w = this.ensureWorker();
    if (!w) return;

    this.profile = profile;
    this.runId += 1;
    const myRun = this.runId;
    this.workerDone = false;
    this.isPlayingAudio = false;
    this.queue = [];

    // Unlock audio element synchronously inside the user's tap gesture (iOS Safari)
    if (!this.audio) this.audio = new Audio();
    this.emit("loading");

    w.postMessage({
      type: "speak",
      runId: myRun,
      chunks,
      voice: profile.voice,
      speed: profile.speed
    });
  }

  togglePause() {
    if (this.state === "playing") {
      if (this.pauseTimer !== null) {
        window.clearTimeout(this.pauseTimer);
        this.pauseTimer = null;
      }
      this.audio?.pause();
      this.emit("paused");
    } else if (this.state === "paused") {
      this.emit("playing");
      if (this.audio && this.audio.src && !this.audio.ended) {
        void this.audio.play().catch(() => {});
      } else {
        this.drainQueue(this.runId);
      }
    }
  }

  stop(error?: string) {
    this.runId += 1;
    this.worker?.postMessage({ type: "cancel" });
    if (this.pauseTimer !== null) {
      window.clearTimeout(this.pauseTimer);
      this.pauseTimer = null;
    }
    if (this.audio) {
      this.audio.pause();
      this.audio.onended = null;
      this.audio.onerror = null;
      this.audio.removeAttribute("src");
    }
    this.queue = [];
    this.workerDone = false;
    this.isPlayingAudio = false;
    this.objectUrls.forEach((u) => URL.revokeObjectURL(u));
    this.objectUrls = [];
    this.emit("idle", error);
  }

  dispose() {
    this.stop();
    this.worker?.terminate();
    this.worker = null;
  }
}
