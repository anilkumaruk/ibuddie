import { r2List, r2Delete, r2SignedGet } from "../../lib/r2.js";
import { IMAGE_KEY } from "../../lib/studyImage.js";
import { HttpError } from "./shared.js";
import { logAdmin } from "./log.js";

// Diagram library (lib/studyImage.js): every study diagram drawn for a student is saved under
// diagramLibrary/<key>.<ext> and served free to the next student who asks for the same one.
// Here the team looks through them and deletes any that are wrong; the next request for that
// diagram draws a fresh one.

const PREFIX = "diagramLibrary/";

export const DIAGRAM_ACTIONS = {
  async "diagram-list"() {
    const items = (await r2List(PREFIX, 2000)).filter((o) => IMAGE_KEY.test(o.key)).sort((a, b) => b.lastModified - a.lastModified);
    const shown = items.slice(0, 300);
    const urls = await Promise.all(shown.map((o) => r2SignedGet(o.key, 3600)));
    return {
      total: items.length,
      items: shown.map((o, i) => ({ key: o.key, name: o.key.slice(PREFIX.length).replace(/\.[a-z]+$/, ""), type: o.key.split(".").pop(), size: o.size, at: o.lastModified, url: urls[i] })),
    };
  },

  async "diagram-delete"(body, admin) {
    const key = String(body.key || "");
    if (!key.startsWith(PREFIX) || !IMAGE_KEY.test(key)) throw new HttpError(400, "Not a library diagram.");
    await r2Delete(key);
    await logAdmin(admin, "diagram-delete", key);
    return { ok: true };
  },
};
