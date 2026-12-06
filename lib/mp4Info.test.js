// Tests for the MP4 pre-upload check (lib/mp4Info.js). Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { inspectMp4, mp4Verdict } from "./mp4Info.js";

function box(type, payload = new Uint8Array(0)) {
  const b = new Uint8Array(8 + payload.length);
  new DataView(b.buffer).setUint32(0, b.length);
  for (let i = 0; i < 4; i++) b[4 + i] = type.charCodeAt(i);
  b.set(payload, 8);
  return b;
}
const cat = (...parts) => { const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
const ascii = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const reader = (bytes) => async (off, len) => bytes.slice(off, off + len);

test("fast-start H.264/AAC file", async () => {
  const f = cat(box("ftyp", ascii("isom")), box("moov", ascii("....avc1....mp4a")), box("mdat", new Uint8Array(100)));
  const info = await inspectMp4(reader(f), f.length);
  assert.equal(info.faststart, true);
  assert.equal(info.videoCodec, "H.264");
  assert.equal(info.audioCodec, "AAC");
  assert.equal(mp4Verdict(info).level, "ok");
});

test("index at the end and HEVC are reported", async () => {
  const f = cat(box("ftyp"), box("mdat", new Uint8Array(50)), box("moov", ascii("hvc1")));
  const info = await inspectMp4(reader(f), f.length);
  assert.equal(info.faststart, false);
  assert.equal(info.videoCodec, "HEVC");
  assert.equal(mp4Verdict(info).level, "warn");
});

test("non-MP4 data is rejected", async () => {
  const f = ascii("this is not a video file at all");
  assert.equal(mp4Verdict(await inspectMp4(reader(f), f.length)).level, "error");
});

test("real exported lesson, when present", async (t) => {
  const fs = await import("node:fs");
  const file = "/Users/apple/Library/Mobile Documents/com~apple~CloudDocs/Download/PHY1-01.01 SI Units - iBuddie Cinematic Lesson.mp4";
  if (!fs.existsSync(file)) return t.skip("sample not on this machine");
  const fd = fs.openSync(file, "r");
  const read = async (off, len) => { const b = Buffer.alloc(len); const n = fs.readSync(fd, b, 0, len, off); return new Uint8Array(b.buffer, b.byteOffset, n); };
  const info = await inspectMp4(read, fs.statSync(file).size);
  fs.closeSync(fd);
  assert.equal(info.videoCodec, "H.264");
  assert.equal(info.audioCodec, "AAC");
  t.diagnostic(`boxes: ${info.boxes.join(",")} faststart=${info.faststart}`);
});
