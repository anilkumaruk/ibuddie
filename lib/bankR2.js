import { AwsClient } from "aws4fetch";
import { createBankStore } from "./bankStore.js";

// The content bank's own Cloudflare R2 bucket (a separate account from the lesson-video R2 in
// lib/r2.js). Env: BANK_R2_ACCOUNT_ID, BANK_R2_ACCESS_KEY_ID, BANK_R2_SECRET_ACCESS_KEY,
// BANK_R2_BUCKET. Reads are cached in memory for a short while and revalidated with ETags.

const CACHE_MS = 30000;
const cache = new Map(); // key → { text, etag, at }

export const bankR2Configured = () =>
  Boolean(process.env.BANK_R2_ACCOUNT_ID && process.env.BANK_R2_ACCESS_KEY_ID && process.env.BANK_R2_SECRET_ACCESS_KEY && process.env.BANK_R2_BUCKET);

let conn = null;
function config() {
  if (!bankR2Configured()) throw Object.assign(new Error("Content bank storage isn't configured (BANK_R2_* env vars)"), { status: 503 });
  if (!conn) {
    const { BANK_R2_ACCOUNT_ID, BANK_R2_ACCESS_KEY_ID, BANK_R2_SECRET_ACCESS_KEY, BANK_R2_BUCKET } = process.env;
    conn = {
      client: new AwsClient({ accessKeyId: BANK_R2_ACCESS_KEY_ID, secretAccessKey: BANK_R2_SECRET_ACCESS_KEY, service: "s3", region: "auto" }),
      base: `https://${BANK_R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${BANK_R2_BUCKET}`,
    };
  }
  return conn;
}
const url = (key) => `${config().base}/${key.split("/").map(encodeURIComponent).join("/")}`;
const fail = (what, res) => Object.assign(new Error(`Bank storage ${what} failed (${res.status})`), { status: 502 });

export const r2Blob = {
  async get(key, { fresh = false } = {}) {
    const hit = cache.get(key);
    if (hit && !fresh && Date.now() - hit.at < CACHE_MS) return hit.text == null ? null : hit;
    const headers = hit?.etag ? { "If-None-Match": hit.etag } : {};
    const res = await config().client.fetch(url(key), { method: "GET", headers });
    if (res.status === 304 && hit) {
      hit.at = Date.now();
      return hit;
    }
    if (res.status === 404) {
      cache.set(key, { text: null, etag: null, at: Date.now() });
      return null;
    }
    if (!res.ok) throw fail("read", res);
    const entry = { text: await res.text(), etag: res.headers.get("etag"), at: Date.now() };
    cache.set(key, entry);
    return entry;
  },
  async put(key, text, { ifMatch, ifNoneMatch } = {}) {
    const headers = { "Content-Type": "application/json" };
    if (ifMatch) headers["If-Match"] = ifMatch;
    if (ifNoneMatch) headers["If-None-Match"] = ifNoneMatch;
    const res = await config().client.fetch(url(key), { method: "PUT", body: text, headers });
    if (res.status === 412) return false;
    if (!res.ok) throw fail("write", res);
    cache.set(key, { text, etag: res.headers.get("etag"), at: Date.now() });
    return true;
  },
};

export const bankStore = createBankStore(r2Blob);
