// Reads an MP4's top-level boxes to check, before uploading, what the CLI script checks with
// ffprobe: which codecs it uses and whether the index (moov) comes before the media (mdat) —
// "fast start", so playback begins before the whole file downloads. Pure: give it a
// read(offset, length) → Promise<Uint8Array> so it works on a browser File or a Node buffer.

const VIDEO_CODECS = { avc1: "H.264", avc3: "H.264", hvc1: "HEVC", hev1: "HEVC", av01: "AV1", vp09: "VP9" };
const AUDIO_CODECS = { mp4a: "AAC", Opus: "Opus", "ac-3": "AC-3", "ec-3": "E-AC-3" };
const MAX_MOOV_BYTES = 32 * 1024 * 1024;

const fourcc = (b, o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);

function findCodec(bytes, table) {
  for (let i = 0; i + 4 <= bytes.length; i++) {
    const c = fourcc(bytes, i);
    if (Object.hasOwn(table, c)) return table[c];
  }
  return null;
}

export async function inspectMp4(read, size) {
  const order = [];
  let moov = null;
  let offset = 0;
  for (let guard = 0; offset + 8 <= size && guard < 64; guard++) {
    const h = await read(offset, 16);
    let boxSize = ((h[0] << 24) >>> 0) + (h[1] << 16) + (h[2] << 8) + h[3];
    const type = fourcc(h, 4);
    let header = 8;
    if (boxSize === 1) {
      boxSize = Number((BigInt(((h[8] << 24) >>> 0) + (h[9] << 16) + (h[10] << 8) + h[11]) << 32n) + BigInt(((h[12] << 24) >>> 0) + (h[13] << 16) + (h[14] << 8) + h[15]));
      header = 16;
    } else if (boxSize === 0) {
      boxSize = size - offset;
    }
    if (boxSize < header) break; // corrupt
    order.push(type);
    if (type === "moov" && boxSize - header <= MAX_MOOV_BYTES) moov = await read(offset + header, boxSize - header);
    offset += boxSize;
  }
  const moovAt = order.indexOf("moov");
  const mdatAt = order.indexOf("mdat");
  return {
    isMp4: order[0] === "ftyp" || moovAt >= 0,
    faststart: moovAt >= 0 && (mdatAt < 0 || moovAt < mdatAt),
    videoCodec: moov ? findCodec(moov, VIDEO_CODECS) : null,
    audioCodec: moov ? findCodec(moov, AUDIO_CODECS) : null,
    boxes: order,
  };
}

// Plain-language verdict for the upload queue: { level: "ok" | "warn" | "error", text }.
export function mp4Verdict(info) {
  if (!info.isMp4) return { level: "error", text: "Not an MP4 file. Export as MP4 (H.264)." };
  if (info.videoCodec && info.videoCodec !== "H.264") return { level: "warn", text: `${info.videoCodec} video won't play on some phones and browsers. Re-export as H.264.` };
  if (info.audioCodec && info.audioCodec !== "AAC") return { level: "warn", text: `${info.audioCodec} audio may not play everywhere. AAC is safest.` };
  if (!info.faststart) return { level: "ok", text: "Plays fine; starts a moment slower (index at the end of the file)." };
  return { level: "ok", text: `${info.videoCodec || "Video"}${info.audioCodec ? ` / ${info.audioCodec}` : ""} · fast start` };
}
