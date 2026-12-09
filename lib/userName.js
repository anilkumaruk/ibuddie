// The name the app greets a student by. Email and phone sign-ups have no name at first, and
// an email address or phone number must never be shown as one ("Hey, someone@gmail.com").
export const NAME_MAX = 40;

export function cleanName(raw) {
  const name = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!name) return "";
  if (name.includes("@")) return "";
  if (/^[+\d\s()-]+$/.test(name)) return "";
  return name.slice(0, NAME_MAX);
}
