import { useCallback, useEffect, useRef, useState } from "react";
import { Target, X, Loader2, Pin } from "lucide-react";
import { callCollege } from "../collegeApi.js";
import { T } from "../theme.js";
import { Button } from "../ui/kit.jsx";
import { confetti } from "../ui/fx.jsx";
import { AWAY_REASON_AFTER_MS, BEAT_EVERY_MS, REASON_MIN, REASON_MAX, describeHours, fmtDuration, scheduledWindow } from "../../lib/focus.js";

// Focus mode for class students (lib/focus.js has the rules, api/_routes/college.js stores it).
// Study hours set by the teacher start a session by themselves when the app is open; students
// can also start one from My College. While a session runs we note every time the student
// leaves iBuddie. Back after more than 30 s, they must say why before carrying on.
// The phone itself can't be locked from a web app; Android's screen pinning can, so we show how.

// The pill slides up and its green dot pulses (still for "Reduce motion").
const FOCUS_CSS = `
@keyframes ibFocusDot { 0%, 100% { box-shadow: 0 0 0 0 rgba(59,193,122,.7); } 50% { box-shadow: 0 0 0 6px rgba(59,193,122,0); } }
@keyframes ibPillIn { from { opacity: 0; transform: translate(-50%, 20px); } to { opacity: 1; transform: translate(-50%, 0); } }
.ib-focus-pill { animation: ibPillIn .4s cubic-bezier(.3,1.3,.4,1) backwards; }
.ib-focus-dot { animation: ibFocusDot 1.6s ease-out infinite; }
@media (prefers-reduced-motion: reduce) { .ib-focus-pill, .ib-focus-dot { animation: none; } }`;

const LEFT_KEY = "ibuddie-focus-left"; // { sessionId, leftAt } — survives the app being closed
const PIN_TIP_KEY = "ibuddie-focus-pin-tip";
export const FOCUS_START_EVENT = "ibuddie-focus-start"; // detail: { minutes }
export const FOCUS_STATE_EVENT = "ibuddie-focus-state"; // detail: { active, focusHours, inClass }

let lastState = null; // so My College can show the right card even if it opens later
const readLeft = () => { try { return JSON.parse(localStorage.getItem(LEFT_KEY) || "null"); } catch { return null; } };
const writeLeft = (v) => { try { v ? localStorage.setItem(LEFT_KEY, JSON.stringify(v)) : localStorage.removeItem(LEFT_KEY); } catch { /* private mode */ } };

const clock = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
};

