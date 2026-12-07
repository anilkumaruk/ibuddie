import { Crown, Check, X } from "lucide-react";
import { planRank } from "../lib/plans.js";
import { T } from "./theme.js";

// Pricing cards for the student plans (lib/plans.js). Used by the app's upgrade screen and by
// the admin panel's Plans page as a live preview.

const TEXT = T.ink;
const MUTED = T.ink3;
const BORDER = T.rule;

const TONES = {
  green: { main: T.green, soft: `${T.green}14` },
  blue: { main: "#2563A8", soft: "#2563A814" },
  purple: { main: "#6B46C1", soft: "#6B46C114" },
  violet: { main: "#8E44AD", soft: "#8E44AD14" },
  gold: { main: T.goldDark, soft: `${T.gold}18` },
};

// action: null (no button) or { label, onClick, disabled, kind: "primary" | "current" }
export function PlanCard({ plan, action, compact }) {
  const tone = TONES[plan.tone] || TONES.gold;
  return (
    <div style={{ border: plan.highlight ? `2px solid ${tone.main}` : `1px solid ${BORDER}`, borderRadius: 16, padding: compact ? 16 : 20, background: T.card, display: "flex", flexDirection: "column", minWidth: 0 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 10 }}>
        <span style={{ fontSize: 13, fontWeight: 800, color: TEXT, letterSpacing: "0.04em", textTransform: "uppercase" }}>{plan.name}</span>
        {plan.badge && <span style={{ fontSize: 10.5, fontWeight: 700, color: tone.main, background: tone.soft, borderRadius: 999, padding: "3px 9px", whiteSpace: "nowrap" }}>{plan.badge}</span>}
      </div>
      <div style={{ display: "flex", alignItems: "baseline", gap: 4 }}>
        <span style={{ fontSize: compact ? 26 : 30, fontWeight: 800, color: plan.price ? tone.main : TEXT }}>₹{plan.price}</span>
        {plan.price > 0 && <span style={{ fontSize: 12, color: MUTED }}>/ month</span>}
      </div>
      {plan.tagline && <div style={{ fontSize: 12, color: MUTED, marginTop: 4 }}>{plan.tagline}</div>}
      <div style={{ height: 1, background: BORDER, margin: "14px 0 12px" }} />
      <div style={{ display: "flex", flexDirection: "column", gap: 7, flex: 1 }}>
        {plan.features.map((f, i) => (
          <div key={i} style={{ display: "flex", gap: 7, fontSize: 12.5, color: f.soon ? MUTED : TEXT, lineHeight: 1.4 }}>
            <Check size={13} color={f.soon ? "#C9C1B4" : tone.main} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              {f.text}
              {f.soon && <span style={{ marginLeft: 6, fontSize: 9.5, fontWeight: 700, color: MUTED, border: `1px solid ${BORDER}`, borderRadius: 999, padding: "0 6px", whiteSpace: "nowrap" }}>Coming soon</span>}
            </span>
          </div>
        ))}
      </div>
      {plan.footer && <div style={{ marginTop: 12 }}><span style={{ fontSize: 10.5, fontWeight: 700, color: tone.main, background: tone.soft, borderRadius: 999, padding: "3px 10px" }}>{plan.footer}</span></div>}
      {action && (
        <button
          onClick={action.onClick}
          disabled={action.disabled || action.kind === "current"}
          style={{
            marginTop: 14, width: "100%", padding: "11px 0", borderRadius: 10, fontWeight: 700, fontSize: 13.5, fontFamily: "inherit",
            border: action.kind === "current" ? `1px solid ${BORDER}` : "none",
            background: action.kind === "current" ? T.paper : action.disabled ? BORDER : tone.main,
            color: action.kind === "current" ? MUTED : T.card,
            cursor: action.disabled || action.kind === "current" ? "default" : "pointer",
          }}
        >
          {action.label}
        </button>
      )}
    </div>
  );
}

// The upgrade screen. currentPlanId: the student's plan; reason: why it opened (optional);
// onChoose(planId): start checkout; busyPlan: plan id whose checkout is starting.
export function PlansModal({ plans, currentPlanId, reason, onChoose, busyPlan, onClose }) {
  const currentRank = planRank(currentPlanId);
  return (
    <div onClick={() => !busyPlan && onClose()} style={{ position: "fixed", inset: 0, background: "rgba(20,15,10,0.45)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50, padding: 12 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: "#F6F5F1", borderRadius: 18, padding: 22, width: "min(1180px, 100%)", maxHeight: "92vh", overflowY: "auto", position: "relative", boxSizing: "border-box" }}>
        <button onClick={() => !busyPlan && onClose()} aria-label="Close" style={{ position: "absolute", top: 14, right: 14, border: "none", background: "transparent", cursor: "pointer", padding: 4 }}><X size={18} color={MUTED} /></button>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
          <Crown size={20} color={T.gold} />
          <div style={{ fontSize: 18, fontWeight: 800, color: TEXT }}>Choose your plan</div>
        </div>
        <div style={{ fontSize: 13, color: MUTED, marginBottom: 16 }}>
          {reason || "Pick the plan that fits how you prepare."} Paid plans renew monthly. Cancel anytime from Settings.
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 12, alignItems: "stretch" }}>
          {plans.map((p) => {
            const rank = planRank(p.id);
            const action = rank === currentRank
              ? { label: "Your current plan", kind: "current" }
              : p.price === 0 || rank < currentRank
                ? null
                : { label: busyPlan === p.id ? "Opening checkout…" : `Get ${p.name} — ₹${p.price}/month`, onClick: () => onChoose(p.id), disabled: Boolean(busyPlan) };
            return <PlanCard key={p.id} plan={p} action={action} />;
          })}
        </div>
      </div>
    </div>
  );
}
