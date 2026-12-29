/**
 * Natural Neural TTS Reader powered by Cloudflare Workers AI (Deepgram Aura-1 / MeloTTS)
 * with lookahead chunk prefetching for seamless paragraph transitions and automatic
 * Web Speech API fallback if the network endpoint is unavailable.
 */

import type { Category } from "../data/essays";

export type TtsState = "idle" | "loading" | "playing" | "paused";

interface VoiceProfile {
  speaker: string;
  rate: number;      // Natural human storytelling pace (preservesPitch = true)
  pauseMs: number;   // Natural breath pause between paragraphs
  isPoetry?: boolean;
}

const ROOM_VOICE_PROFILES: Record<Category, VoiceProfile> = {
  "salt & ink.": { speaker: "stella", rate: 0.94, pauseMs: 180, isPoetry: true },
  "salt & stories.": { speaker: "angus", rate: 0.96, pauseMs: 140 },
  "salt & silence.": { speaker: "orion", rate: 0.94, pauseMs: 180 },
  "salt & curiosity.": { speaker: "athena", rate: 0.96, pauseMs: 140 },
  "salt & frames.": { speaker: "luna", rate: 0.95, pauseMs: 160 },
  "salt & static.": { speaker: "arcas", rate: 0.97, pauseMs: 120 }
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
    // Keep natural enjambment without forcing hard stops on every line;
    // end the stanza softly so Aura-2 delivers a natural falling cadence.
    cleaned = cleaned
      .split(/\n+/)
      .map((line) => line.trim())
      .filter(Boolean)
      .join(", ");
    if (!/[.!?]$/.test(cleaned)) cleaned += ".";
    return cleaned.replace(/,\s*,/g, ",").replace(/\s+/g, " ").trim();
  }

  return cleaned.replace(/\s+/g, " ").trim();
}

