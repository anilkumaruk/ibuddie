import { AwsClient } from "aws4fetch";

// Cloudflare R2 for edge functions (lib/storage.js also loads firebase-admin, which the edge
// runtime can't). Used for study diagrams: studyImages/<uid>/<random id>.png. Objects are
// private; the app reads them through short-lived presigned URLs.

function config() {
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME } = process.env;
  if (!R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_BUCKET_NAME) {
    throw Object.assign(new Error("R2 isn't configured"), { status: 503 });
  }
  return {
    client: new AwsClient({ accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY, service: "s3", region: "auto" }),
    base: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${R2_BUCKET_NAME}`,
  };
}

export async function r2Put(key, body, contentType) {
  const { client, base } = config();
  const res = await client.fetch(`${base}/${key}`, { method: "PUT", body, headers: { "Content-Type": contentType } });
  if (!res.ok) throw Object.assign(new Error(`R2 upload failed (${res.status})`), { status: 502 });
}

export async function r2SignedGet(key, expiresSeconds = 3600) {
  const { client, base } = config();
  const url = new URL(`${base}/${key}`);
  url.searchParams.set("X-Amz-Expires", String(expiresSeconds));
  return (await client.sign(url, { method: "GET", aws: { signQuery: true } })).url;
}

// Every object under `prefix` (account deletion). Returns how many were deleted.
export async function r2DeletePrefix(prefix) {
  const { client, base } = config();
  let deleted = 0;
  let token = "";
  for (let page = 0; page < 50; page++) {
    const url = new URL(base);
    url.searchParams.set("list-type", "2");
    url.searchParams.set("prefix", prefix);
    if (token) url.searchParams.set("continuation-token", token);
    const res = await client.fetch(url, { method: "GET" });
    if (!res.ok) throw Object.assign(new Error(`R2 list failed (${res.status})`), { status: 502 });
    const xml = await res.text();
    const keys = [...xml.matchAll(/<Key>([^<]+)<\/Key>/g)].map((m) => m[1].replace(/&amp;/g, "&"));
    for (const key of keys) {
      const d = await client.fetch(`${base}/${key.split("/").map(encodeURIComponent).join("/")}`, { method: "DELETE" });
      if (!d.ok && d.status !== 404) throw Object.assign(new Error(`R2 delete failed (${d.status})`), { status: 502 });
      deleted++;
    }
    const next = xml.match(/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/);
    if (!next) break;
    token = next[1].replace(/&amp;/g, "&");
  }
  return deleted;
}

const encodeKey = (key) => key.split("/").map(encodeURIComponent).join("/");

// true if the object exists.
export async function r2Exists(key) {
  const { client, base } = config();
  const res = await client.fetch(`${base}/${encodeKey(key)}`, { method: "HEAD" });
  if (res.status === 404) return false;
  if (!res.ok) throw Object.assign(new Error(`R2 head failed (${res.status})`), { status: 502 });
  return true;
}

export async function r2Delete(key) {
  const { client, base } = config();
  const res = await client.fetch(`${base}/${encodeKey(key)}`, { method: "DELETE" });
  if (!res.ok && res.status !== 404) throw Object.assign(new Error(`R2 delete failed (${res.status})`), { status: 502 });
}

// Up to `max` objects under `prefix`: [{ key, size, lastModified }].
export async function r2List(prefix, max = 1000) {
  const { client, base } = config();
  const out = [];
  let token = "";
  while (out.length < max) {
    const url = new URL(base);
    url.searchParams.set("list-type", "2");
    url.searchParams.set("prefix", prefix);
    if (token) url.searchParams.set("continuation-token", token);
    const res = await client.fetch(url, { method: "GET" });
    if (!res.ok) throw Object.assign(new Error(`R2 list failed (${res.status})`), { status: 502 });
    const xml = await res.text();
    for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      const get = (tag) => (m[1].match(new RegExp(`<${tag}>([^<]*)</${tag}>`)) || [])[1] || "";
      out.push({ key: get("Key").replace(/&amp;/g, "&"), size: Number(get("Size")) || 0, lastModified: Date.parse(get("LastModified")) || 0 });
    }
    const next = xml.match(/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/);
    if (!next) break;
    token = next[1].replace(/&amp;/g, "&");
  }
  return out.slice(0, max);
}
