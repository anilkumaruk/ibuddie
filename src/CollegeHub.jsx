import { useState, useEffect, useCallback } from "react";
import { School, GraduationCap, UserPlus, RefreshCw, LogOut, Loader2, Megaphone, Mail, ArrowRight } from "lucide-react";
import { callCollege } from "./collegeApi.js";
import { SPIN_CSS, timeAgo } from "./college/theme.js";
import { T } from "./theme.js";
import { Button, Card, EmptyState } from "./ui/kit.jsx";
import { FocusCard } from "./focus/FocusMode.jsx";
import { HomeworkList, HomeworkSheet } from "./college/StudentHomework.jsx";

// Student-side "My College" view inside the main app: accept a teacher's invite or join
// with a class code, then see the class and its announcements. Staff manage everything
// from the separate portal at /staff/ (src/staff/StaffApp.jsx). Styled per
// REDESIGN_SPEC.md §5 (page 10 #19). The design's class mock and leaderboard aren't shown
// because the college API doesn't provide them yet.

const label = { fontFamily: T.font.mono, fontSize: 11, fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", color: T.ink3 };
const h1 = { fontFamily: T.font.display, fontSize: 26, lineHeight: "30px", fontWeight: 700, letterSpacing: "-0.02em", color: T.ink, margin: "2px 0 12px" };
const fieldStyle = { width: "100%", boxSizing: "border-box", height: 46, padding: "0 14px", borderRadius: 12, border: `1px solid ${T.rule2}`, background: T.card, fontSize: 15, color: T.ink, fontFamily: "inherit" };
const PRIVACY = "Your teachers can see your XP, streak, mock test scores, study minutes and weak topics, and during focus mode when you leave the app and the reason you give — never your chat messages.";

function readJoinParam() {
  try {
    return new URLSearchParams(window.location.search).get("join") || "";
  } catch {
    return "";
  }
}

function clearJoinParam() {
  if (window.location.search.includes("join=")) window.history.replaceState(null, "", window.location.pathname);
}

function ErrorLine({ children }) {
  if (!children) return null;
  return <div role="alert" style={{ background: T.redSoft, color: T.red, borderRadius: 12, padding: "10px 12px", fontSize: 13.5 }}>{children}</div>;
}

function CollegeMark({ size = 48 }) {
  return (
    <span style={{ width: size, height: size, borderRadius: 14, background: T.ink, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
      <School size={size * 0.46} color={T.gold} />
    </span>
  );
}

function InviteCard({ invite, onRespond, busy }) {
  return (
    <Card style={{ padding: 16, borderColor: "#E5CF91", background: T.goldSoft }}>
      <div style={{ ...label, color: T.goldDark, display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}><Mail size={13} /> You're invited</div>
      <div style={{ fontSize: 14.5, color: T.ink, lineHeight: "21px" }}>
        <b>{invite.collegeName}</b>{invite.city ? `, ${invite.city}` : ""} added you to <b>{invite.className || "a class"}</b>
        {invite.teacherName ? <> with {invite.teacherName}</> : null}.
      </div>
      <div style={{ fontSize: 12.5, color: T.ink2, margin: "8px 0 14px", lineHeight: "18px" }}>If you accept: {PRIVACY.charAt(0).toLowerCase() + PRIVACY.slice(1)}</div>
      <div style={{ display: "flex", gap: 8 }}>
        <Button disabled={busy} onClick={() => onRespond("acceptInvite", invite.key)}>{busy ? <Loader2 size={15} className="spin" /> : <UserPlus size={15} />} Accept</Button>
        <Button variant="ghost" disabled={busy} onClick={() => onRespond("declineInvite", invite.key)}>Decline</Button>
      </div>
    </Card>
  );
}

function JoinView({ invites, onDone }) {
  const [code, setCode] = useState(readJoinParam);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(fn) {
    setBusy(true);
    setError("");
    try {
      await fn();
      clearJoinParam();
      onDone();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ maxWidth: 560, margin: "0 auto", width: "100%", display: "flex", flexDirection: "column", gap: 12 }}>
      <div>
        <h1 style={h1}>My College</h1>
        <div style={{ fontSize: 13.5, lineHeight: "20px", color: T.ink3, marginTop: -4 }}>Join your class so your teachers can follow your progress and send you announcements.</div>
      </div>
      <ErrorLine>{error}</ErrorLine>
      {invites.map((inv) => <InviteCard key={inv.key} invite={inv} busy={busy} onRespond={(action, key) => run(() => callCollege(action, { key }))} />)}
      <Card style={{ padding: 16 }}>
        <form onSubmit={(e) => { e.preventDefault(); run(() => callCollege("join", { code })); }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 15, fontWeight: 600, color: T.ink, marginBottom: 10 }}><GraduationCap size={18} /> Join with a class code</div>
          <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="e.g. K7M2QX" maxLength={12} aria-label="Class code" style={{ ...fieldStyle, fontFamily: T.font.mono, letterSpacing: "0.15em", fontWeight: 600, marginBottom: 12 }} />
          <Button type="submit" full disabled={busy || code.trim().length < 4}>{busy ? <Loader2 size={15} className="spin" /> : <UserPlus size={15} />} Join class</Button>
        </form>
      </Card>
      <a href="/staff/" style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 48, padding: "0 14px", borderRadius: T.radius.lg, border: `1px solid ${T.rule}`, background: T.card, textDecoration: "none", color: T.ink }}>
        <div style={{ flex: 1, fontSize: 13.5 }}><b>Teacher or college admin?</b> <span style={{ color: T.ink3 }}>Use the staff portal.</span></div>
        <ArrowRight size={16} color={T.ink3} />
      </a>
    </div>
  );
}

