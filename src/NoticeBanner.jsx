import { useState, useEffect } from "react";
import { Bell, X, CalendarDays, Sparkles, Info, TriangleAlert, ChevronRight, MessageSquare } from "lucide-react";
import { fetchPublic } from "./supportApi.js";
import { noticesForExam } from "../lib/adminOps.js";
import { T } from "./theme.js";

// Notices from the iBuddie team (admin panel → Notices): the newest one the student hasn't
// closed shows as a banner above the subject cards; all live ones are listed under the bell.
// Closed and seen IDs are kept in localStorage, so there's nothing to write per student.

const TONES = {
  info: { icon: Info, color: "#2B4A8B", bg: "#EEF3FC", line: "#D3DEF4" },
  exam: { icon: CalendarDays, color: "#8F4A08", bg: "#FDF3E6", line: "#F0DCC0" },
  new: { icon: Sparkles, color: "#4A32C2", bg: "#F1EEFD", line: "#DCD5F8" },
  warning: { icon: TriangleAlert, color: T.red, bg: "#FBEFEF", line: "#EBCACA" },
};
const DISMISSED_KEY = "ibuddie_notices_dismissed";
const SEEN_KEY = "ibuddie_notices_seen";

const readIds = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key) || "[]");
  } catch {
    return [];
  }
};
const addId = (key, id) => {
  const ids = [...new Set([...readIds(key), id])].slice(-100);
  try {
    localStorage.setItem(key, JSON.stringify(ids));
  } catch {
    // storage full / private mode — the banner just shows again next time
  }
  return ids;
};

function openLink(link) {
  if (!link) return;
  if (/^https:\/\//i.test(link)) window.open(link, "_blank", "noopener,noreferrer");
  else window.location.assign(link);
}

export function NoticeCard({ notice, onClose, compact, preview }) {
  const t = TONES[notice.tone] || TONES.info;
  const Icon = t.icon;
  return (
    <div style={{ display: "flex", gap: 10, alignItems: "flex-start", background: t.bg, border: `1px solid ${t.line}`, borderRadius: 12, padding: compact ? "9px 11px" : "10px 14px" }}>
      <Icon size={compact ? 15 : 17} color={t.color} style={{ flexShrink: 0, marginTop: 1 }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: compact ? 12.5 : 13.5, fontWeight: 700, color: t.color }}>{notice.title || "Notice title"}</div>
        {notice.body && <div style={{ fontSize: compact ? 12 : 12.5, color: T.ink, marginTop: 2, lineHeight: 1.45, whiteSpace: "pre-wrap" }}>{notice.body}</div>}
        {notice.link && (
          <button onClick={() => !preview && openLink(notice.link)} style={{ marginTop: 6, border: "none", background: "none", padding: 0, fontSize: 12.5, fontWeight: 700, color: t.color, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 2, fontFamily: "inherit" }}>
            {notice.linkLabel || "Open"} <ChevronRight size={13} />
          </button>
        )}
      </div>
      {onClose && <X size={15} color={T.ink3} style={{ cursor: "pointer", flexShrink: 0 }} onClick={onClose} aria-label="Close notice" />}
    </div>
  );
}

// Loads notices once per page load (CDN-cached) and filters them to the student's exam.
export function useNotices(exam) {
  const [all, setAll] = useState([]);
  useEffect(() => {
    let live = true;
    fetchPublic("notices").then((d) => live && setAll(d.notices || []));
    return () => { live = false; };
  }, []);
  return noticesForExam(all, exam);
}

export function NoticeBanner({ notices, isMobile }) {
  const [dismissed, setDismissed] = useState(() => readIds(DISMISSED_KEY));
  const top = notices.find((n) => !dismissed.includes(n.id));
  if (!top) return null;
  return (
    <div style={{ marginBottom: isMobile ? 8 : 6 }}>
      <NoticeCard notice={top} compact={isMobile} onClose={() => setDismissed(addId(DISMISSED_KEY, top.id))} />
    </div>
  );
}

// The bell in the top bar: notices, plus a line for new replies to the student's reports.
export function NoticeBell({ notices, isMobile, unreadReplies, onOpenReports }) {
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(() => readIds(SEEN_KEY));
  const unseen = notices.filter((n) => !seen.includes(n.id)).length + (unreadReplies ? 1 : 0);
  function toggle() {
    setOpen((v) => !v);
    if (!open) {
      let ids = seen;
      for (const n of notices) ids = addId(SEEN_KEY, n.id);
      setSeen(ids);
    }
  }
  return (
    <div style={{ position: "relative" }}>
      <button onClick={toggle} aria-label="Notifications" style={{ border: "none", background: "none", padding: 2, cursor: "pointer", position: "relative", display: "flex" }}>
        <Bell size={isMobile ? 10 : 17} color={T.ink3} />
        {unseen > 0 && <span style={{ position: "absolute", top: 0, right: 0, width: isMobile ? 5 : 8, height: isMobile ? 5 : 8, borderRadius: "50%", background: "#D9420D", border: `1.5px solid ${T.card}` }} />}
      </button>
      {open && (
        <>
          <div onClick={() => setOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 9 }} />
          <div style={{ position: "absolute", top: isMobile ? 22 : 30, right: isMobile ? -60 : -8, width: "min(340px, 88vw)", maxHeight: "70vh", overflowY: "auto", background: T.card, borderRadius: 14, boxShadow: "0 10px 28px rgba(20,15,5,0.2)", padding: 10, zIndex: 10 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: T.ink3, padding: "2px 4px 8px" }}>NOTIFICATIONS</div>
            {unreadReplies > 0 && (
              <button onClick={() => { setOpen(false); onOpenReports(); }} style={{ width: "100%", display: "flex", alignItems: "center", gap: 8, border: "1px solid #DCD5F8", background: "#F1EEFD", borderRadius: 12, padding: "9px 11px", marginBottom: 8, cursor: "pointer", fontFamily: "inherit", textAlign: "left" }}>
                <MessageSquare size={15} color="#4A32C2" />
                <span style={{ flex: 1, fontSize: 12.5, fontWeight: 700, color: "#4A32C2" }}>The iBuddie team replied to your report</span>
                <ChevronRight size={14} color="#4A32C2" />
              </button>
            )}
            {notices.length ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {notices.map((n) => <NoticeCard key={n.id} notice={n} compact />)}
              </div>
            ) : !unreadReplies && <div style={{ fontSize: 12.5, color: T.ink3, padding: "10px 4px" }}>You're all caught up.</div>}
          </div>
        </>
      )}
    </div>
  );
}
