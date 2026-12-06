// Uploads AI Lecture video lessons to R2 and adds them to the catalog AI Lecture reads.
//
//   node scripts/upload-lesson-videos.js <file-or-folder> [more…] [--dry-run]
//
// Files must follow the naming convention in lib/lessonVideos.js, e.g.
//   "PHY1-01.01 SI Units - iBuddie Cinematic Lesson.mp4"          → landscape
//   "PHY1-01.01 SI Units - iBuddie AI Lecture (Portrait).mp4"     → portrait (phones)
// Other files in a folder are skipped. For each video the script:
//   1. checks it's H.264/AAC (plays in every browser) with ffprobe,
//   2. remuxes it with the index at the front (-movflags +faststart, no re-encode) so playback
//      starts before the whole file downloads,
//   3. grabs a poster frame (landscape version preferred),
//   4. uploads to R2 (private objects; the app serves short-lived presigned URLs),
//   5. upserts the lesson into Firestore lessonVideos/{subject}.lessons.
// Re-running with the same lesson code replaces that lesson's files. Needs ffmpeg + ffprobe.

import fs from "fs";
import os from "os";
import path from "path";
import { execFile } from "child_process";
import { promisify } from "util";

// Same .env.local fallback as scripts/pregenerate-lectures.js: load it before importing
// anything that reads process.env at module load.
(function loadEnvLocal() {
  let content;
  try {
    content = fs.readFileSync(new URL("../.env.local", import.meta.url), "utf8");
  } catch {
    return;
  }
  for (const line of content.split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!m || process.env[m[1]]) continue;
    let value = m[2];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    process.env[m[1]] = value;
  }
})();

const run = promisify(execFile);
const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const inputs = args.filter((a) => a !== "--dry-run");

if (inputs.length === 0) {
  console.error("Usage: node scripts/upload-lesson-videos.js <file-or-folder> [more…] [--dry-run]");
  process.exit(1);
}

const { parseLessonFilename, lessonObjectKeys, LESSON_VIDEO_COLLECTION } = await import("../lib/lessonVideos.js");

function collectFiles(p) {
  const stat = fs.statSync(p);
  if (stat.isDirectory()) return fs.readdirSync(p).filter((f) => /\.(mp4|m4v|mov)$/i.test(f)).map((f) => path.join(p, f));
  return [p];
}

async function probe(file) {
  const { stdout } = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_type,codec_name,width,height", "-of", "json", file]);
  const info = JSON.parse(stdout);
  const video = info.streams.find((s) => s.codec_type === "video");
  const audio = info.streams.find((s) => s.codec_type === "audio");
  return {
    durationSec: Math.round(Number(info.format.duration) || 0),
    width: video?.width || null,
    height: video?.height || null,
    videoCodec: video?.codec_name || null,
    audioCodec: audio?.codec_name || null,
  };
}

// Group files by lesson code: { code: { meta, landscape: {file}, portrait: {file} } }
const lessons = {};
for (const input of inputs) {
  for (const file of collectFiles(input)) {
    const meta = parseLessonFilename(file);
    if (!meta) {
      console.log(`skip  ${path.basename(file)} (name doesn't match SUBJ<year>-<chapter>.<lesson> Title)`);
      continue;
    }
    if (!meta.chapter) {
      console.log(`skip  ${path.basename(file)} (${meta.subject} ${meta.year} PUC has no chapter ${meta.chapterNo})`);
      continue;
    }
    const entry = (lessons[meta.code] ||= { meta });
    if (entry[meta.variant]) console.log(`note  ${meta.code} has two ${meta.variant} files — using ${path.basename(file)}`);
    entry[meta.variant] = { file };
  }
}

const codes = Object.keys(lessons).sort();
if (codes.length === 0) {
  console.log("No lesson videos found.");
  process.exit(0);
}