function StudentView({ data, onLeave, onOpenHomework }) {
  const meta = [data.class?.name, data.class?.exam, data.rollNo ? `Roll ${data.rollNo}` : null].filter(Boolean).join(" · ");
  return (
    <div style={{ maxWidth: 640, margin: "0 auto", width: "100%", display: "flex", flexDirection: "column", gap: 12 }}>
      <h1 style={{ ...h1, marginBottom: 2 }}>My College</h1>
      <Card style={{ padding: 16, display: "flex", alignItems: "center", gap: 14 }}>
        <CollegeMark />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: T.ink }}>{data.college.name}</div>
          <div style={{ fontSize: 12.5, color: T.ink3, marginTop: 2 }}>{[data.college.city, meta].filter(Boolean).join(" · ") || "College member"}</div>
          {data.class
            ? <div style={{ fontSize: 12.5, color: T.ink2, marginTop: 2 }}>Teacher: {data.class.teacherName || "not assigned yet"}</div>
            : <div style={{ fontSize: 12.5, color: T.ink2, marginTop: 2 }}>You're not in a class yet — ask your teacher to add you to one.</div>}
        </div>
      </Card>

      {data.class && <FocusCard />}

      {data.class && (
        <>
          <div style={{ ...label, margin: "8px 2px 0" }}>Homework</div>
          <HomeworkList homework={data.homework || []} onOpen={onOpenHomework} />
        </>
      )}

      <div style={{ ...label, margin: "8px 2px 0" }}>From your teachers</div>
      {data.announcements.length === 0 ? (
        <EmptyState icon={Megaphone} text="Nothing from your teachers yet. Announcements show up here." />
      ) : data.announcements.map((a) => (
        <div key={a.id} style={{ background: T.card, border: `1px solid ${T.rule}`, borderLeft: `3px solid ${T.gold}`, borderRadius: "6px 16px 16px 6px", padding: "12px 14px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 4 }}>
            {a.authorName && <span style={{ fontSize: 13, fontWeight: 700, color: T.ink }}>{a.authorName}</span>}
            <span style={{ fontSize: 11.5, color: T.ink3 }}>{[a.collegeWide ? "Whole college" : null, a.ts ? timeAgo(a.ts) : null].filter(Boolean).join(" · ")}</span>
          </div>
          <div style={{ fontSize: 14.5, fontWeight: 600, color: T.ink }}>{a.title}</div>
          {a.body && <div style={{ fontSize: 13.5, color: T.ink2, marginTop: 4, lineHeight: "20px", whiteSpace: "pre-wrap" }}>{a.body}</div>}
        </div>
      ))}

      <div style={{ fontSize: 12.5, color: T.ink3, lineHeight: "18px", margin: "6px 2px 0" }}>{PRIVACY}</div>
      <div>
        <button onClick={onLeave} style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 40, padding: "0 4px", border: "none", background: "transparent", color: T.red, fontSize: 13.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
          <LogOut size={14} /> Leave college
        </button>
      </div>
    </div>
  );
}

function StaffRedirect({ data }) {
  return (
    <div style={{ maxWidth: 480, margin: "auto", width: "100%" }}>
      <Card style={{ textAlign: "center", padding: 24, display: "flex", flexDirection: "column", alignItems: "center" }}>
        <CollegeMark />
        <div style={{ fontSize: 17, fontWeight: 700, color: T.ink, margin: "12px 0 6px" }}>{data.college.name}</div>
        <div style={{ fontSize: 13.5, color: T.ink3, lineHeight: "20px", marginBottom: 16 }}>
          You're {data.role === "admin" ? "the college admin" : data.role === "principal" ? "the principal" : "a teacher"} here. Classes, students, homework and announcements are managed in the staff portal.
        </div>
        <a href="/staff/" style={{ textDecoration: "none" }}><Button>Open staff portal <ArrowRight size={15} /></Button></a>
      </Card>
    </div>
  );
}

export default function CollegeHub({ bp, isGuest, onSignIn, onInvitesChange }) {
  const wrap = bp === "mobile"
    ? { flex: 1, minHeight: 0, overflowY: "auto", paddingBottom: 8, display: "flex", flexDirection: "column" }
    : { flex: 1, background: T.card, borderRadius: 18, border: `1px solid ${T.rule}`, padding: 24, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column" };
  return (
    <div style={wrap}>
      {isGuest ? <GuestPrompt onSignIn={onSignIn} /> : <CollegeHubForMember onInvitesChange={onInvitesChange} />}
    </div>
  );
}

function GuestPrompt({ onSignIn }) {
  return (
    <div style={{ maxWidth: 440, margin: "auto", width: "100%" }}>
      <Card style={{ textAlign: "center", padding: 24, display: "flex", flexDirection: "column", alignItems: "center" }}>
        <CollegeMark />
        <div style={{ fontSize: 17, fontWeight: 700, color: T.ink, margin: "12px 0 6px" }}>Join your college on iBuddie</div>
        <div style={{ fontSize: 13.5, color: T.ink3, lineHeight: "20px", marginBottom: 16 }}>
          Sign in with Google, your mobile number or email to join your class and see announcements from your teachers.
        </div>
        {onSignIn && <Button onClick={onSignIn}>Sign in <ArrowRight size={15} /></Button>}
      </Card>
    </div>
  );
}

function CollegeHubForMember({ onInvitesChange }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [homeworkId, setHomeworkId] = useState(null);

  const load = useCallback(async () => {
    setError("");
    try {
      const d = await callCollege("dashboard");
      setData(d);
      onInvitesChange?.(d.invites?.length || 0);
    } catch (e) {
      setError(e.message);
    }
  }, [onInvitesChange]);

  useEffect(() => { load(); }, [load]);

  async function leave() {
    if (!window.confirm("Leave your college? Your teacher will no longer see your progress.")) return;
    setBusy(true);
    try {
      await callCollege("leave");
      await load();
    } catch (e) {
      alert(e.message);
    } finally {
      setBusy(false);
    }
  }

  let body;
  if (!data && !error) body = <div style={{ margin: "auto", color: T.ink3, fontSize: 13.5, display: "flex", alignItems: "center", gap: 8 }}><Loader2 size={16} className="spin" /> Loading…</div>;
  else if (!data) body = <EmptyState text={error} action={<><RefreshCw size={14} /> Try again</>} onAction={load} style={{ margin: "auto" }} />;
  else if (!data.role) body = <JoinView invites={data.invites || []} onDone={load} />;
  else if (data.role === "student" && homeworkId) body = <HomeworkSheet id={homeworkId} onClose={() => { setHomeworkId(null); load(); }} />;
  else if (data.role === "student") body = <StudentView data={data} onLeave={leave} onOpenHomework={setHomeworkId} />;
  else body = <StaffRedirect data={data} />;

  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", opacity: busy ? 0.7 : 1 }}>
      <style>{SPIN_CSS}</style>
      {body}
    </div>
  );
}
