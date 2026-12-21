import { useEffect, useRef, useState } from "react";
import { Swords, Users, Shuffle, KeyRound, Copy, Check, X, Trophy, Clock, Bot, Crown, LogIn } from "lucide-react";
import { T } from "../theme.js";
import { Button, Card, Chip, Segmented, Option, ProgressBar } from "../ui/kit.jsx";
import { confetti } from "../ui/fx.jsx";
import { auth } from "../Login.jsx";
import { callBattle, serverTime, useLiveBattle, useTicker } from "./battleApi.js";
import { TopFive, Podium } from "./Board.jsx";
import MonthBoard from "./MonthBoard.jsx";
import "./battle.css";
import { BATTLE_SUBJECTS, BOT_AFTER_MS, battleDeadline, questionStart, normalizeBattleCode } from "../../lib/battle.js";

// Quiz battles (api/_routes/battle.js): 1v1 with a friend by code, 1v1 with a random opponent
// (Buddie bot steps in if nobody's searching), and classroom battles a teacher runs from the
// staff portal — students join those with the code on the projector.

const LETTERS = ["A", "B", "C", "D"];
const EXAMS = Object.keys(BATTLE_SUBJECTS);
const label = { fontFamily: T.font.mono, fontSize: 11, fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", color: T.ink3 };
const big = { fontFamily: T.font.display, fontWeight: 700, letterSpacing: "-0.02em", color: T.ink };
const shareLink = (code) => `https://ai.ibuddie.in/battle?code=${code}`;

// A shared link (/battle?code=…) carries the code; it's dropped from the address bar once used.
const linkCode = () => (typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("code") || "");
const dropLinkCode = () => { if (window.location.search.includes("code=")) window.history.replaceState(null, "", window.location.pathname); };

export default function BattlePage({ exam: userExam, isGuest, onSignIn, onResult }) {
  const [initialCode] = useState(linkCode);
  const [battleId, setBattleId] = useState(() => sessionStorage.getItem("ib-battle") || null);
  const { battle, error: liveError } = useLiveBattle(battleId);

  const open = (id) => { sessionStorage.setItem("ib-battle", id); setBattleId(id); };
  const leave = () => { sessionStorage.removeItem("ib-battle"); setBattleId(null); };

  if (isGuest) {
    return (
      <Wrap>
        <Hero />
        <Card style={{ padding: 20, textAlign: "center" }}>
          <div style={{ fontSize: 14, color: T.ink2, marginBottom: 14 }}>Sign in to battle your friends and classmates.</div>
          <Button onClick={() => onSignIn?.()}><LogIn size={16} /> Sign in</Button>
        </Card>
      </Wrap>
    );
  }

  if (battleId && !battle) {
    return (
      <Wrap>
        <Card style={{ padding: 24, textAlign: "center", color: T.ink3 }}>
          {liveError ? <>{liveError}<div style={{ marginTop: 12 }}><Button variant="ghost" onClick={leave}>Back</Button></div></> : "Loading battle…"}
        </Card>
      </Wrap>
    );
  }

  if (battle) {
    const props = { battle, onLeave: leave, onResult };
    if (battle.mode === "class") return <ClassPlay {...props} />;
    if (battle.status === "cancelled") return <Ended text="This battle was cancelled." onLeave={leave} />;
    if (battle.status === "waiting") return battle.mode === "random" ? <Matching {...props} /> : <Lobby {...props} />;
    if (battle.status === "done") return <Result {...props} />;
    return <Duel {...props} />;
  }

  return <Home userExam={userExam} onOpen={open} initialCode={initialCode} onCodeUsed={dropLinkCode} />;
}

function Wrap({ children }) {
  return <div style={{ maxWidth: 620, margin: "0 auto", display: "flex", flexDirection: "column", gap: 12 }}>{children}</div>;
}

function Hero() {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 2 }}>
      <span style={{ width: 46, height: 46, borderRadius: 14, background: T.brand.maroon, display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>
        <Swords size={22} color={T.brand.gold} />
      </span>
      <div>
        <div style={{ ...big, fontSize: 22 }}>Battles</div>
        <div style={{ fontSize: 13, color: T.ink3 }}>10 quick questions, 15 seconds each. Right and fast wins.</div>
      </div>
    </div>
  );
}

function ErrorLine({ text }) {
  return text ? <div style={{ fontSize: 13, color: T.red, background: T.redSoft, borderRadius: 10, padding: "9px 12px" }}>{text}</div> : null;
}

