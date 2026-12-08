// Records one spoken answer for Voice Viva and returns it as a 16 kHz mono WAV (base64), the
// format iBuddie Voice reads on every browser — Safari and Firefox included, where the
// browser's own speech recognition is missing or English-only.
//
// It starts when the student starts speaking, and stops after `silenceMs` of quiet, after
// `maxMs`, or (returning null) when nobody spoke for `noSpeechMs`.

const TARGET_RATE = 16000;
const LEVEL = 0.018; // RMS above this counts as speech (with the browser's noise suppression on)
const PRE_ROLL_MS = 300; // kept from just before speech starts, so the first word isn't clipped

export function canRecordAnswers() {
  const Ctx = typeof window !== "undefined" && (window.AudioContext || window.webkitAudioContext);
  return Boolean(Ctx && navigator.mediaDevices?.getUserMedia && Ctx.prototype.createScriptProcessor);
}

export async function openMic() {
  return navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
}

function downsample(samples, fromRate) {
  if (fromRate === TARGET_RATE) return samples;
  const ratio = fromRate / TARGET_RATE;
  const out = new Float32Array(Math.floor(samples.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(samples.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += samples[j];
    out[i] = sum / Math.max(1, end - start);
  }
  return out;
}

export function encodeWav(samples, rate = TARGET_RATE) {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + samples.length * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Uint8Array(buf);
}

function toBase64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

// → { done: Promise<{ data, mimeType, ms } | null>, stop() }. stop() resolves done with null.
export function recordAnswer(ctx, stream, { silenceMs = 3000, maxMs = 58000, noSpeechMs = 15000, onSpeech } = {}) {
  const source = ctx.createMediaStreamSource(stream);
  const proc = ctx.createScriptProcessor(4096, 1, 1);
  const mute = ctx.createGain();
  mute.gain.value = 0; // the processor must reach the destination to run; this keeps it silent
  const frames = [];
  let firstVoiceFrame = -1;
  let loudFrames = 0;
  let lastVoiceAt = 0;
  let speechAt = 0;
  const startedAt = performance.now();
  let finished = false;
  let resolveDone;
  const done = new Promise((r) => (resolveDone = r));

  function finish(keep) {
    if (finished) return;
    finished = true;
    proc.onaudioprocess = null;
    try {
      source.disconnect();
      proc.disconnect();
      mute.disconnect();
    } catch {
      /* already gone */
    }
    if (!keep || firstVoiceFrame < 0) return resolveDone(null);
    const frameMs = (4096 / ctx.sampleRate) * 1000;
    const from = Math.max(0, firstVoiceFrame - Math.ceil(PRE_ROLL_MS / frameMs));
    const kept = frames.slice(from);
    const all = new Float32Array(kept.reduce((n, f) => n + f.length, 0));
    let o = 0;
    for (const f of kept) {
      all.set(f, o);
      o += f.length;
    }
    const pcm = downsample(all, ctx.sampleRate);
    resolveDone({ data: toBase64(encodeWav(pcm)), mimeType: "audio/wav", ms: Math.round((pcm.length / TARGET_RATE) * 1000) });
  }

  proc.onaudioprocess = (e) => {
    if (finished) return;
    const data = new Float32Array(e.inputBuffer.getChannelData(0));
    frames.push(data);
    let sum = 0;
    for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
    const rms = Math.sqrt(sum / data.length);
    const now = performance.now();
    if (rms > LEVEL) {
      loudFrames++;
      if (loudFrames >= 2 && firstVoiceFrame < 0) {
        firstVoiceFrame = frames.length - 2;
        speechAt = now;
        onSpeech?.();
      }
      lastVoiceAt = now;
    } else {
      loudFrames = 0;
    }
    if (firstVoiceFrame < 0) {
      if (now - startedAt > noSpeechMs) finish(false);
      else if (frames.length > 40) frames.splice(0, frames.length - 8); // keep only the pre-roll while waiting
      return;
    }
    if (now - lastVoiceAt > silenceMs || now - speechAt > maxMs) finish(true);
  };

  source.connect(proc);
  proc.connect(mute);
  mute.connect(ctx.destination);
  return { done, stop: () => finish(false) };
}
