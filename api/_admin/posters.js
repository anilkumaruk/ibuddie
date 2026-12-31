import { adminDb } from "../../lib/firebaseadmin.js";
import { getPlaybackUrl, presignR2Put, headR2, deleteAudio } from "../../lib/storage.js";
import { POSTER_COLLECTION, POSTER_TYPES, POSTER_MAX_BYTES, posterKey, cleanPosterMeta, livePoster } from "../../lib/poster.js";
import { HttpError, requireId } from "./shared.js";
import { logAdmin } from "./log.js";

// Home poster (lib/poster.js). Upload is two steps, like lesson videos: the panel gets a
// presigned R2 PUT link, sends the image straight to storage, then calls poster-save.

const col = () => adminDb.collection(POSTER_COLLECTION);

function requireType(contentType) {
  if (!Object.hasOwn(POSTER_TYPES, String(contentType))) throw new HttpError(400, "Use a JPG, PNG or WebP image.");
  return contentType;
}

export const POSTER_ACTIONS = {
  async posters() {
    const snap = await col().orderBy("createdAt", "desc").limit(30).get();
    const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const liveId = livePoster(items)?.id || null;
    return {
      items: await Promise.all(items.map(async (p) => ({
        id: p.id, alt: p.alt || "", width: p.width, height: p.height, bytes: p.bytes || 0,
        active: Boolean(p.active), live: p.id === liveId, createdAt: p.createdAt, createdBy: p.createdBy || "",
        url: await getPlaybackUrl(p.ref),
      }))),
    };
  },

  async "poster-upload-url"({ contentType }) {
    const type = requireType(contentType);
    const id = col().doc().id;
    const { url } = await presignR2Put(posterKey(id, type), 600);
    return { id, url };
  },

  async "poster-save"({ id, contentType, ...meta }, admin) {
    const pid = requireId(id);
    const key = posterKey(pid, requireType(contentType));
    let clean;
    try {
      clean = cleanPosterMeta(meta);
    } catch (e) {
      throw new HttpError(400, e.message);
    }
    const head = await headR2(key);
    if (!head || !head.bytes) throw new HttpError(400, "The image didn't reach storage. Upload it again.");
    if (head.bytes > POSTER_MAX_BYTES) {
      await deleteAudio(`r2://${key}`).catch(() => {});
      throw new HttpError(400, "Posters must be under 3 MB.");
    }
    await col().doc(pid).set({
      ...clean, ref: `r2://${key}`, contentType, bytes: head.bytes, active: true,
      createdAt: Date.now(), createdBy: admin.email || admin.uid,
    });
    await logAdmin(admin, "poster-upload", pid, { alt: clean.alt });
    return { ok: true, id: pid };
  },

  async "poster-active"({ id, active }, admin) {
    const ref = col().doc(requireId(id));
    if (!(await ref.get()).exists) throw new HttpError(404, "That poster was deleted.");
    await ref.update({ active: Boolean(active), updatedAt: Date.now() });
    await logAdmin(admin, active ? "poster-show" : "poster-hide", ref.id);
    return { ok: true };
  },

  async "poster-delete"({ id }, admin) {
    const ref = col().doc(requireId(id));
    const snap = await ref.get();
    if (!snap.exists) return { ok: true };
    // Record first, file second: a failed file delete leaves an unused object, never a
    // poster pointing at a missing image.
    await ref.delete();
    const fileRef = snap.data().ref;
    if (fileRef) await deleteAudio(fileRef).catch((e) => console.error("Poster file delete failed:", fileRef, e));
    await logAdmin(admin, "poster-delete", ref.id);
    return { ok: true };
  },
};
