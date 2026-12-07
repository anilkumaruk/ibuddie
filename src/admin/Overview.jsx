import { useState, useEffect, useCallback } from "react";
import { Loader2, RefreshCw, Film } from "lucide-react";
import { TEXT, MUTED, BORDER, PAPER, BAR, panel, fmtDate, timeAgo } from "../college/theme.js";
import { Button, ErrorNote, StatTile, BarList } from "../college/ui.jsx";
import { callAdmin, fmtBytes, fmtDuration } from "./api.js";
import { Alert, usd } from "./kit.jsx";
import { TOPIC_MAP } from "../data/topicMap.js";
import { PLAN_LABELS } from "../../lib/plans.js";

// Platform-wide numbers. Users come from Firebase Auth (no Firestore reads); pro and college
// counts are aggregation queries; video numbers come from the 4 catalog docs.

function SignupChart({ days }) {
  const max = Math.max(1, ...days.map((d) => d.count));
  return (
    <div>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 6, height: 120 }}>
        {days.map((d) => (
          <div key={d.day} title={`${fmtDate(d.day)}: ${d.count} sign-up${d.count === 1 ? "" : "s"}`} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end", height: "100%" }}>
            {d.count > 0 && <span style={{ fontSize: 10.5, color: MUTED, marginBottom: 3, fontVariantNumeric: "tabular-nums" }}>{d.count}</span>}
            <div style={{ width: "100%", maxWidth: 26, height: `${(d.count / max) * 92}%`, minHeight: d.count ? 4 : 2, background: d.count ? BAR : PAPER, borderRadius: "4px 4px 0 0" }} />
          </div>
        ))}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: MUTED, marginTop: 6, borderTop: `1px solid ${BORDER}`, paddingTop: 6 }}>
        <span>{fmtDate(days[0]?.day)}</span>
        <span>Today</span>
      </div>
    </div>
  );
}

const topicsIn = (s) => ["1st", "2nd"].reduce((a, y) => a + TOPIC_MAP[s][y].reduce((b, c) => b + c.topics.length, 0), 0);

