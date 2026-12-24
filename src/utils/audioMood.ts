export type AcousticMood = "happy" | "mellow" | "yearning" | "sad" | "rain";

export interface AcousticProfile {
  avgRms: number;       // Overall loudness / drive (~0.04 quiet .. 0.30 loud)
  highRatio: number;    // Brightness: high-band share of mid+high (~0.12 dark .. 0.45 sparkly)
  bassKickRate: number; // Kick/beat impulses per second (~0.0 ballad .. 2.5+ dance/pop)
  rmsVariance: number;  // Rhythmic punchiness (std-dev of RMS)
}

export interface SongContext {
  title: string;
  artist?: string;
  note?: string;
  toName?: string;
  genreHint?: string;
}

// Curated multi-phrase semantic patterns for accurate, zero-API, zero-limit mood scoring
const YEARNING_PHRASES =
  /\b(what if|if i call|call you|text you|miss you|missing you|about you|still think|think about|come back|don't leave|dont leave|stay with me|hold on|wait for|waiting for|wish you|if only|used to|remember when|in another life|let you go|can't let go|cant let go|back to you|next to you|without you|need you|want you|fall for|falling for|almost|someday|one more|late night|2am|3am|midnight|far away|miles away|home to you|voicemail|unspoken|stranger|memory|memories|nostalg\w*|longing|yearn\w*|dreaming of|dream about|still love|i miss|if you ever)\b/gi;

const YEARNING_QUESTION_TITLE =
  /^(what if|do you|will you|would you|where are|why did|could we|can we|have you|did you)\b/i;

const SAD_PHRASES =
  /\b(sad|cry|crying|cried|tears|heartbreak|heartbroken|broken|shattered|alone|lonely|goodbye|farewell|hurt|hurting|pain|sorry|grief|mourning|funeral|drown|drowning|sinking|numb|empty|hollow|bleed|bleeding|scars|died|dying|death|dead|lost you|losing you|never again|too late|give up|falling apart|break my heart|someone like you|fix you|all too well|drivers license|glimpse of us|let her go|skinny love|the night we met|regret|miserable)\b/gi;

const RAIN_PHRASES =
  /\b(rain|rainy|raining|drizzle|storm|thunder|umbrella|puddle|monsoon|overcast|grey|gray|fog|mist|clouds|cloudy|petrichor|october|november|autumn|winter|snow|cold|cafe|coffee|tea|lofi|lo-fi|chillhop|ambient|fireplace|vinyl|raindrop)\b/gi;

const HAPPY_PHRASES =
  /\b(happy|happiness|sunshine|sunny|dance|dancing|party|celebrate|summer|good time|good vibes|good day|feel good|joy|smile|smiling|laugh|friday|weekend|disco|funk|groove|groovy|boogie|shine|bright|electric|levitating|uptown|dynamite|espresso|walking on sunshine|here comes the sun|september|shake it off|sugar|hooray|fun|blinding lights|good as hell)\b/gi;

const MELLOW_PHRASES =
  /\b(mellow|soft|softly|gentle|warm|warmth|slow|slowly|easy|calm|peace|peaceful|quiet|breeze|sunday|morning|afternoon|sunset|golden hour|lullaby|sweet|honey|velvet|bloom|meadow|garden|daisy|float|floating|drift|drifting|sway|cozy|blanket|pillow|rest|breathe|all of me|la vie en rose|fly me to the moon|better together|banana pancakes|put your records on)\b/gi;

function countMatches(re: RegExp, text: string): number {
  const m = text.match(re);
  return m ? m.length : 0;
}

/**
 * Pure semantic + genre classifier (works instantly on server & client before audio plays).
 */
