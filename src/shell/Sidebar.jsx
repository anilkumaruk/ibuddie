import { useRef } from "react";
import { Crown, Plus, PanelLeftClose, Settings } from "lucide-react";
import { useSlidingHighlight } from "../ui/fx.jsx";
import { NAV } from "../nav.js";
import { T } from "../theme.js";
import HistoryList from "./HistoryList.jsx";
import { Wordmark } from "../brand.jsx";

// Laptop sidebar (≥ 1024 px, REDESIGN_SPEC.md §3, page 12): logo + plan badge + collapse,
// Doubt Desk pill, the grouped feature list, chat history with search, and the user row.

const V = (name) => `var(--ibuddie-${name})`;

export function Logo({ height = 28 }) {
  return <Wordmark height={height} />;
}

export function PlanBadge({ name, onClick }) {
  return (
    <button
      onClick={onClick}
      title="Your plan"
      style={{ display: "inline-flex", alignItems: "center", gap: 4, background: V("nav-active-bg"), border: "none", borderRadius: 999, padding: "3px 9px", cursor: "pointer", fontFamily: "inherit" }}
    >
      <Crown size={11} color={T.gold} />
      <span style={{ fontSize: 11, fontWeight: 700, color: V("nav-active-text") }}>{name}</span>
    </button>
  );
}

export function UserRow({ user, onSettings, onSignIn }) {
  // Not signed in yet: no made-up profile, just a way in.
  if (user.signedOut) {
    return (
      <div style={{ padding: "10px 6px 2px", borderTop: `1px solid ${V("sidebar-border")}` }}>
        <button
          className="ib-shine"
          onClick={onSignIn}
          style={{ width: "100%", padding: "11px 0", borderRadius: 12, border: "none", background: T.ink, color: "#fff", fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}
        >
          Sign in
        </button>
      </div>
    );
  }
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 6px 2px", borderTop: `1px solid ${V("sidebar-border")}` }}>
      <div style={{ width: 34, height: 34, borderRadius: "50%", background: T.goldSoft, color: T.goldDark, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, fontWeight: 700, flexShrink: 0 }}>
        {(user.name || "A")[0].toUpperCase()}
      </div>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: V("sidebar-text"), overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{user.name || "Student"}</div>
        <div style={{ fontSize: 11, color: V("sidebar-muted"), overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{user.detail}</div>
      </div>
      <button onClick={onSettings} aria-label="Settings" title="Settings" style={{ width: 36, height: 36, border: "none", background: "transparent", borderRadius: 10, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <Settings size={17} color={V("sidebar-muted")} />
      </button>
    </div>
  );
}

function NavRow({ item, active, dot, onClick }) {
  return (
    <button
      className={active ? "ib-navrow ib-nav-on" : "ib-navrow"}
      data-active={active ? "true" : undefined}
      onClick={onClick}
      style={{ position: "relative", zIndex: 1,
        display: "flex", alignItems: "center", gap: 10, width: "100%", minHeight: 32, padding: "0 10px", borderRadius: 9,
        border: "none", cursor: "pointer", fontFamily: "inherit", textAlign: "left",
        background: "transparent", // the sliding highlight in Sidebar draws the active background
        color: active ? V("nav-active-text") : V("sidebar-text"),
        fontSize: 13, fontWeight: active ? 600 : 500,
      }}
    >
      <item.icon key={active ? "on" : "off"} className={active ? "ib-icon-pop" : undefined} size={16} style={{ flexShrink: 0, opacity: active ? 1 : 0.8 }} />
      <span style={{ flex: 1 }}>{item.label}</span>
      {dot && <span title="You have a class invite" style={{ width: 8, height: 8, borderRadius: "50%", background: "#D9720D", flexShrink: 0 }} />}
    </button>
  );
}

const groupLabel = { fontFamily: T.font.mono, fontSize: 10, fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", color: V("sidebar-muted"), padding: "12px 10px 4px" };

export default function Sidebar({ view, onGo, onNewChat, onCollapse, plan, onPlan, invites, user, onSettings, onSignIn, history }) {
  const doubt = NAV[0].items[0];
  const navRef = useRef(null);
  const glide = useSlidingHighlight(navRef, [view]);
  return (
    <aside style={{ width: 264, flexShrink: 0, height: "100%", boxSizing: "border-box", background: V("nav-bg"), borderRight: `1px solid ${V("sidebar-border")}`, display: "flex", flexDirection: "column", padding: "18px 12px 12px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "0 6px 14px" }}>
        <Logo />
        {plan.paid && <PlanBadge name={plan.name} onClick={onPlan} />}
        <span style={{ flex: 1 }} />
        <button onClick={onCollapse} aria-label="Collapse sidebar" title="Collapse sidebar" style={{ width: 32, height: 32, border: "none", background: "transparent", borderRadius: 8, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <PanelLeftClose size={17} color={V("sidebar-muted")} />
        </button>
      </div>

      <div style={{ display: "flex", alignItems: "center", borderRadius: 12, background: view === "doubt" ? V("nav-pill-bg") : "transparent", border: view === "doubt" ? "none" : `1px solid ${V("sidebar-border")}` }}>
        <button
          onClick={() => onGo("doubt")}
          style={{ flex: 1, display: "flex", alignItems: "center", gap: 10, minHeight: 40, padding: "0 12px", border: "none", background: "transparent", cursor: "pointer", fontFamily: "inherit", fontSize: 13.5, fontWeight: 600, color: view === "doubt" ? V("nav-pill-text") : V("sidebar-text") }}
        >
          <doubt.icon size={16} /> {doubt.label}
        </button>
        <button onClick={onNewChat} aria-label="New doubt" title="New doubt" style={{ width: 40, height: 40, border: "none", background: "transparent", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Plus size={16} color={view === "doubt" ? V("nav-pill-text") : V("sidebar-muted")} />
        </button>
      </div>

      {/* Features + history scroll together on short screens; the user row stays pinned. */}
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", margin: "0 -4px", padding: "0 4px" }}>
      <nav ref={navRef} style={{ flexShrink: 0, position: "relative" }}>
        {glide && <span className="ib-glide" aria-hidden="true" style={{ position: "absolute", left: glide.left, width: glide.width, top: glide.top, height: glide.height, borderRadius: 9, background: V("nav-active-bg") }} />}
        {NAV.slice(1).map((g) => (
          <div key={g.key}>
            <div style={groupLabel}>{g.label}</div>
            {g.items.filter((i) => !i.action).map((item) => (
              <NavRow key={item.key} item={item} active={view === item.key} dot={item.key === "college" && invites > 0} onClick={() => onGo(item.key)} />
            ))}
          </div>
        ))}
      </nav>

      <div style={{ borderTop: `1px solid ${V("sidebar-border")}`, marginTop: 10, paddingTop: 2, flex: "1 0 160px", display: "flex", flexDirection: "column" }}>
        <div style={groupLabel}>Chat history</div>
        <HistoryList {...history} />
      </div>
      </div>

      <UserRow user={user} onSettings={onSettings} onSignIn={onSignIn} />
    </aside>
  );
}
