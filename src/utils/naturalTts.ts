/**
 * Natural Neural TTS Reader powered by Cloudflare Workers AI (Deepgram Aura-1 / MeloTTS)
 * with lookahead chunk prefetching for seamless paragraph transitions and automatic
 * Web Speech API fallback if the network endpoint is unavailable.
 */

export type TtsState = "idle" | "loading" | "playing" | "paused";

function cleanSpokenBlock(raw: string): string {
  const t = raw.trim();
  if (!t || t.startsWith("```") || t.startsWith("![") || /^[-*_]{3,}$/.test(t)) return "";
  return t
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^>\s*/gm, "")
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/[*_`~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function buildSpeechChunks(title: string, body: string[]): string[] {
  const MAX_CHUNK = 480;
  const paragraphs = [title.trim(), ...body.map(cleanSpokenBlock)].filter(Boolean);
  const chunks: string[] = [];

  for (const para of paragraphs) {
    if (para.length <= MAX_CHUNK) {
      chunks.push(para);
      continue;
    }
    // Split long paragraphs along sentence boundaries
    const sentences = para.match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g) || [para];
    let buf = "";
    for (const s of sentences) {
      const next = buf ? `${buf} ${s.trim()}` : s.trim();
      if (next.length > MAX_CHUNK && buf) {
        chunks.push(buf);
        buf = s.trim();
      } else {
        buf = next;
      }
    }
    if (buf) chunks.push(buf);
  }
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
      body: JSON.stringify({ text: this.chunks[idx], speaker: "luna" })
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
    utt.rate = 0.96;
    utt.pitch = 1.0;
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

    // Pre-fetch the next chunk in parallel so transitions feel seamless
    if (idx + 1 < this.chunks.length) {
      void this.fetchChunkAudio(idx + 1, runId);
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
    audio.onended = () => {
      if (runId !== this.runId) return;
      void this.playChunk(idx + 1, runId);
    };
    audio.onerror = () => {
      if (runId !== this.runId) return;
      this.speakWithBrowserFallback(idx, runId);
    };
    audio.src = blobUrl;
    try {
      await audio.play();
      if (runId === this.runId) this.emit("playing");
    } catch {
      if (runId === this.runId) this.speakWithBrowserFallback(idx, runId);
    }
  }

  start(title: string, body: string[]) {
    this.stop();
    const chunks = buildSpeechChunks(title, body);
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