export default function Overview({ isMobile, onNavigate, badges }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      setData(await callAdmin("overview"));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (!data) {
    return error ? <ErrorNote>{error}</ErrorNote> : <div style={{ padding: 40, textAlign: "center" }}><Loader2 size={22} color={MUTED} className="spin" /></div>;
  }
  const { users, videos, pro, colleges, recent, ai } = data;
  const proTotal = pro ? Object.values(pro).reduce((a, b) => a + b, 0) : null;

  return (
    <div>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12, marginBottom: 16 }}>
        <div>
          <div style={{ fontSize: 22, fontWeight: 800, color: TEXT }}>Overview</div>
          <div style={{ fontSize: 13, color: MUTED, marginTop: 4 }}>Everything on ai.ibuddie.in at a glance.</div>
        </div>
        <Button variant="secondary" onClick={load} disabled={busy}>{busy ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />} Refresh</Button>
      </div>
      <ErrorNote>{error}</ErrorNote>
      {ai?.alerts?.map((a) => (
        <Alert key={a.kind}>
          <b>{a.kind === "daily" ? "Today's" : "This month's"} AI spend is {usd(a.usd)}</b>, over your {usd(a.limit)} alert. <a href="#/ai" onClick={(e) => { e.preventDefault(); onNavigate("ai"); }} style={{ color: "inherit", fontWeight: 600 }}>Open AI costs</a>
        </Alert>
      ))}
      {(badges?.pendingColleges > 0 || badges?.openFeedback > 0) && (
        <Alert tone="gold">
          {badges.pendingColleges > 0 && <span><a href="#/colleges" onClick={(e) => { e.preventDefault(); onNavigate("colleges"); }} style={{ color: "inherit", fontWeight: 700 }}>{badges.pendingColleges} college{badges.pendingColleges === 1 ? "" : "s"}</a> waiting for approval. </span>}
          {badges.openFeedback > 0 && <span><a href="#/feedback" onClick={(e) => { e.preventDefault(); onNavigate("feedback"); }} style={{ color: "inherit", fontWeight: 700 }}>{badges.openFeedback} message{badges.openFeedback === 1 ? "" : "s"}</a> in the feedback inbox.</span>}
        </Alert>
      )}

      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "repeat(4, 1fr)", gap: 12, marginBottom: 16 }}>
        <StatTile label="Students" value={users.students.toLocaleString("en-IN")} hint={`+ ${users.guests.toLocaleString("en-IN")} guest sessions`} />
        <StatTile label="New this week" value={users.new7d} hint={`${users.new30d} in 30 days`} />
        <StatTile label="Active today" value={users.active1d} hint={`${users.active7d} this week`} />
        <StatTile label="Paid subscribers" value={proTotal ?? "–"} hint={pro ? Object.entries(pro).filter(([, n]) => n).map(([k, n]) => `${PLAN_LABELS[k] || k} ${n}`).join(" · ") || "None yet" : "Couldn't count"} />
        <StatTile label="Video lessons" value={`${videos.lessons}/${videos.totalTopics}`} hint={`${videos.withPortrait} with phone version`} />
        <StatTile label="Video storage" value={fmtBytes(videos.bytes)} hint="of 10 GB free on R2" />
        <StatTile label="Watch time available" value={fmtDuration(videos.seconds)} hint="total length of all lessons" />
        <StatTile label="Colleges" value={colleges ?? "–"} hint="using the staff portal" />
        <StatTile label="AI questions today" value={ai ? ai.today.questions.toLocaleString("en-IN") : "–"} hint={ai ? `≈ ${usd(ai.today.usd)} today` : "not counted yet"} />
        <StatTile label="AI spend this month" value={ai ? usd(ai.month.usd) : "–"} hint={ai ? `${ai.month.questions.toLocaleString("en-IN")} questions · estimate` : ""} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "minmax(0, 1.6fr) minmax(0, 1fr)", gap: 16, marginBottom: 16 }}>
        <div style={panel}>
          <div style={{ fontSize: 14, fontWeight: 700, color: TEXT, marginBottom: 14 }}>Sign-ups, last 14 days</div>
          <SignupChart days={users.signups} />
        </div>
        <div style={panel}>
          <div style={{ fontSize: 14, fontWeight: 700, color: TEXT, marginBottom: 14 }}>How students sign in</div>
          <BarList rows={Object.entries(users.byMethod).sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }))} unit="students" empty="No students yet." />
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "minmax(0, 1fr) minmax(0, 1fr)", gap: 16 }}>
        <div style={panel}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: TEXT }}>Newest students</div>
            <Button small variant="ghost" onClick={() => onNavigate("users")}>All users</Button>
          </div>
          {recent.length === 0 ? <div style={{ fontSize: 12.5, color: MUTED }}>No students yet.</div> : recent.map((u) => (
            <div key={u.uid} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "8px 0", borderTop: `1px solid ${BORDER}`, fontSize: 13 }}>
              <span style={{ color: TEXT, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{u.name || u.email || u.phone || u.uid}</span>
              <span style={{ color: MUTED, whiteSpace: "nowrap" }}>{u.method} · {timeAgo(u.createdAt)}</span>
            </div>
          ))}
        </div>
        <div style={panel}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: TEXT }}>Video coverage</div>
            <Button small variant="ghost" onClick={() => onNavigate("videos")}><Film size={12} /> Manage</Button>
          </div>
          <BarList rows={Object.keys(TOPIC_MAP).map((s) => ({ label: `${s} (of ${topicsIn(s)})`, value: videos.bySubject[s] || 0 }))} unit="topics with video" empty="No videos uploaded yet." />
        </div>
      </div>
    </div>
  );
}