// ---------------------------------------------------------------- start screen
function Home({ userExam, onOpen, initialCode, onCodeUsed }) {
  const [exam, setExam] = useState(EXAMS.includes(userExam) ? userExam : "NEET");
  const [subject, setSubject] = useState(BATTLE_SUBJECTS[EXAMS.includes(userExam) ? userExam : "NEET"][0]);
  const [quota, setQuota] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [code, setCode] = useState(initialCode || "");
  const autoJoined = useRef(false);

  useEffect(() => {
    callBattle("quota").then(setQuota).catch(() => {});
  }, []);

  const run = async (kind, action, payload) => {
    setBusy(kind); setError("");
    try {
      const r = await callBattle(action, payload);
      onOpen(r.id);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  };

  const join = (c = code) => {
    const clean = normalizeBattleCode(c);
    if (!clean) { setError("Check the code — it has 6 letters and numbers."); return; }
    onCodeUsed?.();
    run("join", "join", { code: clean });
  };

  // Opened from a shared link (/battle?code=…): join straight away.
  useEffect(() => {
    if (initialCode && !autoJoined.current && auth.currentUser) { autoJoined.current = true; join(initialCode); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCode]);

  const out = quota?.left === 0;
  const making = busy === "create" || busy === "find";

  return (
    <Wrap>
      <Hero />
      <Card style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={label}>Exam</div>
        <Segmented options={EXAMS} value={exam} onChange={(e) => { setExam(e); setSubject(BATTLE_SUBJECTS[e][0]); }} />
        <div style={label}>Subject</div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {BATTLE_SUBJECTS[exam].map((s) => <Chip key={s} variant={s === subject ? "on" : undefined} onClick={() => setSubject(s)}>{s}</Chip>)}
        </div>
        {quota && quota.left != null && (
          <div style={{ fontSize: 12.5, color: out ? T.red : T.ink3 }}>
            {out ? "You've used today's 3 free battles. Upgrade for unlimited battles, or come back tomorrow." : `${quota.left} of ${quota.limit} free battles left today`}
          </div>
        )}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <Button disabled={out || !!busy} onClick={() => run("create", "create", { exam, subject })}>
            <Users size={16} /> {busy === "create" ? "Setting up…" : "Challenge a friend"}
          </Button>
          <Button variant="gold" disabled={out || !!busy} onClick={() => run("find", "find", { exam, subject })}>
            <Shuffle size={16} /> {busy === "find" ? "Setting up…" : "Find an opponent"}
          </Button>
        </div>
        {making && <div style={{ fontSize: 12.5, color: T.ink3 }}>Picking 10 questions…</div>}
      </Card>

      <Card style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={label}>Got a code?</div>
        <div style={{ fontSize: 13, color: T.ink2 }}>Join a friend's battle or your class battle.</div>
        <div style={{ display: "flex", gap: 8 }}>
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 8))}
            onKeyDown={(e) => e.key === "Enter" && join()}
            placeholder="ABC234"
            aria-label="Battle code"
            autoCapitalize="characters"
            style={{ flex: 1, minWidth: 0, height: 44, borderRadius: 12, border: `1px solid ${T.rule2}`, background: T.card, padding: "0 14px", fontFamily: T.font.mono, fontSize: 18, letterSpacing: "0.2em", color: T.ink, outline: "none" }}
          />
          <Button variant="ghost" disabled={!!busy} onClick={() => join()}><KeyRound size={16} /> {busy === "join" ? "Joining…" : "Join"}</Button>
        </div>
      </Card>
      <ErrorLine text={error} />
      <MonthBoard />
    </Wrap>
  );
}

