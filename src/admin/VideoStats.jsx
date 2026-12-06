import { useState } from "react";
import { TEXT, MUTED, BORDER, PAPER, BAR, panel, input, timeAgo } from "../college/theme.js";
import { StatTile } from "../college/ui.jsx";
import { topicInfo } from "../../lib/lessonVideos.js";
import { fmtDuration } from "./api.js";
import { useAdminData, PageHeader, Loading, Empty, pct, num } from "./kit.jsx";

// Video stats: how many students start each lesson, how many reach halfway, and how many
// finish (watched ≥ 90% or to the end). The player counts each lesson at most once per day
// per browser, so one student re-watching doesn't inflate the numbers.

function RateBar({ value }) {
  if (value == null) return <span style={{ color: MUTED }}>–</span>;
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <span style={{ flex: 1, height: 6, background: PAPER, borderRadius: 3, overflow: "hidden", minWidth: 40 }}>
        <span style={{ display: "block", height: "100%", width: `${Math.round(value * 100)}%`, background: BAR }} />
      </span>
      <span style={{ width: 34, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{pct(value)}</span>
    </span>
  );
}

export default function VideoStats({ isMobile }) {
  const { data, error, busy, reload } = useAdminData("video-stats");
  const [subject, setSubject] = useState("");
  const [sort, setSort] = useState("views");
  if (!data) return <div><PageHeader title="Video stats" /><Loading error={error} /></div>;
  const rows = data.rows
    .map((r) => ({ ...r, info: topicInfo(r.code) }))
    .filter((r) => !subject || r.info?.subject === subject)
    .sort((a, b) => (sort === "views" ? b.views - a.views : sort === "low" ? (a.completionRate ?? 2) - (b.completionRate ?? 2) : a.code.localeCompare(b.code)));
  const t = data.totals;
  return (
    <div>
      <PageHeader title="Video stats" subtitle="Which lessons students start, and which they actually finish." busy={busy} onRefresh={reload} />
      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "repeat(4, 1fr)", gap: 12, marginBottom: 16 }}>
        <StatTile label="Views" value={num(t.views)} hint="lesson starts" />
        <StatTile label="Finished" value={num(t.completed)} hint="watched to ≥ 90%" />
        <StatTile label="Completion rate" value={pct(t.completionRate)} hint="finished ÷ started" />
        <StatTile label="Lessons watched" value={num(t.watched)} hint={`of ${num(data.rows.filter((r) => r.uploaded).length)} uploaded`} />
      </div>
      <div style={panel}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
          <select value={subject} onChange={(e) => setSubject(e.target.value)} style={{ ...input, width: "auto" }}>
            <option value="">All subjects</option>
            {["Physics", "Chemistry", "Mathematics", "Biology"].map((s) => <option key={s}>{s}</option>)}
          </select>
          <select value={sort} onChange={(e) => setSort(e.target.value)} style={{ ...input, width: "auto" }}>
            <option value="views">Most watched</option>
            <option value="low">Lowest completion first</option>
            <option value="code">Topic order</option>
          </select>
        </div>
        {!isMobile && (
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0,2.4fr) 70px 70px minmax(0,1.1fr) minmax(0,1.1fr) 90px", gap: 12, fontSize: 11.5, fontWeight: 700, color: MUTED, padding: "8px 0", borderBottom: `1px solid ${BORDER}` }}>
            <span>Lesson</span><span>Length</span><span>Views</span><span>Reached halfway</span><span>Finished</span><span>Last view</span>
          </div>
        )}
        {rows.map((r) => (
          <div key={r.code} style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr 110px" : "minmax(0,2.4fr) 70px 70px minmax(0,1.1fr) minmax(0,1.1fr) 90px", gap: 12, padding: "10px 0", borderBottom: `1px solid ${BORDER}`, fontSize: 13, alignItems: "center" }}>
            <span style={{ minWidth: 0 }}>
              <div style={{ color: TEXT, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.info?.title || r.code}</div>
              <div style={{ fontSize: 11.5, color: MUTED, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.code}{r.info ? ` · ${r.info.chapter}` : ""}{!r.uploaded ? " · removed" : ""}{isMobile ? ` · ${num(r.views)} views` : ""}</div>
            </span>
            {!isMobile && <span style={{ color: MUTED }}>{fmtDuration(r.durationSec)}</span>}
            {!isMobile && <span>{num(r.views)}</span>}
            {!isMobile && <RateBar value={r.halfRate} />}
            <RateBar value={r.completionRate} />
            {!isMobile && <span style={{ color: MUTED, fontSize: 12 }}>{timeAgo(r.lastViewAt) || "–"}</span>}
          </div>
        ))}
        {!rows.length && <Empty>No lessons uploaded yet.</Empty>}
      </div>
    </div>
  );
}