export function buildSpeechChunks(
  title: string,
  body: string[],
  isPoetry = false
): string[] {
  // Send cohesive multi-paragraph sections (up to ~900 chars) so Aura-2 controls
  // natural pitch contour, continuous flow, and a warm wholesome ending natively.
  const MAX_CHUNK = 900;
  const paragraphs = body.map((b) => cleanSpokenBlock(b, isPoetry)).filter(Boolean);
  const chunks: string[] = [];

  const cleanTitle = title.trim();
  if (cleanTitle) {
    chunks.push(/[.!?]$/.test(cleanTitle) ? cleanTitle : `${cleanTitle}.`);
  }

  let current = "";
  for (const para of paragraphs) {
    if (para.length > MAX_CHUNK) {
      if (current) {
        chunks.push(current);
        current = "";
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
      continue;
    }

    const combined = current ? `${current}\n\n${para}` : para;
    if (combined.length <= MAX_CHUNK) {
      current = combined;
    } else {
      if (current) chunks.push(current);
      current = para;
    }
  }
  if (current) chunks.push(current);

  return chunks;
}

function pickBestBrowserVoice(): SpeechSynthesisVoice | null {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;
  const en = voices.filter((v) => /^en[-_]/i.test(v.lang));
  const pool = en.length ? en : voices;
  const preferred = [
    /ava\b.*premium|zoe\b.*premium|samantha.*enhanced|siri/i,
    /natural|neural|online/i,
    /samantha|karen|moira|daniel|google us english|google uk english/i
  ];
  for (const re of preferred) {
    const found = pool.find((v) => re.test(v.name));
    if (found) return found;
  }
  return pool[0] || null;
}

export class NaturalTtsPlayer {
  private audio: HTMLAudioElement | null = null;
  private chunks: string[] = [];
  private index = 0;
  private state: TtsState = "idle";
  private runId = 0;
  private prefetchCache = new Map<number, Promise<string | null>>();
  private objectUrls: string[] = [];
  private pauseTimer: number | null = null;
  private profile: VoiceProfile = ROOM_VOICE_PROFILES["salt & ink."];
  private usingBrowserFallback = false;
  private onChange: (state: TtsState, progress: { current: number; total: number }) => void;

  constructor(
    onChange: (state: TtsState, progress: { current: number; total: number }) => void
  ) {
    this.onChange = onChange;
  }

  private emit(next: TtsState) {
    this.state = next;
    this.onChange(next, {
      current: Math.min(this.index + 1, Math.max(1, this.chunks.length)),
      total: this.chunks.length
    });
  }

  private fetchChunkAudio(idx: number, runId: number): Promise<string | null> {
    if (idx < 0 || idx >= this.chunks.length) return Promise.resolve(null);
    const existing = this.prefetchCache.get(idx);
    if (existing) return existing;

    const p = fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: this.chunks[idx], speaker: this.profile.speaker })
    })
      .then(async (res) => {
        if (!res.ok || runId !== this.runId) return null;
        const ct = res.headers.get("Content-Type") || "";
        if (!ct.includes("audio")) return null;
        const blob = await res.blob();
        if (runId !== this.runId || blob.size < 256) return null;
        const url = URL.createObjectURL(blob);
        this.objectUrls.push(url);
        return url;
      })
      .catch(() => null);

    this.prefetchCache.set(idx, p);
    return p;
  }

  private speakWithBrowserFallback(idx: number, runId: number) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      this.stop();
      return;
    }
    this.usingBrowserFallback = true;
    window.speechSynthesis.cancel();
    if (idx >= this.chunks.length || runId !== this.runId) {
      this.stop();
      return;
    }
    const utt = new SpeechSynthesisUtterance(this.chunks[idx]);
    const voice = pickBestBrowserVoice();
    if (voice) utt.voice = voice;
    utt.rate = Math.max(0.84, this.profile.rate);
    utt.pitch = 0.98;
    utt.onstart = () => {
      if (runId === this.runId) this.emit("playing");
    };
    utt.onend = () => {
      if (runId !== this.runId) return;
      this.index += 1;
      if (this.index < this.chunks.length) {
        this.speakWithBrowserFallback(this.index, runId);
      } else {
        this.stop();
      }
    };
    utt.onerror = () => {
      if (runId === this.runId) this.stop();
    };
    window.speechSynthesis.speak(utt);
  }

  private async playChunk(idx: number, runId: number) {
    if (runId !== this.runId) return;
    if (idx >= this.chunks.length) {
      this.stop();
      return;
    }
    this.index = idx;
    this.emit("loading");

    // Pre-fetch the next 2 chunks in parallel so transitions never wait on the network
    if (idx + 1 < this.chunks.length) {
      void this.fetchChunkAudio(idx + 1, runId);
    }
    if (idx + 2 < this.chunks.length) {
      void this.fetchChunkAudio(idx + 2, runId);
    }

    const blobUrl = await this.fetchChunkAudio(idx, runId);
    if (runId !== this.runId) return;

    if (!blobUrl) {
      this.speakWithBrowserFallback(idx, runId);
      return;
    }

    if (!this.audio) {
      this.audio = new Audio();
    }
    const audio = this.audio;
    // Set defaultPlaybackRate BEFORE src so Safari/Chrome never reset playbackRate back to 1.0!
    const applyPace = () => {
      const audioWithPitch = audio as HTMLAudioElement & {
        preservesPitch?: boolean;
        mozPreservesPitch?: boolean;
        webkitPreservesPitch?: boolean;
      };
      audioWithPitch.preservesPitch = true;
      audioWithPitch.mozPreservesPitch = true;
      audioWithPitch.webkitPreservesPitch = true;
      audio.defaultPlaybackRate = this.profile.rate;
      audio.playbackRate = this.profile.rate;
    };
    applyPace();
    audio.onloadedmetadata = applyPace;
    audio.onplay = applyPace;

    audio.onended = () => {
      if (runId !== this.runId) return;
      // Subtle breath gap (each MP3 already has natural trailing silence)
      const gapMs = idx === 0 ? 320 : this.profile.pauseMs;
      this.pauseTimer = window.setTimeout(() => {
        this.pauseTimer = null;
        if (runId === this.runId) {
          void this.playChunk(idx + 1, runId);
        }
      }, gapMs);
    };
    audio.onerror = () => {
      if (runId !== this.runId) return;
      this.speakWithBrowserFallback(idx, runId);
    };
    audio.src = blobUrl;
    applyPace();
    try {
      await audio.play();
      applyPace();
      if (runId === this.runId) this.emit("playing");
    } catch {
      if (runId === this.runId) this.speakWithBrowserFallback(idx, runId);
    }
  }

  start(title: string, body: string[], category?: Category) {
    this.stop();
    this.profile = (category && ROOM_VOICE_PROFILES[category]) || ROOM_VOICE_PROFILES["salt & ink."];
    const chunks = buildSpeechChunks(title, body, Boolean(this.profile.isPoetry));
    if (chunks.length === 0) return;
    this.chunks = chunks;
    this.index = 0;
    this.usingBrowserFallback = false;
    this.runId += 1;
    const myRun = this.runId;
    // Create Audio element synchronously inside the tap gesture for iOS Safari unlock
    if (!this.audio) this.audio = new Audio();
    void this.playChunk(0, myRun);
  }

  togglePause() {
    if (this.state === "playing") {
      if (this.usingBrowserFallback && "speechSynthesis" in window) {
        window.speechSynthesis.pause();
      } else {
        this.audio?.pause();
      }
      this.emit("paused");
    } else if (this.state === "paused") {
      if (this.usingBrowserFallback && "speechSynthesis" in window) {
        window.speechSynthesis.resume();
      } else {
        void this.audio?.play().catch(() => {});
      }
      this.emit("playing");
    }
  }

  stop() {
    this.runId += 1;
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
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    this.prefetchCache.clear();
    this.objectUrls.forEach((u) => URL.revokeObjectURL(u));
    this.objectUrls = [];
    this.usingBrowserFallback = false;
    this.chunks = [];
    this.index = 0;
    this.emit("idle");
  }
}