// ---------------------------------------------------------------- waiting rooms
function Lobby({ battle, onLeave }) {
  const [copied, setCopied] = useState(false);
  const link = shareLink(battle.code);
  const msg = `Battle me on iBuddie! ${battle.exam} ${battle.subject}, 10 questions. Code ${battle.code}: ${link}`;
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* no clipboard */ }
  };
  const cancel = async () => { try { await callBattle("cancel", { id: battle.id }); } catch { /* already gone */ } onLeave(); };
  return (
    <Wrap>
      <Card style={{ padding: 22, textAlign: "center", display: "flex", flexDirection: "column", gap: 12, alignItems: "center" }}>
        <div style={label}>{battle.exam} · {battle.subject}</div>
        <div style={{ fontSize: 14, color: T.ink2 }}>Send this code to a friend</div>
        <div className="ib-battle-code" style={{ ...big, fontFamily: T.font.mono, fontSize: 40, letterSpacing: "0.22em", padding: "8px 18px", borderRadius: 16, background: T.goldSoft, color: T.goldDark }}>{battle.code}</div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
          <Button variant="gold" onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank", "noopener")}>Share on WhatsApp</Button>
          <Button variant="ghost" onClick={copy}>{copied ? <><Check size={16} /> Copied</> : <><Copy size={16} /> Copy link</>}</Button>
        </div>
        <Pulse text="Waiting for your friend to join…" />
        <Button variant="ghost" onClick={cancel} style={{ height: 38 }}><X size={15} /> Cancel</Button>
      </Card>
    </Wrap>
  );
}

function Pulse({ text }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: T.ink3 }}>
      <span className="ib-battle-pulse" style={{ width: 9, height: 9, borderRadius: 9, background: T.gold }} />{text}
    </div>
  );
}

function Matching({ battle, onLeave }) {
  const [note, setNote] = useState("");
  useEffect(() => {
    let stop = false;
    let timer;
    const tryBot = async () => {
      if (stop) return;
      try { await callBattle("bot", { id: battle.id }); } catch (e) {
        if (!stop) { setNote(e.message); timer = setTimeout(tryBot, 2000); }
      }
    };
    const wait = Math.max(0, battle.createdAt + BOT_AFTER_MS - serverTime());
    timer = setTimeout(tryBot, wait);
    return () => { stop = true; clearTimeout(timer); };
  }, [battle.id, battle.createdAt]);
  const cancel = async () => { try { await callBattle("cancel", { id: battle.id }); } catch { /* already started */ } onLeave(); };
  return (
    <Wrap>
      <Card style={{ padding: 26, textAlign: "center", display: "flex", flexDirection: "column", gap: 14, alignItems: "center" }}>
        <div className="ib-radar" aria-hidden="true"><span /><span /><span /><Swords size={26} color={T.brand.gold} /></div>
        <div style={{ ...big, fontSize: 18 }}>Finding an opponent…</div>
        <div style={{ fontSize: 13, color: T.ink3 }}>{battle.exam} · {battle.subject}. If nobody turns up, Buddie bot will take you on.</div>
        {note && <div style={{ fontSize: 12, color: T.ink3 }}>{note}</div>}
        <Button variant="ghost" onClick={cancel} style={{ height: 38 }}><X size={15} /> Cancel</Button>
      </Card>
    </Wrap>
  );
}

function Ended({ text, onLeave }) {
  return (
    <Wrap>
      <Card style={{ padding: 24, textAlign: "center", color: T.ink2 }}>
        {text}
        <div style={{ marginTop: 14 }}><Button onClick={onLeave}>Back to battles</Button></div>
      </Card>
    </Wrap>
  );
}

function Countdown({ startAt, title }) {
  useTicker(100);
  const s = Math.max(1, Math.ceil((startAt - serverTime()) / 1000));
  return (
    <Wrap>
      <Card style={{ padding: 30, textAlign: "center" }}>
        <div style={{ fontSize: 14, color: T.ink3, marginBottom: 10 }}>{title}</div>
        <div key={s} className="ib-count-pop" style={{ ...big, fontSize: 72, color: T.brand.maroon }}>{s}</div>
      </Card>
    </Wrap>
  );
}

// ---------------------------------------------------------------- 1v1 play
const me = () => auth.currentUser?.uid;

function opponentOf(battle) {
  const uid = Object.keys(battle.players || {}).find((u) => u !== me());
  return uid ? { uid, ...battle.players[uid] } : null;
}

// The bot's run is fixed when it joins; its progress shows as time passes.
function botNow(opp, battle) {
  const t = serverTime() - battle.startAt;
  const done = (opp.plan || []).filter((a) => a.at <= t);
  return { done: done.length, score: done.reduce((s, a) => s + a.points, 0) };
}

