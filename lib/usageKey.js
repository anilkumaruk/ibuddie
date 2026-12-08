// Server-to-server proof for cost logging: the edge AI functions send
// sha256(USAGE_KEY_PREFIX + ANTHROPIC_API_KEY) in USAGE_KEY_HEADER, which the browser can't
// produce, so students can't add to (or fake) the AI cost numbers. Node only (crypto).
import crypto from "crypto";
import { USAGE_KEY_PREFIX } from "./guestQuota.js";

export function usageKeyValid(header, secret = process.env.ANTHROPIC_API_KEY) {
  if (!secret || typeof header !== "string") return false;
  const expected = crypto.createHash("sha256").update(`${USAGE_KEY_PREFIX}${secret}`).digest();
  const given = Buffer.from(header, "hex");
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}
