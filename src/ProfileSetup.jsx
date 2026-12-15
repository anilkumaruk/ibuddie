import { useState } from "react";
import { updateProfile } from "firebase/auth";
import { auth } from "./Login.jsx";
import { T } from "./theme.js";
import { cleanName } from "../lib/userName.js";

// Asked once after sign-up (and once for older accounts that never set it): name if we don't
// have one, PUC year, exam and college. Saved on users/{uid}.profile so every device gets it.
export default function ProfileSetup({ name, exams, initial, onSave }) {
  const [studentName, setStudentName] = useState(name || "");
  const [pucYear, setPucYear] = useState(initial.pucYear || "2nd");
  const [exam, setExam] = useState(initial.exam || exams[0]);
  const [college, setCollege] = useState(initial.college || "");
  const [busy, setBusy] = useState(false);
  const askName = !name;
  const cleaned = cleanName(studentName);
  const ready = (!askName || cleaned) && pucYear && exam;

  async function save() {
    if (!ready || busy) return;
    setBusy(true);
    let newName = null;
    if (askName && cleaned && auth.currentUser) {
      try {
        await updateProfile(auth.currentUser, { displayName: cleaned });
        newName = cleaned;
      } catch (e) {
        console.error("Name update failed:", e);
      }
    }
    await onSave({ pucYear, exam, college: college.trim().slice(0, 80) }, newName);
    setBusy(false);
  }

  const pill = (on) => ({
    flex: 1, padding: "10px 0", borderRadius: 10, fontSize: 13.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit",
    border: `1px solid ${on ? T.ink : T.rule2}`, background: on ? T.ink : T.card, color: on ? T.paper : T.ink,
  });
  const label = { fontSize: 12.5, fontWeight: 600, color: T.ink2, margin: "14px 0 6px", display: "block" };
  const input = { width: "100%", boxSizing: "border-box", padding: "11px 13px", borderRadius: 10, border: `1px solid ${T.rule2}`, background: T.card, fontSize: 14, outline: "none", fontFamily: "inherit", color: T.ink };

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 1500, background: "rgba(20,16,10,0.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div role="dialog" aria-modal="true" aria-label="Set up your profile" style={{ width: 400, maxWidth: "100%", maxHeight: "calc(100dvh - 32px)", overflowY: "auto", boxSizing: "border-box", background: T.paper, borderRadius: 18, padding: 24, boxShadow: "0 16px 48px rgba(20,16,10,0.3)" }}>
        <div style={{ fontSize: 20, fontWeight: 700, color: T.ink, letterSpacing: "-0.01em" }}>
          {name ? `Welcome, ${name.split(/\s+/)[0]}!` : "Welcome to iBuddie!"}
        </div>
        <div style={{ fontSize: 13, color: T.ink3, marginTop: 4 }}>Tell us a little so iBuddie fits your class and exam.</div>

        {askName && (
          <>
            <label style={label}>Your name</label>
            <input value={studentName} onChange={(e) => setStudentName(e.target.value)} placeholder="Your name" autoComplete="name" style={input} />
          </>
        )}

        <label style={label}>Class</label>
        <div style={{ display: "flex", gap: 8 }}>
          {["1st", "2nd"].map((y) => (
            <button key={y} onClick={() => setPucYear(y)} style={pill(pucYear === y)}>{y} PUC</button>
          ))}
        </div>

        <label style={label}>Preparing for</label>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {exams.map((x) => (
            <button key={x} onClick={() => setExam(x)} style={{ ...pill(exam === x), flex: "1 1 70px" }}>{x}</button>
          ))}
        </div>

        <label style={label}>College <span style={{ fontWeight: 400, color: T.ink3 }}>(optional)</span></label>
        <input value={college} onChange={(e) => setCollege(e.target.value)} placeholder="Your PU college name" maxLength={80} style={input} />

        <button
          onClick={save}
          disabled={!ready || busy}
          style={{ width: "100%", marginTop: 20, padding: "12px 0", borderRadius: 12, border: "none", background: ready ? T.ink : T.rule2, color: T.paper, fontSize: 14.5, fontWeight: 600, cursor: ready && !busy ? "pointer" : "default", fontFamily: "inherit" }}
        >
          {busy ? "Saving…" : "Start learning"}
        </button>
      </div>
    </div>
  );
}
