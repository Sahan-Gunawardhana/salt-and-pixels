/// <reference lib="webworker" />

type KokoroInstance = {
  generate: (
    text: string,
    options?: { voice?: string; speed?: number }
  ) => Promise<{ audio: Float32Array; sampling_rate: number }>;
};

let ttsPromise: Promise<KokoroInstance> | null = null;
let activeRunId = 0;

function encodeWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const numSamples = samples.length;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, numSamples * 2, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }
  return buffer;
}

async function detectWebGPU(): Promise<boolean> {
  try {
    const nav = self.navigator as Navigator & {
      gpu?: { requestAdapter: () => Promise<unknown | null> };
    };
    if (!nav?.gpu) return false;
    const adapter = await nav.gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

async function loadKokoro(): Promise<KokoroInstance> {
  if (ttsPromise) return ttsPromise;

  ttsPromise = (async () => {
    const { KokoroTTS } = await import("kokoro-js");
    const hasGpu = await detectWebGPU();
    const modelId = "onnx-community/Kokoro-82M-v1.0-ONNX";

    let lastPct = -1;
    const onProgress = (info: { status?: string; progress?: number }) => {
      if (typeof info?.progress === "number") {
        const pct = Math.max(0, Math.min(99, Math.round(info.progress)));
        if (pct !== lastPct) {
          lastPct = pct;
          self.postMessage({ type: "progress", percent: pct });
        }
      }
    };

    if (hasGpu) {
      try {
        return (await KokoroTTS.from_pretrained(modelId, {
          dtype: "q8",
          device: "webgpu",
          progress_callback: onProgress
        })) as unknown as KokoroInstance;
      } catch {
        // Fall back cleanly to WASM if WebGPU adapter fails
      }
    }

    return (await KokoroTTS.from_pretrained(modelId, {
      dtype: "q8",
      device: "wasm",
      progress_callback: onProgress
    })) as unknown as KokoroInstance;
  })().catch((err) => {
    ttsPromise = null;
    throw err;
  });

  return ttsPromise;
}

self.addEventListener("message", async (e: MessageEvent) => {
  const msg = e.data as
    | { type: "warm" }
    | { type: "cancel" }
    | { type: "speak"; runId: number; chunks: string[]; voice: string; speed: number };

  if (msg.type === "warm") {
    // Pre-import JS/phonemizer essentials without downloading model weights yet
    import("kokoro-js").catch(() => {});
    return;
  }

  if (msg.type === "cancel") {
    activeRunId += 1;
    return;
  }

  if (msg.type === "speak") {
    const myRun = msg.runId;
    activeRunId = myRun;
    try {
      const tts = await loadKokoro();
      if (activeRunId !== myRun) return;
      self.postMessage({ type: "ready", runId: myRun });

      for (let i = 0; i < msg.chunks.length; i++) {
        if (activeRunId !== myRun) return;
        const result = await tts.generate(msg.chunks[i], {
          voice: msg.voice,
          speed: msg.speed
        });
        if (activeRunId !== myRun) return;
        const wavBuffer = encodeWav(result.audio, result.sampling_rate);
        self.postMessage(
          { type: "chunk", runId: myRun, index: i, wavBuffer },
          [wavBuffer]
        );
      }

      if (activeRunId === myRun) {
        self.postMessage({ type: "done", runId: myRun });
      }
    } catch (err) {
      if (activeRunId === myRun) {
        self.postMessage({
          type: "error",
          runId: myRun,
          message: err instanceof Error ? err.message : "Voice engine failed."
        });
      }
    }
  }
});
