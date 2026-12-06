import { inspectMp4, mp4Verdict } from "../../lib/mp4Info.js";
import { parseLessonFilename } from "../../lib/lessonVideos.js";
import { callAdmin } from "./api.js";

// Browser side of a lesson-video upload (see api/_routes/admin.js for the server side):
// read the file locally (duration, size, a thumbnail frame, codec check), then PUT it
// straight to R2 with presigned URLs and tell the server to add it to the catalog.

export const CORS_HELP = "The browser couldn't reach storage. The R2 bucket needs a CORS rule that allows uploads from this site (see the setup note in Video lessons).";

function once(el, event, errorEvent = "error", ms = 30000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("Timed out reading the video.")), ms);
    el.addEventListener(event, () => { clearTimeout(t); resolve(); }, { once: true });
    el.addEventListener(errorEvent, () => { clearTimeout(t); reject(new Error("This browser can't read the video. Export it as an H.264 MP4.")); }, { once: true });
  });
}

// Duration, resolution and a JPEG thumbnail ~10% in (past any title fade), like the CLI script.
export async function readVideoMeta(file) {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;
  try {
    await once(video, "loadedmetadata");
    const meta = { durationSec: Math.round(video.duration) || null, width: video.videoWidth || null, height: video.videoHeight || null, posterBlob: null };
    try {
      video.currentTime = Math.max(1, (video.duration || 10) * 0.1);
      await once(video, "seeked", "error", 15000);
      const scale = Math.min(1, 1280 / (video.videoWidth || 1280));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
      meta.posterBlob = await new Promise((r) => canvas.toBlob(r, "image/jpeg", 0.82));
    } catch {
      // no thumbnail is fine — the lesson card falls back to a plain tile
    }
    return meta;
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

async function checkMp4(file) {
  const read = async (offset, length) => new Uint8Array(await file.slice(offset, offset + length).arrayBuffer());
  return mp4Verdict(await inspectMp4(read, file.size));
}

// Everything the upload queue shows for one file. `code` overrides the filename (used when
// uploading from a topic row). Orientation comes from the video itself: taller than wide = phone.
export async function prepareFile(file, code = null) {
  const parsed = parseLessonFilename(file.name);
  const item = {
    id: `${file.name}-${file.size}-${file.lastModified}`,
    file,
    code: code || parsed?.code || null,
    variant: parsed?.variant || "landscape",
    inMap: code ? true : Boolean(parsed?.inMap),
    meta: null,
    check: null,
    error: null,
  };
  if (!item.code) item.error = "Can't tell which topic this is. Name it like \"PHY1-04.05 Title.mp4\" or upload it from the topic's row.";
  else if (!item.inMap) item.error = `${item.code} isn't in the topic map.`;
  try {
    item.check = await checkMp4(file);
    if (item.check.level === "error") item.error = item.check.text;
  } catch {
    item.check = { level: "warn", text: "Couldn't check the file format." };
  }
  if (item.check?.level !== "error") {
    try {
      item.meta = await readVideoMeta(file);
      if (item.meta.width && item.meta.height) item.variant = item.meta.height > item.meta.width ? "portrait" : "landscape";
    } catch (e) {
      item.error = item.error || e.message;
    }
  }
  return item;
}

function putFile(url, body, contentType, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", contentType);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Storage refused the upload (${xhr.status}).`)));
    xhr.onerror = () => reject(new Error(CORS_HELP));
    xhr.send(body);
  });
}

// Uploads one topic's files. items: { landscape?: preparedItem, portrait?: preparedItem }.
// hasPoster: whether the lesson already has a thumbnail (a phone-only upload then keeps it).
export async function uploadLesson(code, items, { hasPoster = false, onProgress = () => {} } = {}) {
  const variants = Object.keys(items);
  const posterSource = items.landscape || (!hasPoster ? items.portrait : null);
  const posterBlob = posterSource?.meta?.posterBlob || null;
  const { urls } = await callAdmin("video-upload-urls", { code, variants, poster: Boolean(posterBlob) });

  const total = variants.reduce((a, v) => a + items[v].file.size, 0) + (posterBlob?.size || 0);
  let done = 0;
  for (const v of variants) {
    const base = done;
    await putFile(urls[v], items[v].file, "video/mp4", (loaded) => onProgress((base + loaded) / total));
    done += items[v].file.size;
  }
  if (posterBlob) await putFile(urls.poster, posterBlob, "image/jpeg", () => {});
  onProgress(1);

  const meta = Object.fromEntries(variants.map((v) => [v, { durationSec: items[v].meta?.durationSec, width: items[v].meta?.width, height: items[v].meta?.height }]));
  return callAdmin("video-save", { code, variants: meta, poster: Boolean(posterBlob) });
}
