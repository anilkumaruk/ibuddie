// Home-page poster (admin panel → Home poster): a festival or announcement image shown at the
// top of the student's Doubt Desk home until they start their first chat, or close it.
//
// Firestore posters/{id}: { ref: "r2://posters/<id>.<ext>", width, height, alt, active,
//   bytes, contentType, createdAt, createdBy }. The image itself lives in R2 (lib/storage.js).
// Pure helpers only (no Firebase or network imports), so they run in tests and the browser.

export const POSTER_COLLECTION = "posters";
export const POSTER_TYPES = { "image/webp": "webp", "image/jpeg": "jpg", "image/png": "png" };
export const POSTER_MAX_BYTES = 3 * 1024 * 1024;
// The admin panel resizes uploads to this width before sending them. 4:5 (1080 × 1350) suits
// both a phone screen and the laptop layout; square works too.
export const POSTER_WIDTH = 1080;
export const POSTER_RECOMMENDED = "1080 × 1350 (4:5)";
const MIN_RATIO = 0.5; // tallest allowed: 1:2
const MAX_RATIO = 2; //   widest allowed: 2:1

export function posterKey(id, contentType) {
  const ext = POSTER_TYPES[contentType];
  if (!ext) throw new Error("Use a JPG, PNG or WebP image.");
  return `posters/${id}.${ext}`;
}

// Cleans what the admin panel sends with a finished upload.
export function cleanPosterMeta({ width, height, alt } = {}) {
  const w = Math.round(Number(width)), h = Math.round(Number(height));
  if (!(w > 0 && h > 0)) throw new Error("The image size is missing. Upload it again.");
  const ratio = w / h;
  if (ratio < MIN_RATIO || ratio > MAX_RATIO) throw new Error("That image is too tall or too wide. Use 4:5 (1080 × 1350) or square.");
  return { width: w, height: h, alt: String(alt || "").trim().slice(0, 140) };
}

// The poster students see: the newest active one, or null.
export function livePoster(list = []) {
  return list.filter((p) => p && p.active && p.ref).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0] || null;
}