for (const code of codes) {
  const entry = lessons[code];
  for (const variant of ["landscape", "portrait"]) {
    if (!entry[variant]) continue;
    entry[variant].info = await probe(entry[variant].file);
    const { videoCodec, audioCodec, width, height, durationSec } = entry[variant].info;
    const ok = videoCodec === "h264" && (!audioCodec || audioCodec === "aac");
    console.log(`${ok ? "ok   " : "WARN "} ${code} ${variant.padEnd(9)} ${width}x${height} ${durationSec}s ${videoCodec}/${audioCodec}  ${path.basename(entry[variant].file)}`);
    if (!ok) console.log("      → not H.264/AAC; some browsers may not play it. Re-export as H.264 MP4.");
  }
  console.log(`      → ${entry.meta.subject} ${entry.meta.year} PUC · ch ${entry.meta.chapterNo} "${entry.meta.chapter}" · lesson ${entry.meta.lessonNo} "${entry.meta.title}"`);
}

if (dryRun) {
  console.log(`\nDry run: ${codes.length} lesson(s) found. Nothing was uploaded.`);
  process.exit(0);
}

const { uploadToR2 } = await import("../lib/storage.js");
const { adminDb } = await import("../lib/firebaseadmin.js");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "lesson-videos-"));

try {
  for (const code of codes) {
    const { meta, ...variants } = lessons[code];
    const keys = lessonObjectKeys(meta);
    const uploaded = {};

    for (const variant of ["landscape", "portrait"]) {
      const v = variants[variant];
      if (!v) continue;
      const out = path.join(tmp, `${variant}.mp4`);
      await run("ffmpeg", ["-v", "error", "-y", "-i", v.file, "-c", "copy", "-movflags", "+faststart", out]);
      const body = fs.readFileSync(out);
      process.stdout.write(`up    ${code} ${variant} (${(body.length / 1048576).toFixed(1)} MB)… `);
      const ref = await uploadToR2(keys[variant], body, "video/mp4", { "Cache-Control": "private, max-age=86400" });
      console.log("done");
      uploaded[variant] = { ref, durationSec: v.info.durationSec, width: v.info.width, height: v.info.height, bytes: body.length };
    }

    // Poster: a frame ~10% in (past any title fade), from the landscape cut if there is one.
    const posterSource = (variants.landscape || variants.portrait);
    const at = Math.max(1, Math.round(posterSource.info.durationSec * 0.1));
    const posterFile = path.join(tmp, "poster.jpg");
    await run("ffmpeg", ["-v", "error", "-y", "-ss", String(at), "-i", posterSource.file, "-frames:v", "1", "-vf", "scale=1280:-2", "-q:v", "4", posterFile]);
    const posterRef = await uploadToR2(keys.poster, fs.readFileSync(posterFile), "image/jpeg", { "Cache-Control": "private, max-age=86400" });

    // Upsert into the subject's catalog doc, keeping a previously uploaded other orientation.
    const docRef = adminDb.collection(LESSON_VIDEO_COLLECTION).doc(meta.subject);
    await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      const list = snap.exists ? snap.data().lessons || [] : [];
      const prev = list.find((l) => l.code === code);
      const lesson = {
        code, subject: meta.subject, year: meta.year, chapterNo: meta.chapterNo, chapter: meta.chapter,
        lessonNo: meta.lessonNo, title: meta.title, posterRef,
        durationSec: (uploaded.landscape || uploaded.portrait).durationSec,
        variants: { ...(prev?.variants || {}), ...uploaded },
        updatedAt: Date.now(),
      };
      tx.set(docRef, { subject: meta.subject, lessons: [...list.filter((l) => l.code !== code), lesson], updatedAt: Date.now() }, { merge: true });
    });
    console.log(`saved ${code} → ${LESSON_VIDEO_COLLECTION}/${meta.subject}`);
  }
  console.log(`\nDone: ${codes.length} lesson(s) uploaded.`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(0);