function Overlay({ children, onClose }) {
  return (
    <div className="ib-backdrop" style={{ position: "fixed", inset: 0, zIndex: 90, background: "rgba(20,15,10,0.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onClick={onClose}>
      <div className="ib-pop" onClick={(e) => e.stopPropagation()} style={{ background: T.card, borderRadius: 20, padding: 22, width: "min(420px, 100%)", boxShadow: "0 24px 60px rgba(0,0,0,0.3)" }}>
        {children}
      </div>
    </div>
  );
}

function ReasonBox({ value, onChange, placeholder }) {
  return (
    <textarea
      value={value}
      onChange={(e) => onChange(e.target.value.slice(0, REASON_MAX))}
      placeholder={placeholder}
      rows={3}
      autoFocus
      style={{ width: "100%", boxSizing: "border-box", borderRadius: 12, border: `1px solid ${T.rule2}`, background: "#fff", padding: "10px 12px", fontSize: 14.5, fontFamily: "inherit", color: T.ink, resize: "none", marginBottom: 12 }}
    />
  );
}

function PinTip({ onClose }) {
  return (
    <div style={{ background: T.goldSoft, borderRadius: 12, padding: "10px 12px", fontSize: 12.5, lineHeight: "18px", color: T.ink2, marginTop: 12, display: "flex", gap: 8 }}>
      <Pin size={15} color={T.goldDark} style={{ flexShrink: 0, marginTop: 1 }} />
      <span style={{ flex: 1 }}>
        <b>Lock your phone to iBuddie (Android):</b> Settings → Security → <b>App pinning</b> → on. Then open Recent apps, tap the iBuddie icon at the top and choose <b>Pin</b>. Other apps stay closed until you unpin.
      </span>
      <button onClick={onClose} aria-label="Hide tip" style={{ border: "none", background: "transparent", cursor: "pointer", padding: 0, height: 18 }}><X size={14} color={T.ink3} /></button>
    </div>
  );
}

export default function FocusMode({ enabled }) {
  const [status, setStatus] = useState(null); // focusStatus answer
  const [session, setSession] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [away, setAway] = useState(null); // { leftAt, backAt } waiting for a reason
  const [reason, setReason] = useState("");
  const [sheet, setSheet] = useState(false); // details / end session
  const [ending, setEnding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pinTip, setPinTip] = useState(() => { try { return !localStorage.getItem(PIN_TIP_KEY); } catch { return false; } });
  const sessionRef = useRef(null);
  sessionRef.current = session;

  const running = session && !session.endedAt && now < session.plannedEnd;

  // Tell My College what's going on (it shows the Start card).
  useEffect(() => {
    lastState = { inClass: Boolean(status?.inClass), focusHours: status?.focusHours || null, active: running ? session : null, error };
    window.dispatchEvent(new CustomEvent(FOCUS_STATE_EVENT, { detail: lastState }));
  }, [status, session, running, error]);

  const start = useCallback(async (payload) => {
    setBusy(true); setError("");
    try {
      const res = await callCollege("focusStart", payload);
      setSession(res.session);
      setSheet(true);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }, []);

  // On app open: is this student in a class, and is a session due or running?
  const load = useCallback(async () => {
    try {
      const st = await callCollege("focusStatus");
      setStatus(st);
      if (!st.inClass) return;
      if (st.active) setSession(st.active);
      // Study hours take over from a session the student started themselves.
      if (st.window && !st.scheduledDone && st.active?.kind !== "scheduled") {
        const res = await callCollege("focusStart", { kind: "scheduled" });
        setSession(res.session);
        setSheet(true);
      }
    } catch { /* not signed in properly, offline: no focus mode this time */ }
  }, []);
  useEffect(() => { if (enabled) load(); }, [enabled, load]);

  // Study hours beginning while the app is already open.
  useEffect(() => {
    if (!status?.inClass || !status.focusHours) return undefined;
    const id = setInterval(() => {
      const s = sessionRef.current;
      const busyNow = s && !s.endedAt && Date.now() < s.plannedEnd && s.kind === "scheduled";
      if (!busyNow && !status.scheduledDone && document.visibilityState === "visible" && scheduledWindow(status.focusHours, Date.now())) load();
    }, 60000);
    return () => clearInterval(id);
  }, [status, load]);

  // Start from My College.
  useEffect(() => {
    const onStart = (e) => start({ kind: "self", minutes: e.detail?.minutes });
    window.addEventListener(FOCUS_START_EVENT, onStart);
    return () => window.removeEventListener(FOCUS_START_EVENT, onStart);
  }, [start]);

  // Ticking clock while a session runs; celebrate the end.
  useEffect(() => {
    if (!session || session.endedAt) return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [session]);
  // Report a trip away. Short ones go straight in; long ones wait for a reason.
  const report = useCallback(async (left, backAt) => {
    const s = sessionRef.current;
    if (!s || left.sessionId !== s.id) { writeLeft(null); return; }
    const ms = backAt - left.leftAt;
    if (ms > AWAY_REASON_AFTER_MS) {
      setAway({ leftAt: left.leftAt, backAt });
      setReason("");
      return;
    }
    writeLeft(null);
    callCollege("focusAway", { sessionId: s.id, leftAt: left.leftAt, backAt }).catch(() => {});
    setSession((cur) => (cur ? { ...cur, awayCount: cur.awayCount + 1, awayMs: cur.awayMs + ms } : cur));
  }, []);

  const finished = session && !session.endedAt && now >= session.plannedEnd;
  useEffect(() => {
    if (!finished) return;
    const pending = readLeft(); // came back just as the time ran out
    if (pending) report(pending, Date.now());
    else confetti({ count: 140 }); // stayed till the end
    setSheet(false);
    setSession((s) => (s ? { ...s, endedAt: s.plannedEnd, celebrated: true } : s));
  }, [finished]); // eslint-disable-line react-hooks/exhaustive-deps

  // Leaving and coming back. A note in storage covers the app being closed in between.
  useEffect(() => {
    if (!running) return undefined;
    const pending = readLeft();
    if (pending && pending.sessionId === session.id && !away) report(pending, Date.now());
    const onHide = () => {
      if (document.visibilityState === "hidden" && !readLeft()) writeLeft({ sessionId: sessionRef.current?.id, leftAt: Date.now() });
    };
    const onShow = () => {
      if (document.visibilityState !== "visible") return;
      const left = readLeft();
      if (left) report(left, Date.now());
    };
    document.addEventListener("visibilitychange", onHide);
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("pagehide", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("pagehide", onHide);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, session?.id]);

  // "Still here" ping, so the teacher can tell an open app from a closed one.
  useEffect(() => {
    if (!running) return undefined;
    const id = setInterval(() => {
      if (document.visibilityState === "visible") callCollege("focusBeat", { sessionId: sessionRef.current?.id }).catch(() => {});
    }, BEAT_EVERY_MS);
    return () => clearInterval(id);
  }, [running]);

  async function sendReason() {
    setBusy(true); setError("");
    try {
      await callCollege("focusAway", { sessionId: session.id, leftAt: away.leftAt, backAt: away.backAt, reason });
      writeLeft(null);
      setSession((cur) => ({ ...cur, awayCount: cur.awayCount + 1, awayMs: cur.awayMs + (away.backAt - away.leftAt) }));
      setAway(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function endSession() {
    setBusy(true); setError("");
    try {
      await callCollege("focusEnd", { sessionId: session.id, reason });
      setSession((cur) => ({ ...cur, endedAt: Date.now() }));
      setEnding(false); setSheet(false); setReason("");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const hidePinTip = () => { setPinTip(false); try { localStorage.setItem(PIN_TIP_KEY, "1"); } catch { /* private mode */ } };

  if (!enabled || !status?.inClass) return null;

  // Must answer before carrying on: no close button, no tapping outside.
  if (away) {
    const mins = fmtDuration(away.backAt - away.leftAt);
    return (
      <Overlay>
        <div style={{ fontSize: 34, marginBottom: 4 }}>👀</div>
        <div style={{ fontSize: 18, fontWeight: 800, color: T.ink, marginBottom: 4 }}>You left iBuddie for {mins}</div>
        <div style={{ fontSize: 13.5, color: T.ink2, lineHeight: "20px", marginBottom: 14 }}>
          You're in focus mode{status.teacherName ? ` for ${status.teacherName}` : ""}. Tell your teacher why you left, then carry on studying.
        </div>
        <ReasonBox value={reason} onChange={setReason} placeholder="e.g. Mom called me, checked a doubt in my textbook…" />
        {error && <div role="alert" style={{ color: T.red, fontSize: 13, marginBottom: 10 }}>{error}</div>}
        <Button full disabled={busy || reason.trim().length < REASON_MIN} onClick={sendReason}>
          {busy ? <Loader2 size={15} style={{ animation: "spin 1s linear infinite" }} /> : null} Send to teacher and continue
        </Button>
      </Overlay>
    );
  }

  if (!running) return null;
  const left = session.plannedEnd - now;
  const early = left > 60000;

  return (
    <>
      <style>{FOCUS_CSS}</style>
      <button
        className="ib-focus-pill"
        onClick={() => { setSheet(true); setEnding(false); setError(""); }}
        aria-label="Focus mode"
        style={{ position: "fixed", zIndex: 45, left: "50%", transform: "translateX(-50%)", bottom: "calc(76px + env(safe-area-inset-bottom))", display: "flex", alignItems: "center", gap: 8, padding: "8px 14px", borderRadius: 999, border: "none", background: T.ink, color: "#fff", fontSize: 13, fontWeight: 700, fontFamily: "inherit", cursor: "pointer", boxShadow: "0 8px 24px rgba(0,0,0,0.25)" }}
      >
        <span className="ib-focus-dot" style={{ width: 8, height: 8, borderRadius: "50%", background: "#3BC17A" }} />
        <Target size={14} color={T.brand.gold} /> Focus · {clock(left)}
        {session.awayCount > 0 && <span style={{ fontSize: 11.5, fontWeight: 600, color: "#D9C9AE" }}>· left {session.awayCount}×</span>}
      </button>

      {sheet && (
        <Overlay onClose={() => setSheet(false)}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
            <span style={{ width: 40, height: 40, borderRadius: 12, background: T.ink, display: "flex", alignItems: "center", justifyContent: "center" }}><Target size={20} color={T.brand.gold} /></span>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 17, fontWeight: 800, color: T.ink }}>Focus mode is on</div>
              <div style={{ fontSize: 12.5, color: T.ink3 }}>{session.kind === "scheduled" && status.focusHours ? `Study hours · ${describeHours(status.focusHours)}` : "Your own focus session"}</div>
            </div>
            <button onClick={() => setSheet(false)} aria-label="Close" style={{ border: "none", background: "transparent", cursor: "pointer" }}><X size={18} color={T.ink3} /></button>
          </div>
          <div style={{ display: "flex", gap: 8, margin: "12px 0" }}>
            {[[clock(left), "left"], [String(session.awayCount), "times left app"], [fmtDuration(session.awayMs), "away"]].map(([v, l]) => (
              <div key={l} style={{ flex: 1, background: T.paper, borderRadius: 12, padding: "10px 8px", textAlign: "center" }}>
                <div style={{ fontSize: 18, fontWeight: 800, color: T.ink }}>{v}</div>
                <div style={{ fontSize: 11, color: T.ink3 }}>{l}</div>
              </div>
            ))}
          </div>
          <div style={{ fontSize: 13, color: T.ink2, lineHeight: "19px" }}>
            Stay in iBuddie until the timer ends. Your teacher sees each time you leave the app. If you're away for more than 30 seconds you'll be asked why.
          </div>
          {pinTip && <PinTip onClose={hidePinTip} />}
          {ending ? (
            <div style={{ marginTop: 14 }}>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: T.ink, marginBottom: 6 }}>Why are you stopping early?</div>
              <ReasonBox value={reason} onChange={setReason} placeholder="Your teacher will see this." />
              {error && <div role="alert" style={{ color: T.red, fontSize: 13, marginBottom: 10 }}>{error}</div>}
              <div style={{ display: "flex", gap: 8 }}>
                <Button variant="ghost" onClick={() => setEnding(false)}>Keep studying</Button>
                <Button disabled={busy || reason.trim().length < REASON_MIN} onClick={endSession}>{busy ? <Loader2 size={15} style={{ animation: "spin 1s linear infinite" }} /> : null} Stop focus</Button>
              </div>
            </div>
          ) : (
            <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
              <Button full onClick={() => setSheet(false)}>Keep studying</Button>
              <Button variant="ghost" onClick={() => (early ? setEnding(true) : endSession())}>Stop</Button>
            </div>
          )}
        </Overlay>
      )}
    </>
  );
}

// My College card: study hours, and starting a session yourself.
export function FocusCard() {
  const [state, setState] = useState(lastState);
  const [minutes, setMinutes] = useState(45);
  useEffect(() => {
    const on = (e) => setState(e.detail);
    window.addEventListener(FOCUS_STATE_EVENT, on);
    return () => window.removeEventListener(FOCUS_STATE_EVENT, on);
  }, []);
  if (!state?.inClass) return null;
  return (
    <div style={{ background: T.ink, color: T.paper, borderRadius: 16, padding: 16 }} className="ib-hero">
      <div style={{ display: "flex", alignItems: "center", gap: 8, fontFamily: T.font.mono, fontSize: 11, fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", color: T.gold, marginBottom: 6 }}>
        <Target size={13} /> Focus mode
      </div>
      <div style={{ fontSize: 13.5, lineHeight: "20px", color: "rgba(242,239,231,0.85)", marginBottom: 12 }}>
        {state.focusHours ? <>Study hours: <b>{describeHours(state.focusHours)}</b>. Focus mode starts by itself then. </> : null}
        Stay in iBuddie while it's on; your teacher sees when you leave and why.
      </div>
      {state.error && !state.active && <div role="alert" style={{ fontSize: 13, color: "#FFB4A2", marginBottom: 8 }}>{state.error}</div>}
      {state.active ? (
        <div style={{ fontSize: 13.5, fontWeight: 700, color: "#3BC17A" }}>● A focus session is running.</div>
      ) : (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          {[25, 45, 60, 90, 120].map((m) => (
            <button key={m} onClick={() => setMinutes(m)} style={{ padding: "7px 11px", borderRadius: 999, border: `1px solid ${minutes === m ? T.gold : "rgba(242,239,231,0.25)"}`, background: minutes === m ? `${T.gold}33` : "transparent", color: T.paper, fontSize: 12.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
              {m < 60 ? `${m} min` : `${m / 60} hr${m > 60 ? "s" : ""}`}
            </button>
          ))}
          <button className="ib-shine" onClick={() => window.dispatchEvent(new CustomEvent(FOCUS_START_EVENT, { detail: { minutes } }))} style={{ marginLeft: "auto", padding: "9px 16px", borderRadius: 12, border: "none", background: T.gold, color: "#fff", fontSize: 13.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>
            Start focus
          </button>
        </div>
      )}
    </div>
  );
}