export function scoreSongTextAndGenre(ctx: SongContext): Record<AcousticMood, number> {
  const scores: Record<AcousticMood, number> = {
    happy: 0,
    mellow: 0.35, // gentle neutral baseline
    yearning: 0,
    sad: 0,
    rain: 0
  };

  const title = (ctx.title || "").trim();
  const note = (ctx.note || "").trim();
  const text = `${title} ${note}`.toLowerCase();
  const hint = (ctx.genreHint || "").toLowerCase();

  // 1. Semantic title + listener note signals (high precision)
  const yearningHits = countMatches(YEARNING_PHRASES, text);
  const sadHits = countMatches(SAD_PHRASES, text);
  const rainHits = countMatches(RAIN_PHRASES, text);
  const happyHits = countMatches(HAPPY_PHRASES, text);
  const mellowHits = countMatches(MELLOW_PHRASES, text);

  if (yearningHits > 0) scores.yearning += Math.min(6.0, 3.2 + (yearningHits - 1) * 1.4);
  if (YEARNING_QUESTION_TITLE.test(title)) scores.yearning += 2.2;

  if (sadHits > 0) scores.sad += Math.min(6.0, 3.4 + (sadHits - 1) * 1.4);
  if (rainHits > 0) scores.rain += Math.min(6.0, 3.4 + (rainHits - 1) * 1.4);
  if (happyHits > 0) scores.happy += Math.min(6.0, 3.4 + (happyHits - 1) * 1.4);
  if (mellowHits > 0) scores.mellow += Math.min(5.5, 2.8 + (mellowHits - 1) * 1.2);

  // Subtle personal dedication nudge (only breaks close ties)
  if (ctx.toName && happyHits === 0) {
    scores.yearning += 0.45;
    scores.mellow += 0.35;
  }

  // 2. Calibrated genre priors (generic "pop" is kept light so ballads/yearning aren't forced to happy)
  if (/(dance|electronic|disco|funk|afrobeat|reggae|ska)/.test(hint)) {
    scores.happy += 2.4;
  } else if (/(hip-hop|rap|k-pop|latin)/.test(hint)) {
    scores.happy += 1.4;
  } else if (hint === "happy" || /\bpop\b/.test(hint)) {
    scores.happy += 0.65;
    scores.mellow += 0.35;
  } else if (/(jazz|ambient|lo-fi|lofi|bossa|new age|downtempo|rain)/.test(hint)) {
    scores.rain += 2.2;
    scores.mellow += 0.7;
  } else if (/(blues|emo|goth|sad)/.test(hint)) {
    scores.sad += 2.2;
  } else if (/(singer\/songwriter|indie|alternative|shoegaze|rock|yearning|soundtrack)/.test(hint)) {
    scores.yearning += 1.5;
    scores.mellow += 0.6;
  } else if (/(acoustic|folk|r&b|soul|classical|country|mellow)/.test(hint)) {
    scores.mellow += 1.6;
  }

  return scores;
}

export function pickBestMood(scores: Record<AcousticMood, number>): AcousticMood {
  let best: AcousticMood = "mellow";
  let bestScore = -Infinity;
  for (const mood of ["yearning", "sad", "rain", "happy", "mellow"] as const) {
    if (scores[mood] > bestScore) {
      bestScore = scores[mood];
      best = mood;
    }
  }
  return best;
}

/**
 * Full 3-signal classification engine:
 *  1. Semantic title + listener note NLP
 *  2. Calibrated genre prior
 *  3. Real-time Web Audio acoustic features (kick pulse rate, dynamic punch, warmth, intimacy)
 */
export function classifyFromAcousticFeatures(
  profile: AcousticProfile,
  ctx: SongContext
): AcousticMood {
  const { avgRms, highRatio, bassKickRate, rmsVariance } = profile;
  const scores = scoreSongTextAndGenre(ctx);

  // Only truly danceable / punchy kick rhythms strongly indicate "happy"
  // (modern ballads & yearning choruses can also be mastered loud, so loudness alone != happy!)
  const isDancePunch = bassKickRate >= 1.85 && rmsVariance >= 0.052;
  const isUpbeatGroove = bassKickRate >= 1.45 && highRatio >= 0.27 && avgRms >= 0.17;
  const isQuietIntimate = avgRms < 0.115;
  const isWarmDark = highRatio < 0.205;
  const isSustainedEmotional = avgRms >= 0.13 && bassKickRate < 1.15 && !isWarmDark;

  if (isDancePunch) {
    scores.happy += 2.8;
    scores.sad -= 1.4;
    scores.rain -= 0.8;
  } else if (isUpbeatGroove) {
    scores.happy += 1.5;
  }

  if (isQuietIntimate) {
    scores.sad += 2.0;
    scores.rain += 1.3;
    scores.mellow += 1.0;
    scores.happy -= 1.5;
  }

  if (bassKickRate < 0.6 && avgRms < 0.16) {
    scores.sad += 1.1;
    scores.yearning += 1.0;
    scores.happy -= 1.2;
  }

  if (isWarmDark) {
    scores.rain += 1.6;
    scores.mellow += 1.2;
    scores.happy -= 0.8;
  }

  // Swelling vocals / guitars / emotional chorus without heavy dance kicks -> yearning / mellow
  if (isSustainedEmotional) {
    scores.yearning += 1.4;
    scores.mellow += 0.8;
  }

  return pickBestMood(scores);
}

export class AcousticMoodAnalyzer {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private connected = false;
  private timer: number | null = null;
  private cache = new Map<string, AcousticMood>();