function ScoreBar({ battle }) {
  const mine = battle.players[me()] || {};
  const opp = opponentOf(battle);
  const o = opp?.bot && battle.status !== "done" ? { ...opp, ...botNow(opp, battle) } : opp;
  const side = (p, you, align) => (
    <div style={{ flex: 1, minWidth: 0, textAlign: align }}>
      <div style={{ fontSize: 12, color: T.ink3, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
        {p?.bot && <Bot size={12} style={{ verticalAlign: -2, marginRight: 3 }} />}{you ? "You" : p?.name || "Opponent"}
      </div>
      <div key={p?.score} className="ib-score-bump" style={{ ...big, fontSize: 24 }}>{p?.score || 0}</div>
      <div style={{ fontSize: 11, color: T.ink3 }}>{Math.min(p?.done || 0, battle.n)}/{battle.n} done</div>
    </div>
  );
  return (
    <Card style={{ padding: "12px 16px", display: "flex", alignItems: "center", gap: 10 }}>
      {side(mine, true, "left")}
      <Swords size={20} color={T.gold} />
      {side(o, false, "right")}
    </Card>
  );
}

function Duel({ battle, onLeave }) {
  useTicker(150);
  const uid = me();
  const player = battle.players?.[uid];
  const [local, setLocal] = useState({ done: 0, lastAt: 0 }); // ahead of the live doc after each answer
  const [pick, setPick] = useState(null); // { q, choice, result? }
  const sending = useRef(false);
  const tries = useRef({ q: -1, n: 0 }); // a blank answer the server keeps refusing isn't resent forever

  const done = Math.max(player?.done || 0, local.done);
  const finished = !!player?.finished || done >= battle.n;
  const q = pick ? pick.q : done;
  const from = questionStart(battle, { lastAt: Math.max(player?.lastAt || 0, local.lastAt) });
  const now = serverTime();
  const left = battle.sec * 1000 - (now - from);

  const send = async (qi, choice) => {
    if (sending.current) return;
    sending.current = true;
    setPick({ q: qi, choice });
    try {
      const r = await callBattle("answer", { id: battle.id, q: qi, choice });
      if (r.stale) { setPick(null); setLocal((l) => ({ ...l, done: Math.max(l.done, r.done) })); return; }
      setPick({ q: qi, choice, result: r });
      setTimeout(() => {
        setLocal({ done: qi + 1, lastAt: r.at || serverTime() });
        setPick(null);
      }, 1100);
    } catch {
      setPick(null);
    } finally {
      sending.current = false;
    }
  };

  // Out of time: send a blank answer so the battle moves on.
  useEffect(() => {
    if (finished || pick || now < battle.startAt || left > 0) return;
    if (tries.current.q !== q) tries.current = { q, n: 0 };
    if (tries.current.n >= 3) return;
    tries.current.n += 1;
    send(q, -1);
  });

  // Everyone out of time → ask the server to close the battle.
  useEffect(() => {
    if (!finished) return undefined;
    let stop = false;
    let t;
    const tick = async () => {
      if (stop) return;
      try { const r = await callBattle("finish", { id: battle.id }); if (r.status !== "live") return; } catch { /* retry */ }
      t = setTimeout(tick, Math.max(3000, battleDeadline(battle) - serverTime() + 300));
    };
    t = setTimeout(tick, 1200);
    return () => { stop = true; clearTimeout(t); };
  }, [finished, battle.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!player) return <Ended text="You're not in this battle." onLeave={onLeave} />;
  if (now < battle.startAt) return <Countdown startAt={battle.startAt} title={`${battle.exam} · ${battle.subject} — get ready!`} />;

  if (finished && !pick) {
    const opp = opponentOf(battle);
    return (
      <Wrap>
        <ScoreBar battle={battle} />
        <Card style={{ padding: 24, textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
          <div style={{ ...big, fontSize: 18 }}>All done!</div>
          <Pulse text={`Waiting for ${opp?.name || "your opponent"} to finish…`} />
        </Card>
      </Wrap>
    );
  }

  const question = battle.questions[q];
  const res = pick?.result;
  return (
    <Wrap>
      <ScoreBar battle={battle} />
      <QuestionCard
        key={q}
        index={q} n={battle.n} question={question}
        leftMs={pick ? null : left} totalMs={battle.sec * 1000}
        stateOf={(i) => {
          if (!pick) return undefined;
          if (res && i === res.correctIndex) return "correct";
          if (i === pick.choice) return res ? (res.ok ? "correct" : "wrong") : "selected";
          return undefined;
        }}
        disabled={!!pick}
        onPick={(i) => send(q, i)}
        feedback={res ? (res.ok ? `+${res.points}` : pick.choice < 0 ? "Time's up" : "Wrong") : null}
        good={res?.ok}
      />
    </Wrap>
  );
}

function QuestionCard({ index, n, question, leftMs, totalMs, stateOf, disabled, onPick, feedback, good }) {
  const secs = leftMs == null ? null : Math.max(0, Math.ceil(leftMs / 1000));
  return (
    <Card className="ib-q-enter" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12, position: "relative" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={label}>Question {index + 1} of {n}</div>
        {secs != null && <div style={{ display: "flex", alignItems: "center", gap: 4, fontFamily: T.font.mono, fontWeight: 700, fontSize: 14, color: secs <= 3 ? T.red : T.ink2 }}><Clock size={14} />{secs}s</div>}
      </div>
      {leftMs != null && <ProgressBar value={leftMs / totalMs} color={leftMs < 3500 ? T.red : T.gold} />}
      <div style={{ fontSize: 16, lineHeight: "24px", color: T.ink, fontWeight: 500 }}>{question.question}</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {question.options.map((o, i) => (
          <Option key={i} letter={LETTERS[i]} state={stateOf(i)} disabled={disabled} onClick={() => onPick(i)}>{o}</Option>
        ))}
      </div>
      {feedback && (
        <div className="ib-points-pop" style={{ position: "absolute", top: 10, right: 14, ...big, fontSize: 22, color: good ? T.green : T.red }}>{feedback}</div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- 1v1 result
function useAwardOnce(id, outcome, onResult) {
  useEffect(() => {
    if (!outcome) return;
    const k = `ib-battle-xp-${id}`;
    if (localStorage.getItem(k)) return;
    localStorage.setItem(k, "1");
    onResult?.(outcome);
    if (outcome.result === "win") confetti();
  }, [id, outcome?.result]); // eslint-disable-line react-hooks/exhaustive-deps
}

function Result({ battle, onLeave, onResult }) {
  const uid = me();
  const mine = battle.players[uid] || {};
  const opp = opponentOf(battle);
  const outcome = battle.result?.draw ? "draw" : battle.result?.winner === uid ? "win" : "loss";
  useAwardOnce(battle.id, { result: outcome, mode: battle.mode }, onResult);
  const [review, setReview] = useState(false);
  const head = { win: "You won!", draw: "It's a draw", loss: `${opp?.name || "Opponent"} won` }[outcome];
  const xp = { win: 40, draw: 25, loss: 15 }[outcome];
  return (
    <Wrap>
      <Card style={{ padding: 22, textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 8, background: outcome === "win" ? `linear-gradient(160deg, ${T.brand.maroon}, ${T.brand.maroonDeep})` : T.card, color: outcome === "win" ? T.brand.cream : T.ink }}>
        <Trophy size={34} color={outcome === "win" ? T.brand.gold : T.ink3} />
        <div style={{ fontFamily: T.font.display, fontWeight: 700, fontSize: 26 }}>{head}</div>
        <div style={{ display: "flex", gap: 24, marginTop: 6 }}>
          {[["You", mine], [opp?.name || "Opponent", opp || {}]].map(([n, p]) => (
            <div key={n}>
              <div style={{ fontSize: 12, opacity: 0.75 }}>{n}</div>
              <div style={{ fontFamily: T.font.display, fontWeight: 700, fontSize: 28 }}>{p.score || 0}</div>
              <div style={{ fontSize: 12, opacity: 0.75 }}>{p.correct || 0}/{battle.n} right</div>
            </div>
          ))}
        </div>
        <div style={{ fontSize: 12.5, opacity: 0.85 }}>+{xp} XP</div>
      </Card>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        <Button variant="ghost" onClick={() => setReview((r) => !r)}>{review ? "Hide answers" : "See answers"}</Button>
        <Button onClick={onLeave}><Swords size={16} /> New battle</Button>
      </div>
      {review && <Review battle={battle} picks={mine.picks || {}} />}
    </Wrap>
  );
}

function Review({ battle, picks }) {
  return battle.questions.map((q, i) => {
    const key = battle.key?.[i];
    const p = picks[i];
    return (
      <Card key={i} style={{ padding: 14, display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={label}>Q{i + 1} · {p == null || p < 0 ? "No answer" : p === key ? "Right" : "Wrong"}</div>
        <div style={{ fontSize: 14, color: T.ink }}>{q.question}</div>
        {q.options.map((o, j) => (
          <div key={j} style={{ fontSize: 13, padding: "6px 10px", borderRadius: 9, background: j === key ? T.greenSoft : j === p ? T.redSoft : "transparent", color: j === key ? T.green : j === p ? T.red : T.ink2 }}>
            {LETTERS[j]}. {o}
          </div>
        ))}
        {battle.explanations?.[i] && <div style={{ fontSize: 12.5, color: T.ink3, lineHeight: "18px" }}>{battle.explanations[i]}</div>}
      </Card>
    );
  });
}

// ---------------------------------------------------------------- classroom (student)
function ClassPlay({ battle, onLeave, onResult }) {
  useTicker(150);
  const uid = me();
  const cur = battle.current || { index: -1, state: "lobby" };
  const [picks, setPicks] = useState({}); // { [q]: choice }
  const [error, setError] = useState("");
  const joined = Object.keys(battle.players || {}).length;
  const board = battle.board || [];
  const myRank = board.findIndex((r) => r.uid === uid) + 1;
  const myRow = board.find((r) => r.uid === uid) || battle.players?.[uid] || {};
  const done = battle.status === "done" || cur.state === "ended";
  useAwardOnce(battle.id, done ? { result: myRank === 1 ? "win" : "loss", mode: "class", rank: myRank } : null, onResult);

  const send = async (i, choice) => {
    if (picks[i] != null) return;
    setPicks((p) => ({ ...p, [i]: choice })); setError("");
    try { await callBattle("answer", { id: battle.id, q: i, choice }); } catch (e) { setError(e.message); }
  };

  const header = (
    <Card style={{ padding: "12px 16px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
      <div style={{ minWidth: 0 }}>
        <div style={label}>Class battle · {battle.subject}</div>
        <div style={{ fontSize: 13, color: T.ink2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{battle.className}</div>
      </div>
      <div style={{ textAlign: "right" }}>
        <div style={{ ...big, fontSize: 20 }}>{myRow.score || 0}</div>
        <div style={{ fontSize: 11, color: T.ink3 }}>{myRank ? `Rank ${myRank} of ${joined}` : `${joined} joined`}</div>
      </div>
    </Card>
  );

  if (done) {
    return (
      <Wrap>
        <Card style={{ padding: 22, textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
          <Crown size={30} color={T.gold} />
          <div style={{ ...big, fontSize: 22 }}>{myRank ? `You came ${ordinal(myRank)} of ${joined}` : "Battle over"}</div>
          <div style={{ fontSize: 13, color: T.ink3 }}>{myRow.correct || 0} right · {myRow.score || 0} points</div>
          <Podium board={board} />
        </Card>
        <Button onClick={onLeave}>Done</Button>
      </Wrap>
    );
  }

  if (cur.state === "lobby" || cur.index < 0) {
    return (
      <Wrap>
        {header}
        <Card style={{ padding: 26, textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
          <div style={{ ...big, fontSize: 20 }}>You're in!</div>
          <Pulse text="Waiting for your teacher to start…" />
          <div style={{ fontSize: 12.5, color: T.ink3 }}>{joined} in the battle · {battle.n} questions · {battle.sec}s each</div>
        </Card>
      </Wrap>
    );
  }

  const i = cur.index;
  if (serverTime() < cur.startAt) return <Countdown startAt={cur.startAt} title={`Question ${i + 1} of ${battle.n}`} />;
  const question = battle.questions[i];
  const mine = picks[i];
  const revealed = cur.state === "reveal";
  const key = battle.reveal?.[i];
  const left = battle.sec * 1000 - (serverTime() - cur.startAt);

  return (
    <Wrap>
      {header}
      <QuestionCard
        key={i}
        index={i} n={battle.n} question={question}
        leftMs={revealed || mine != null ? null : left} totalMs={battle.sec * 1000}
        stateOf={(j) => (revealed ? (j === key ? "correct" : j === mine ? "wrong" : undefined) : j === mine ? "selected" : undefined)}
        disabled={revealed || mine != null || left <= 0}
        onPick={(j) => send(i, j)}
        feedback={revealed ? (mine === key ? "Right!" : mine == null ? "No answer" : "Wrong") : null}
        good={revealed && mine === key}
      />
      {!revealed && mine != null && <Pulse text="Answer locked. Waiting for the others…" />}
      {!revealed && mine == null && left <= 0 && <Pulse text="Time's up — waiting for your teacher…" />}
      {revealed && board.length > 0 && <TopFive board={board} />}
      <ErrorLine text={error} />
    </Wrap>
  );
}

const ordinal = (n) => `${n}${["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10 < 4 ? n % 10 : 0]}`;

