import { useEffect, useRef, useState } from "react";
import { Swords, Play, Eye, SkipForward, Square, X, Users, Clock } from "lucide-react";
import { T } from "../theme.js";
import { TEXT, MUTED, BORDER, input, panel, sectionTitle, fmtDate } from "../college/theme.js";
import { Button, Field, ErrorNote } from "../college/ui.jsx";
import { callBattle, serverTime, useLiveBattle, useTicker } from "./battleApi.js";
import { TopFive, Podium } from "./Board.jsx";
import { BATTLE_EXAMS, BATTLE_SUBJECTS, CLASS_COUNTS, CLASS_SECONDS } from "../../lib/battle.js";
import "./battle.css";

// Classroom battles in the staff portal (ClassDetail): set one up, then run it full screen on
// the projector. Students join from the app with the code; everyone gets each question at the
// same moment and the teacher moves the class on.

const LETTERS = ["A", "B", "C", "D"];

export default function BattlePanel({ cls }) {
  const exam = BATTLE_EXAMS[cls.exam] || "Boards";
  const subjects = BATTLE_SUBJECTS[exam];
  const [subject, setSubject] = useState(subjects[0]);
  const [count, setCount] = useState(10);
  const [seconds, setSeconds] = useState(20);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [list, setList] = useState([]);
  const [hosting, setHosting] = useState(() => sessionStorage.getItem(`ib-host-${cls.id}`) || null);

  const load = () => callBattle("classList", { classId: cls.id }).then((r) => setList(r.battles || [])).catch(() => {});
  useEffect(() => { load(); }, [cls.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const host = (id) => { sessionStorage.setItem(`ib-host-${cls.id}`, id); setHosting(id); };
  const close = () => { sessionStorage.removeItem(`ib-host-${cls.id}`); setHosting(null); load(); };

  const create = async () => {
    setBusy(true); setError("");
    try { const r = await callBattle("classCreate", { classId: cls.id, subject, count, seconds }); host(r.id); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };

  return (
    <div style={panel}>
      <div style={{ ...sectionTitle, display: "flex", alignItems: "center", gap: 8 }}><Swords size={16} /> Classroom battle</div>
      <div style={{ fontSize: 12.5, color: MUTED, marginBottom: 12 }}>A live quiz for the whole class. Put it on the projector; students join from iBuddie → Practice → Battles with the code.</div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
        <Field label="Subject">
          <select value={subject} onChange={(e) => setSubject(e.target.value)} style={{ ...input, width: "auto" }}>
            {subjects.map((s) => <option key={s}>{s}</option>)}
          </select>
        </Field>
        <Field label="Questions">
          <select value={count} onChange={(e) => setCount(Number(e.target.value))} style={{ ...input, width: "auto" }}>
            {CLASS_COUNTS.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </Field>
        <Field label="Seconds each">
          <select value={seconds} onChange={(e) => setSeconds(Number(e.target.value))} style={{ ...input, width: "auto" }}>
            {CLASS_SECONDS.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </Field>
        <div style={{ marginBottom: 12 }}><Button onClick={create} disabled={busy}><Play size={13} /> {busy ? "Picking questions…" : "Start a battle"}</Button></div>
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
      {list.length > 0 && (
        <div style={{ marginTop: 6 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: MUTED, marginBottom: 6 }}>RECENT BATTLES</div>
          {list.map((b) => (
            <div key={b.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderTop: `1px solid ${BORDER}`, fontSize: 13, color: TEXT }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>{b.subject} · {b.n} questions</div>
                <div style={{ fontSize: 11.5, color: MUTED }}>
                  {fmtDate(b.createdAt)} · {b.players} played{b.top?.length ? ` · Winner: ${b.top[0].name} (${b.top[0].score})` : ""}
                </div>
              </div>
              {b.status !== "done" && b.status !== "cancelled" && <Button small variant="secondary" onClick={() => host(b.id)}>Open</Button>}
            </div>
          ))}
        </div>
      )}
      {hosting && <HostScreen id={hosting} onClose={close} />}
    </div>
  );
}

function HostScreen({ id, onClose }) {
  const { battle, error } = useLiveBattle(id);
  const [status, setStatus] = useState({ answered: 0, joined: 0 });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const revealing = useRef(-1);
  useTicker(200);

  const cur = battle?.current || { index: -1, state: "lobby" };
  const joined = Object.keys(battle?.players || {}).length;
  const asking = battle && battle.status !== "done" && cur.state === "question";

  // While a question is open, count answers every 2 s.
  useEffect(() => {
    if (!asking) return undefined;
    let stop = false;
    let t;
    const tick = async () => {
      try { const r = await callBattle("classStatus", { id }); if (!stop) setStatus(r); } catch { /* next tick */ }
      if (!stop) t = setTimeout(tick, 2000);
    };
    tick();
    return () => { stop = true; clearTimeout(t); };
  }, [asking, cur.index, id]);

  const act = async (action) => {
    setBusy(true); setErr("");
    try { await callBattle(action, { id }); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };

  // Time up, or everyone has answered → show the answer.
  const left = asking ? battle.sec * 1000 - (serverTime() - cur.startAt) : 0;
  const allIn = asking && joined > 0 && status.answered >= joined;
  useEffect(() => {
    if (!asking || revealing.current === cur.index) return;
    if (left <= -1500 || allIn) { revealing.current = cur.index; act("classReveal"); }
  });

  // Escape closes; the battle carries on and can be reopened from Recent battles.
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const shell = (children) => (
    <div style={{ position: "fixed", inset: 0, zIndex: 200, background: `radial-gradient(circle at 30% 0%, ${T.brand.maroonBright}, ${T.brand.maroonDeep} 70%)`, color: T.brand.cream, overflowY: "auto", display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 22px" }}>
        <Swords size={20} color={T.brand.gold} />
        <div style={{ flex: 1, fontWeight: 700, fontSize: 15 }}>{battle ? `${battle.className} · ${battle.subject} battle` : "Classroom battle"}</div>
        {battle && battle.status !== "done" && <span style={{ fontSize: 13, opacity: 0.8, display: "flex", alignItems: "center", gap: 5 }}><Users size={14} /> {joined}</span>}
        <button onClick={onClose} aria-label="Close" style={{ background: "transparent", border: "none", color: T.brand.cream, cursor: "pointer", padding: 6 }}><X size={20} /></button>
      </div>
      <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "10px 24px 30px", gap: 18, textAlign: "center" }}>
        {children}
        {err && <div style={{ background: "#00000040", padding: "8px 14px", borderRadius: 10, fontSize: 14 }}>{err}</div>}
      </div>
    </div>
  );

  if (!battle) return shell(<div style={{ fontSize: 18 }}>{error || "Loading…"}</div>);

  const bigBtn = (onClick, icon, text, gold) => (
    <button onClick={onClick} disabled={busy} className="ib-btn3d" style={{ display: "inline-flex", alignItems: "center", gap: 8, height: 52, padding: "0 26px", borderRadius: 14, border: "none", fontSize: 17, fontWeight: 700, cursor: busy ? "default" : "pointer", background: gold ? T.brand.gold : T.brand.cream, color: T.brand.maroonDeep, opacity: busy ? 0.6 : 1 }}>
      {icon}{text}
    </button>
  );

  if (battle.status === "done" || cur.state === "ended") {
    return shell(
      <>
        <div style={{ fontSize: 15, opacity: 0.8 }}>Final results</div>
        <div style={{ fontFamily: T.font.display, fontWeight: 800, fontSize: 40 }}>{battle.board?.[0] ? `${battle.board[0].name} wins!` : "Battle over"}</div>
        <Podium board={battle.board || []} dark />
        <div style={{ width: "100%", maxWidth: 420 }}><TopFive board={battle.board || []} dark /></div>
        {bigBtn(onClose, null, "Close")}
      </>,
    );
  }

  if (cur.state === "lobby" || cur.index < 0) {
    const names = Object.values(battle.players || {}).map((p) => p.name);
    return shell(
      <>
        <div style={{ fontSize: 18, opacity: 0.9 }}>Open iBuddie → Practice → <b>Battles</b> and enter the code</div>
        <div className="ib-battle-code" style={{ fontFamily: T.font.mono, fontWeight: 800, fontSize: "min(16vw, 120px)", letterSpacing: "0.18em", background: T.brand.cream, color: T.brand.maroonDeep, borderRadius: 24, padding: "6px 28px" }}>{battle.code}</div>
        <div style={{ fontSize: 15, opacity: 0.8 }}>{battle.n} questions · {battle.sec} seconds each · {joined} joined</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "center", maxWidth: 900 }}>
          {names.map((n, k) => <span key={k} className="ib-row-in" style={{ background: "#FFFFFF1F", borderRadius: 999, padding: "6px 14px", fontSize: 14 }}>{n}</span>)}
        </div>
        {bigBtn(() => act("classNext"), <Play size={18} />, joined ? "Start" : "Waiting for students…", true)}
      </>,
    );
  }

  const i = cur.index;
  const q = battle.questions[i];
  const last = i + 1 >= battle.n;
  if (serverTime() < cur.startAt) {
    const s = Math.max(1, Math.ceil((cur.startAt - serverTime()) / 1000));
    return shell(<><div style={{ fontSize: 20, opacity: 0.85 }}>Question {i + 1} of {battle.n}</div><div key={s} className="ib-count-pop" style={{ fontFamily: T.font.display, fontWeight: 800, fontSize: 120 }}>{s}</div></>);
  }

  if (cur.state === "reveal") {
    const key = battle.reveal?.[i];
    const stats = battle.stats?.[i] || [0, 0, 0, 0];
    const total = Math.max(1, stats.reduce((a, b) => a + b, 0));
    return shell(
      <>
        <div style={{ fontSize: 15, opacity: 0.8 }}>Question {i + 1} of {battle.n}</div>
        <div style={{ fontSize: 24, fontWeight: 600, maxWidth: 1000, lineHeight: 1.35 }}>{q.question}</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8, width: "100%", maxWidth: 760 }}>
          {q.options.map((o, j) => (
            <div key={j} style={{ position: "relative", borderRadius: 12, overflow: "hidden", background: "#FFFFFF14", textAlign: "left", border: j === key ? `2px solid ${T.brand.gold}` : "2px solid transparent" }}>
              <div style={{ position: "absolute", inset: 0, width: `${(stats[j] / total) * 100}%`, background: j === key ? `${T.brand.gold}66` : "#FFFFFF1A", transition: "width .8s ease" }} />
              <div style={{ position: "relative", display: "flex", gap: 10, padding: "12px 16px", fontSize: 17 }}>
                <b>{LETTERS[j]}</b><span style={{ flex: 1 }}>{o}</span><b>{stats[j]}</b>
              </div>
            </div>
          ))}
        </div>
        <div style={{ width: "100%", maxWidth: 420 }}><TopFive board={battle.board || []} dark /></div>
        <div style={{ display: "flex", gap: 10 }}>
          {last ? bigBtn(() => act("classEnd"), <Square size={16} />, "Show final results", true) : bigBtn(() => act("classNext"), <SkipForward size={18} />, "Next question", true)}
          {!last && bigBtn(() => { if (window.confirm("End the battle now?")) act("classEnd"); }, null, "End")}
        </div>
      </>,
    );
  }

  const secs = Math.max(0, Math.ceil(left / 1000));
  return shell(
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 18, fontSize: 16 }}>
        <span style={{ opacity: 0.8 }}>Question {i + 1} of {battle.n}</span>
        <span style={{ display: "flex", alignItems: "center", gap: 6, fontFamily: T.font.mono, fontWeight: 800, fontSize: 30, color: secs <= 5 ? "#FF9C8A" : T.brand.gold }}><Clock size={22} />{secs}</span>
        <span style={{ opacity: 0.8 }}>{status.answered}/{joined} answered</span>
      </div>
      <div style={{ width: "100%", maxWidth: 760, height: 8, borderRadius: 8, background: "#FFFFFF22", overflow: "hidden" }}>
        <div style={{ height: "100%", width: `${Math.max(0, left / (battle.sec * 1000)) * 100}%`, background: T.brand.gold, transition: "width .2s linear" }} />
      </div>
      <div key={i} className="ib-q-enter" style={{ fontSize: 28, fontWeight: 600, maxWidth: 1000, lineHeight: 1.35 }}>{q.question}</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 10, width: "100%", maxWidth: 900 }}>
        {q.options.map((o, j) => (
          <div key={j} style={{ background: "#FFFFFF14", borderRadius: 14, padding: "16px 18px", fontSize: 19, textAlign: "left", display: "flex", gap: 12 }}>
            <b style={{ color: T.brand.gold }}>{LETTERS[j]}</b>{o}
          </div>
        ))}
      </div>
      {bigBtn(() => { revealing.current = i; act("classReveal"); }, <Eye size={18} />, "Show answer")}
    </>,
  );
}
