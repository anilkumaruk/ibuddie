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

export default function HistoryList({ conversations, subjects, query, onQuery, onOpen, large = false }) {
  const results = searchConversations(conversations, query);
  const fs = large ? 14 : 12;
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
          return (
            <button
              key={conv.id}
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
          );
        })}
      </div>
    </div>
  );
}
