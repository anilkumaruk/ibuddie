import { Plus, X, PanelLeft, ChevronRight } from "lucide-react";
import { NAV, groupOf } from "../nav.js";
import { T } from "../theme.js";
import { BrandIcon } from "../brand.jsx";
import HistoryList from "./HistoryList.jsx";

// Tablet navigation (640–1023 px, REDESIGN_SPEC.md §3, page 11): an icon rail with the five
// groups, and a list pane beside it showing the tapped group's features (or, for Ask, the
// chat history). Also used on laptop when the sidebar is collapsed.

const V = (name) => `var(--ibuddie-${name})`;

export function Rail({ view, paneGroup, onGroup, invites, userName, onSettings, onExpand }) {
  const current = groupOf(view);
  return (
    <aside style={{ width: 76, flexShrink: 0, height: "100%", boxSizing: "border-box", background: V("nav-bg"), borderRight: `1px solid ${V("sidebar-border")}`, display: "flex", flexDirection: "column", alignItems: "center", padding: "16px 0 14px", gap: 6 }}>
      <BrandIcon size={34} style={{ marginBottom: 10 }} />
      {NAV.map((g) => {
        const active = current === g.key;
        const open = paneGroup === g.key;
        return (
          <button
            key={g.key}
            onClick={() => onGroup(g.key)}
            aria-label={g.label}
            className={active ? "ib-tab-on" : undefined}
            style={{
              width: 60, minHeight: 54, borderRadius: 12, border: open && !active ? `1px solid ${V("sidebar-border")}` : "1px solid transparent", cursor: "pointer", fontFamily: "inherit",
              display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 4, position: "relative",
              background: active ? V("nav-pill-bg") : "transparent", color: active ? V("nav-pill-text") : V("sidebar-muted"),
            }}
          >
            <g.icon key={active ? "on" : "off"} className={active ? "ib-icon-pop" : undefined} size={20} />
            <span style={{ fontSize: 10.5, fontWeight: 600 }}>{g.label}</span>
            {g.key === "me" && invites > 0 && <span style={{ position: "absolute", top: 8, right: 14, width: 7, height: 7, borderRadius: "50%", background: "#D9720D" }} />}
          </button>
        );
      })}
      <span style={{ flex: 1 }} />
      {onExpand && (
        <button onClick={onExpand} aria-label="Expand sidebar" title="Expand sidebar" style={{ width: 44, height: 44, border: "none", background: "transparent", borderRadius: 10, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <PanelLeft size={18} color={V("sidebar-muted")} />
        </button>
      )}
      <button onClick={onSettings} aria-label="Settings" title="Settings" style={{ width: 44, height: 44, borderRadius: "50%", border: "none", cursor: "pointer", background: T.goldSoft, color: T.goldDark, fontSize: 14, fontWeight: 700, fontFamily: "inherit" }}>
        {(userName || "A")[0].toUpperCase()}
      </button>
    </aside>
  );
}

export function RailPane({ groupKey, view, onGo, onNewChat, onClose, history, invites }) {
  const group = NAV.find((g) => g.key === groupKey);
  if (!group) return null;
  // Slides over the content (with a dimmed backdrop) so portrait tablets keep their full width.
  return (
    <>
    <div onClick={onClose} style={{ position: "fixed", inset: 0, left: 76, zIndex: 44, background: "rgba(23,20,15,.25)" }} />
    <aside style={{ position: "fixed", top: 0, bottom: 0, left: 76, zIndex: 45, width: 300, maxWidth: "calc(100vw - 76px)", boxSizing: "border-box", background: V("nav-bg"), borderRight: `1px solid ${V("sidebar-border")}`, boxShadow: "8px 0 24px rgba(23,20,15,.12)", display: "flex", flexDirection: "column", padding: "16px 12px 12px" }}>
      <div style={{ display: "flex", alignItems: "center", marginBottom: 12, padding: "0 4px" }}>
        <span style={{ flex: 1, fontSize: 17, fontWeight: 700, color: V("sidebar-text") }}>{group.key === "ask" ? "Doubts" : group.label}</span>
        <button onClick={onClose} aria-label="Close list" style={{ width: 36, height: 36, border: "none", background: "transparent", borderRadius: 9, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <X size={17} color={V("sidebar-muted")} />
        </button>
      </div>

      {group.key === "ask" ? (
        <>
          <button
            onClick={onNewChat}
            style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 44, borderRadius: 12, border: "none", background: V("nav-pill-bg"), color: V("nav-pill-text"), fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", marginBottom: 12, flexShrink: 0 }}
          >
            <Plus size={16} /> New doubt
          </button>
          <HistoryList {...history} grouped />
        </>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 4, overflowY: "auto" }}>
          {group.items.map((item) => {
            const active = view === item.key;
            return (
              <button
                key={item.key}
                onClick={() => onGo(item.key)}
                style={{
                  display: "flex", alignItems: "center", gap: 12, minHeight: 56, padding: "8px 10px", borderRadius: 12, border: "none", cursor: "pointer", fontFamily: "inherit", textAlign: "left",
                  background: active ? V("nav-active-bg") : "transparent",
                }}
              >
                <span style={{ width: 34, height: 34, borderRadius: 10, background: V("sidebar-chip-bg"), display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  <item.icon size={17} color={active ? V("nav-active-text") : V("sidebar-text")} />
                </span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13.5, fontWeight: 600, color: active ? V("nav-active-text") : V("sidebar-text") }}>
                    {item.label}
                    {item.key === "college" && invites > 0 && <span style={{ width: 7, height: 7, borderRadius: "50%", background: "#D9720D" }} />}
                  </span>
                  <span style={{ display: "block", fontSize: 11.5, color: V("sidebar-muted"), marginTop: 1 }}>{item.desc}</span>
                </span>
                <ChevronRight size={15} color={V("sidebar-muted")} />
              </button>
            );
          })}
        </div>
      )}
    </aside>
    </>
  );
}
