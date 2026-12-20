import { X } from "lucide-react";
import { NAV, groupOf, TAB_BAR_HEIGHT } from "../nav.js";
import { T } from "../theme.js";
import HistoryList from "./HistoryList.jsx";

// Mobile navigation (< 640 px, REDESIGN_SPEC.md §3, page 5): five bottom tabs — Ask, Practice,
// Lectures, Topics, Me. The bar is 60 px plus the iPhone home-indicator inset.

export function TabBar({ view, onTab, invites }) {
  const current = groupOf(view);
  const index = Math.max(0, NAV.findIndex((g) => g.key === current));
  return (
    <nav
      className="ib-bar3d"
      style={{
        position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 40,
        height: `calc(${TAB_BAR_HEIGHT}px + env(safe-area-inset-bottom))`, paddingBottom: "env(safe-area-inset-bottom)", boxSizing: "border-box",
        background: "color-mix(in srgb, var(--ibuddie-nav-bg) 96%, transparent)", borderTop: "1px solid var(--ibuddie-sidebar-border)",
        backdropFilter: "blur(10px)", WebkitBackdropFilter: "blur(10px)", display: "flex",
      }}
    >
      {/* The gold bar and soft glow slide to the active tab. */}
      <span aria-hidden="true" className="ib-tab-glide" style={{ position: "absolute", top: 0, left: 0, width: `${100 / NAV.length}%`, height: TAB_BAR_HEIGHT, transform: `translateX(${index * 100}%)`, pointerEvents: "none" }}>
        <span style={{ position: "absolute", top: 0, left: "50%", width: 28, height: 3, marginLeft: -14, borderRadius: "0 0 3px 3px", background: T.gold, boxShadow: `0 0 12px ${T.gold}` }} />
        <span style={{ position: "absolute", top: 7, left: "50%", width: 54, height: 30, marginLeft: -27, borderRadius: 999, background: `${T.gold}1F` }} />
      </span>
      {NAV.map((g) => {
        const active = current === g.key;
        return (
          <button
            key={g.key}
            onClick={() => onTab(g.key)}
            aria-label={g.label}
            aria-current={active ? "page" : undefined}
            className={active ? "ib-tab-on" : undefined}
            style={{ flex: 1, minWidth: 0, height: TAB_BAR_HEIGHT, border: "none", background: "transparent", cursor: "pointer", fontFamily: "inherit", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 3, position: "relative" }}
          >
            <g.icon key={active ? "on" : "off"} className={active ? "ib-icon-pop" : undefined} size={22} color={active ? T.gold : "var(--ibuddie-sidebar-muted)"} strokeWidth={1.8} style={{ position: "relative" }} />
            <span style={{ fontSize: 11, fontWeight: active ? 700 : 500, color: active ? "var(--ibuddie-sidebar-text)" : "var(--ibuddie-sidebar-muted)" }}>{g.label}</span>
            {g.key === "me" && invites > 0 && <span style={{ position: "absolute", top: 8, left: "calc(50% + 8px)", width: 7, height: 7, borderRadius: "50%", background: "#D9720D" }} />}
          </button>
        );
      })}
    </nav>
  );
}

// Full-screen chat history on mobile.
export function HistorySheet({ onClose, history }) {
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 60, background: "var(--ibuddie-nav-bg)", display: "flex", flexDirection: "column", padding: "14px 16px calc(14px + env(safe-area-inset-bottom))", boxSizing: "border-box" }}>
      <div style={{ display: "flex", alignItems: "center", marginBottom: 14 }}>
        <span style={{ flex: 1, fontSize: 22, fontWeight: 700, letterSpacing: "-0.02em", color: "var(--ibuddie-sidebar-text)" }}>Chat history</span>
        <button onClick={onClose} aria-label="Close" style={{ width: 44, height: 44, border: "none", background: "transparent", borderRadius: 12, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <X size={20} color="var(--ibuddie-sidebar-text)" />
        </button>
      </div>
      <HistoryList {...history} large grouped />
    </div>
  );
}
