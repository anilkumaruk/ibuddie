import { useState } from "react";
import { Search, MessageSquare } from "lucide-react";

// Past doubts with search (titles + message text). Shared by the laptop sidebar, the tablet
// list pane and the mobile history sheet. Colours come from the --ibuddie-sidebar-* CSS
// variables so the sidebar's dark theme still applies.

function timeAgo(ts) {
  const mins = Math.max(1, Math.round((Date.now() - ts) / 60000));
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

function searchConversations(conversations, query) {
  const q = query.trim().toLowerCase();
  if (!q) return conversations.map((conv) => ({ conv, snippet: null }));
  return conversations
    .map((conv) => {
      if ((conv.title || "").toLowerCase().includes(q)) return { conv, snippet: null };
      const hit = (conv.messages || []).find((m) =>
        (m.content && m.content.toLowerCase().includes(q)) ||
        (m.body && m.body.toLowerCase().includes(q)) ||
        (m.topic && m.topic.toLowerCase().includes(q))
      );
      if (!hit) return null;
      const text = hit.body || hit.content || hit.topic || "";
      const idx = text.toLowerCase().indexOf(q);
      const start = Math.max(0, idx - 25);
      return { conv, snippet: (start > 0 ? "…" : "") + text.slice(start, idx + q.length + 40) + "…" };
    })
    .filter(Boolean);
}

// Today / Yesterday / This week / Earlier, by the chat's timestamp (local calendar days).
function groupOf(ts) {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const day = 86400000;
  if (ts >= start.getTime()) return "Today";
  if (ts >= start.getTime() - day) return "Yesterday";
  if (ts >= start.getTime() - 6 * day) return "This week";
  return "Earlier";
}

// grouped: date headings + subject filter chips (mobile sheet, tablet pane).
export default function HistoryList({ conversations, subjects, query, onQuery, onOpen, large = false, grouped = false }) {
  const [filter, setFilter] = useState("all");
  const usedSubjects = subjects.filter((sub) => conversations.some((c) => (c.subject || "general") === sub.id));
  const filtered = filter === "all" ? conversations : conversations.filter((c) => (c.subject || "general") === filter);
  const results = searchConversations(filtered, query);
  const fs = large ? 14 : 12;
  let lastGroup = null;
  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: 0, flex: 1 }}>
      {conversations.length > 0 && (
        <div style={{ position: "relative", marginBottom: 8, flexShrink: 0 }}>
          <Search size={large ? 16 : 13} color="var(--ibuddie-sidebar-muted)" style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)" }} />
          <input
            type="text"
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            placeholder="Search your past doubts…"
            style={{
              width: "100%", boxSizing: "border-box", padding: large ? "12px 12px 12px 34px" : "8px 10px 8px 29px",
              borderRadius: large ? 12 : 9, border: "1px solid var(--ibuddie-sidebar-border)",
              fontSize: large ? 15 : 12, color: "var(--ibuddie-sidebar-text)", background: "var(--ibuddie-nav-bg)", fontFamily: "inherit",
            }}
          />
        </div>
      )}
      {grouped && usedSubjects.length > 1 && (
        <div style={{ display: "flex", gap: 6, overflowX: "auto", marginBottom: 6, flexShrink: 0, paddingBottom: 2 }}>
          {[{ id: "all", label: "All" }, ...usedSubjects].map((sub) => {
            const on = filter === sub.id;
            return (
              <button
                key={sub.id}
                onClick={() => setFilter(sub.id)}
                style={{ height: 30, padding: "0 12px", borderRadius: 999, flexShrink: 0, cursor: "pointer", fontFamily: "inherit", fontSize: 12.5, fontWeight: 500, whiteSpace: "nowrap", border: `1px solid ${on ? "var(--ibuddie-nav-pill-bg)" : "var(--ibuddie-sidebar-border)"}`, background: on ? "var(--ibuddie-nav-pill-bg)" : "transparent", color: on ? "var(--ibuddie-nav-pill-text)" : "var(--ibuddie-sidebar-text)" }}
              >
                {sub.label}
              </button>
            );
          })}
        </div>
      )}
      {conversations.length === 0 && (
        <div style={{ fontSize: fs, color: "var(--ibuddie-sidebar-muted)", padding: "4px 2px", lineHeight: 1.5 }}>Past chats will show up here once you start a new one.</div>
      )}
      {query.trim() && results.length === 0 && (
        <div style={{ fontSize: fs, color: "var(--ibuddie-sidebar-muted)", padding: "6px 4px" }}>No past doubts match "{query}"</div>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: 2, flex: 1, minHeight: 0, overflowY: "auto" }}>
        {results.map(({ conv, snippet }) => {
          const s = subjects.find((sub) => sub.id === conv.subject);
          const Icon = s?.icon || MessageSquare;
          const group = grouped && !query.trim() ? groupOf(conv.ts) : null;
          const heading = group && group !== lastGroup ? group : null;
          lastGroup = group;
          return (
            <div key={conv.id}>
            {heading && (
              <div style={{ fontFamily: "'IBM Plex Mono', ui-monospace, monospace", fontSize: 10.5, fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", color: "var(--ibuddie-sidebar-muted)", padding: "12px 6px 4px" }}>{heading}</div>
            )}
            <button
              onClick={() => onOpen(conv)}
              style={{
                display: "flex", gap: 10, alignItems: "center", padding: large ? "10px 6px" : "6px 6px", minHeight: large ? 52 : 40,
                borderRadius: 9, cursor: "pointer", border: "none", background: "transparent", textAlign: "left", fontFamily: "inherit", width: "100%",
              }}
            >
              <span style={{ width: large ? 32 : 24, height: large ? 32 : 24, borderRadius: 7, background: "var(--ibuddie-sidebar-chip-bg)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                <Icon size={large ? 15 : 12} color="var(--ibuddie-sidebar-text)" />
              </span>
              <span style={{ minWidth: 0, flex: 1 }}>
                <span style={{ display: "block", fontSize: fs, fontWeight: 500, color: "var(--ibuddie-sidebar-text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{conv.title}</span>
                {snippet ? (
                  <span style={{ display: "block", fontSize: fs - 2, color: "var(--ibuddie-sidebar-gold-text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{snippet}</span>
                ) : (
                  <span style={{ display: "block", fontSize: fs - 2, color: "var(--ibuddie-sidebar-muted)" }}>{s?.label || "General"} · {timeAgo(conv.ts)}</span>
                )}
              </span>
            </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
