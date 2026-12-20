import { useEffect } from "react";
import { T, SUBJECT } from "../theme.js";

// Shared building blocks for the student app (REDESIGN_SPEC.md §4). Sizes, colours and radii
// are copied from ibuddie-redesign/mockups/design.html. Every tap target is ≥ 44 px except
// chips and tags, which sit inside larger rows.

const font = "inherit";

const BUTTON = {
  primary: { background: T.ink, color: T.paper, border: "none" },
  ghost: { background: "transparent", color: T.ink, border: `1px solid ${T.rule2}` },
  gold: { background: T.gold, color: "#FFFFFF", border: "none" },
};

export function Button({ variant = "primary", full, disabled, style, children, className, ...rest }) {
  // Raised 3D keys (src/motion.css .ib-btn3d); ghost buttons get a lighter edge.
  const raised = variant === "ghost" ? "ib-btn3d ib-btn3d-ghost" : "ib-btn3d";
  return (
    <button
      disabled={disabled}
      {...rest}
      className={className ? `${raised} ${className}` : raised}
      style={{
        display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6,
        height: 44, padding: "0 18px", borderRadius: T.radius.md, fontWeight: 600, fontSize: 14, fontFamily: font,
        cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.45 : 1, width: full ? "100%" : undefined,
        ...BUTTON[variant], ...style,
      }}
    >
      {children}
    </button>
  );
}

// variant: undefined | "on" | "gold"
export function Chip({ variant, style, children, className, ...rest }) {
  const v = variant === "on"
    ? { background: T.ink, color: T.paper, borderColor: T.ink }
    : variant === "gold"
      ? { background: T.goldSoft, color: T.goldDark, borderColor: "#E5CF91" }
      : { background: T.card, color: T.ink2, borderColor: T.rule2 };
  return (
    <button
      {...rest}
      className={[variant === "on" ? "ib-chip-on" : "", className].filter(Boolean).join(" ") || undefined}
      style={{
        display: "inline-flex", alignItems: "center", gap: 5, height: 30, padding: "0 12px", borderRadius: T.radius.pill,
        border: "1px solid", fontSize: 12.5, fontWeight: 500, whiteSpace: "nowrap", cursor: "pointer", fontFamily: font, flexShrink: 0,
        ...v, ...style,
      }}
    >
      {children}
    </button>
  );
}

// options: string[] or { value, label }[]
export function Segmented({ options, value, onChange, style, size = "md" }) {
  const items = options.map((o) => (typeof o === "string" ? { value: o, label: o } : o));
  return (
    <div role="tablist" style={{ display: "flex", background: T.sunk, borderRadius: T.radius.md, padding: 3, gap: 2, ...style }}>
      {items.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            role="tab"
            aria-selected={on}
            className={on ? "ib-seg-on" : undefined}
            onClick={() => onChange(o.value)}
            style={{
              flex: 1, minWidth: 0, textAlign: "center", fontSize: 12.5, fontWeight: 600, padding: size === "sm" ? "6px 12px" : "8px 14px", borderRadius: 9,
              border: "none", cursor: "pointer", fontFamily: font, whiteSpace: "nowrap",
              background: on ? T.card : "transparent", color: on ? T.ink : T.ink2,
              boxShadow: on ? `0 1px 2px rgba(0,0,0,.08), 0 0 0 1px ${T.rule}` : "none",
            }}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

// Every card tips up in 3D when it appears and turns toward the pointer (src/ui/depth.jsx).
export function Card({ style, children, className, ...rest }) {
  return (
    <div {...rest} className={className ? `ib-card3d ${className}` : "ib-card3d"} style={{ background: T.card, border: `1px solid ${T.rule}`, borderRadius: T.radius.lg, ...style }}>
      {children}
    </div>
  );
}

// subject: "Physics" | "Chemistry" | "Biology" | "Mathematics" | "General"; or pass bg/fg.
export function Tag({ subject, bg, fg, style, children }) {
  const c = SUBJECT[subject] || { bg: bg || T.goldSoft, fg: fg || T.goldDark };
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 4, height: 20, padding: "0 7px", borderRadius: 6, fontSize: 10.5, fontWeight: 700, letterSpacing: "0.02em", textTransform: "uppercase", background: c.bg, color: c.fg, whiteSpace: "nowrap", ...style }}>
      {children || subject}
    </span>
  );
}

// value: 0..1
export function ProgressBar({ value, color = T.gold, style }) {
  const pct = Math.max(0, Math.min(1, Number(value) || 0)) * 100;
  return (
    <div style={{ height: 6, borderRadius: 9, background: T.sunk, overflow: "hidden", ...style }} role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div style={{ height: "100%", width: `${pct}%`, background: color, borderRadius: 9, transition: "width .3s ease" }} />
    </div>
  );
}

// MCQ option. state: undefined | "selected" | "correct" | "wrong"
export function Option({ letter, state, onClick, disabled, children, style, className }) {
  const s = {
    selected: { box: { border: `1.5px solid ${T.ink}`, boxShadow: "0 0 0 3px rgba(23,20,15,.06)" }, key: { background: T.ink, color: T.paper, borderColor: T.ink } },
    correct: { box: { borderColor: T.green, background: T.greenSoft }, key: { background: T.green, color: "#FFFFFF", borderColor: T.green } },
    wrong: { box: { borderColor: T.red, background: T.redSoft }, key: { background: T.red, color: "#FFFFFF", borderColor: T.red } },
  }[state] || { box: {}, key: {} };
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={className}
      style={{
        display: "flex", alignItems: "center", gap: 11, width: "100%", minHeight: 48, padding: "13px 14px", borderRadius: 14,
        background: T.card, border: `1px solid ${T.rule}`, fontSize: 14, color: T.ink, textAlign: "left", fontFamily: font,
        cursor: disabled ? "default" : "pointer", ...s.box, ...style,
      }}
    >
      <span style={{ width: 26, height: 26, borderRadius: 8, border: `1px solid ${T.rule2}`, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 12, color: T.ink2, flex: "none", fontFamily: T.font.mono, ...s.key }}>
        {letter}
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>{children}</span>
    </button>
  );
}

// Slides up from the bottom with a dimmed backdrop. Escape or a backdrop tap closes it.
export function BottomSheet({ onClose, children, maxWidth = 640, style }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose?.();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 70, background: "rgba(23,20,15,.45)", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        style={{
          width: "100%", maxWidth, maxHeight: "92dvh", overflowY: "auto", boxSizing: "border-box", background: T.paper,
          borderRadius: "28px 28px 0 0", padding: "10px 18px calc(18px + env(safe-area-inset-bottom))", ...style,
        }}
        className="ib-sheet"
      >
        <div style={{ width: 40, height: 5, borderRadius: 3, background: T.rule2, margin: "0 auto 14px" }} />
        {children}
      </div>
    </div>
  );
}

export function EmptyState({ icon: Icon, text, action, onAction, style }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: 10, padding: "28px 16px", color: T.ink3, ...style }}>
      {Icon && (
        <span style={{ width: 44, height: 44, borderRadius: 14, background: T.sunk, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Icon size={20} color={T.ink3} />
        </span>
      )}
      <div style={{ fontSize: 14, lineHeight: "20px", maxWidth: 320 }}>{text}</div>
      {action && <Button variant="ghost" onClick={onAction} style={{ height: 40 }}>{action}</Button>}
    </div>
  );
}