  attach(audio: HTMLAudioElement): boolean {
    if (this.connected) {
      if (this.ctx?.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return true;
    }
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return false;
      const ctx = new AudioCtx();
      const source = ctx.createMediaElementSource(audio);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.55;
      source.connect(analyser);
      analyser.connect(ctx.destination);
      this.ctx = ctx;
      this.analyser = analyser;
      this.connected = true;
      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
      return true;
    } catch {
      return false;
    }
  }

  stop() {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }

  /**
   * Reads a unified 7-band audio energy envelope (0..1) from the live AnalyserNode
   * to drive a single smooth, subtle SVG wave ribbon at 60fps.
   */
  readWaveEnvelope(out: Float32Array, scratch: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyser) return false;
    this.analyser.getByteFrequencyData(scratch);
    const ranges = [
      [1, 4],
      [4, 9],
      [9, 18],
      [18, 34],
      [34, 60],
      [60, 96],
      [96, 145]
    ];
    for (let b = 0; b < out.length && b < ranges.length; b++) {
      const [lo, hi] = ranges[b];
      let sum = 0;
      let count = 0;
      for (let i = lo; i < hi && i < scratch.length; i++) {
        sum += scratch[i];
        count += 1;
      }
      const norm = count > 0 ? sum / (count * 255) : 0;
      // Silky slow smoothing so the wave breathes like silk, never jitters
      out[b] = out[b] * 0.82 + norm * 0.18;
    }
    return true;
  }

  analyzeTrack(
    trackId: string,
    songCtx: SongContext,
    onResult: (mood: AcousticMood) => void
  ) {
    this.stop();
    const cached = this.cache.get(trackId);
    if (cached) {
      onResult(cached);
      return;
    }
    const analyser = this.analyser;
    if (!analyser) return;

    const freqBins = new Uint8Array(analyser.frequencyBinCount);
    const timeBins = new Uint8Array(analyser.fftSize);

    const rmsHistory: number[] = [];
    const highHistory: number[] = [];
    let bassRunningAvg = 0;
    let bassKicks = 0;
    let lastKickSample = -3;
    let samples = 0;
    let silentFrames = 0;

    const INTERVAL_MS = 100;
    const TARGET_SAMPLES = 24; // ~2.4 seconds of real audio

    this.timer = window.setInterval(() => {
      if (!this.analyser) {
        this.stop();
        return;
      }

      this.analyser.getByteTimeDomainData(timeBins);
      this.analyser.getByteFrequencyData(freqBins);

      // 1. RMS Energy (0..1)
      let sq = 0;
      for (let i = 0; i < timeBins.length; i++) {
        const v = (timeBins[i] - 128) / 128;
        sq += v * v;
      }
      const rms = Math.sqrt(sq / timeBins.length);

      // Skip initial buffering / silent intro frames
      if (rms < 0.015) {
        silentFrames += 1;
        if (silentFrames > 40) this.stop();
        return;
      }

      // 2. Band energies (at 44.1kHz & fftSize 1024, 1 bin ≈ 43 Hz)
      let bassSum = 0;
      for (let i = 1; i <= 4; i++) bassSum += freqBins[i];
      const bassAvg = bassSum / 4;

      let midSum = 0;
      for (let i = 5; i <= 35; i++) midSum += freqBins[i];

      let highSum = 0;
      for (let i = 36; i <= 140 && i < freqBins.length; i++) highSum += freqBins[i];

      const highRatio = midSum + highSum > 0 ? highSum / (midSum + highSum) : 0.25;

      // Detect kick-drum onset pulses above moving bass average
      if (samples === 0) {
        bassRunningAvg = bassAvg;
      } else {
        if (bassAvg > bassRunningAvg * 1.18 && bassAvg > 95 && samples - lastKickSample >= 2) {
          bassKicks += 1;
          lastKickSample = samples;
        }
        bassRunningAvg = bassRunningAvg * 0.78 + bassAvg * 0.22;
      }

      rmsHistory.push(rms);
      highHistory.push(highRatio);
      samples += 1;

      if (samples >= TARGET_SAMPLES) {
        this.stop();
        const avgRms = rmsHistory.reduce((a, b) => a + b, 0) / rmsHistory.length;
        const avgHigh = highHistory.reduce((a, b) => a + b, 0) / highHistory.length;
        const rmsVar = Math.sqrt(
          rmsHistory.reduce((acc, v) => acc + (v - avgRms) * (v - avgRms), 0) / rmsHistory.length
        );
        const durationSec = (samples * INTERVAL_MS) / 1000;
        const bassKickRate = bassKicks / durationSec;

        const mood = classifyFromAcousticFeatures(
          {
            avgRms,
            highRatio: avgHigh,
            bassKickRate,
            rmsVariance: rmsVar
          },
          songCtx
        );
        this.cache.set(trackId, mood);
        onResult(mood);
      }
    }, INTERVAL_MS);
  }
}
