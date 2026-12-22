import { useState } from "react";
import { Crown, Check, X, Lock, CalendarCheck, Gift } from "lucide-react";
import { planRank, FEATURE_IDS, allowanceText } from "../lib/plans.js";
import { T } from "./theme.js";
import { ModeBadge } from "./brand.jsx";
import { BottomSheet, Button } from "./ui/kit.jsx";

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

// The plan's AI allowances as card lines ("30 iBuddie Spark doubts a day"), straight from the
// limits the server enforces, ahead of the team-written features. Any not built yet go in
// SOON_FEATURES and carry "Coming soon".
const SOON_FEATURES = new Set();
// iBuddie's named features get their brand badge instead of a tick.
const FEATURE_BADGE = { fastDoubt: "spark", deepDoubt: "mind", viva: "voice", assistant: "genius" };

function cardFeatures(plan) {
  const allowances = FEATURE_IDS.filter((k) => Number(plan.limits?.[k]) > 0)
    .map((k) => ({ text: allowanceText(k, Number(plan.limits[k])), soon: SOON_FEATURES.has(k), badge: FEATURE_BADGE[k] }));
  const [first, ...rest] = plan.features;
  // "Everything in Free" stays on top.
  return first && /^everything in /i.test(first.text) ? [first, ...allowances, ...rest] : [...allowances, ...plan.features];
}

// action: null (no button) or { label, onClick, disabled, kind: "primary" | "current" }
export function PlanCard({ plan, action, compact }) {
  const tone = TONES[plan.tone] || TONES.gold;
  return (
    <div className={plan.highlight ? "ib-glow-card ib-lift ib-tilt" : "ib-lift ib-tilt"} style={{ position: "relative", border: plan.highlight ? `2px solid ${tone.main}` : `1px solid ${BORDER}`, borderRadius: 16, padding: compact ? 16 : 20, background: T.card, display: "flex", flexDirection: "column", minWidth: 0 }}>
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
        {cardFeatures(plan).map((f, i) => (
          <div key={i} style={{ display: "flex", gap: 7, fontSize: 12.5, color: f.soon ? MUTED : TEXT, lineHeight: 1.4 }}>
            {f.badge ? <ModeBadge mode={f.badge} size={15} style={{ marginTop: 1 }} /> : <Check size={13} color={f.soon ? "#C9C1B4" : tone.main} style={{ flexShrink: 0, marginTop: 2 }} />}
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
          className={action.kind === "primary" && !action.disabled ? "ib-shine" : undefined}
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

// Exam Season Pass (lib/seasonPass.js): one payment for a plan until the season end date.
// season: the public sale info; monthly: the student's auto-renewing plan, if any (they're
// told to cancel it themselves after buying); onBuy starts checkout; busy while it opens.
const fmtDay = (ms) => new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

export function SeasonCard({ season, plans, monthly, onBuy, busy }) {
  if (!season) return null;
  const plan = plans.find((p) => p.id === season.planId);
  const months = Math.max(1, Math.round((season.endsAt - Date.now()) / (30 * 86400000)));
  const monthlyTotal = plan ? plan.price * months : 0;
  return (
    <div className="ib-glow-card" style={{ borderRadius: 16, padding: 16, background: `linear-gradient(135deg, ${T.brand.maroon}, ${T.brand.maroonDeep})`, color: T.brand.cream, display: "flex", flexDirection: "column", gap: 8, textAlign: "left" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <CalendarCheck size={18} color={T.brand.gold} />
        <span style={{ flex: 1, fontSize: 13, fontWeight: 800, letterSpacing: "0.04em", textTransform: "uppercase" }}>{season.title}</span>
        <span style={{ fontSize: 10.5, fontWeight: 700, color: T.brand.maroonDeep, background: T.brand.gold, borderRadius: 999, padding: "3px 9px" }}>Pay once</span>
      </div>
      <div style={{ display: "flex", alignItems: "baseline", gap: 6, flexWrap: "wrap" }}>
        <span style={{ fontSize: 30, fontWeight: 800, color: T.brand.gold }}>₹{season.price}</span>
        <span style={{ fontSize: 13 }}>{plan?.name || "Pro"} until {fmtDay(season.endsAt)}</span>
      </div>
      <div style={{ fontSize: 12.5, opacity: 0.9, lineHeight: 1.45 }}>
        Everything in {plan?.name || "Pro"} for the whole exam season. No auto-pay, nothing to cancel.
        {monthlyTotal > season.price && <> Monthly {plan.name} for the same {months} months would be ₹{monthlyTotal.toLocaleString("en-IN")}.</>}
      </div>
      {monthly && (
        <div style={{ fontSize: 12, background: "#00000033", borderRadius: 10, padding: "8px 10px", lineHeight: 1.45 }}>
          You're on {monthly.name} monthly. After buying the pass, cancel that in Settings → Plan so it stops renewing.
        </div>
      )}
      <button
        className="ib-shine"
        onClick={onBuy}
        disabled={busy}
        style={{ marginTop: 4, width: "100%", padding: "12px 0", borderRadius: 10, border: "none", fontWeight: 800, fontSize: 14, fontFamily: "inherit", background: T.brand.gold, color: T.brand.maroonDeep, cursor: busy ? "default" : "pointer", opacity: busy ? 0.7 : 1 }}
      >
        {busy ? "Opening checkout…" : `Get the pass — ₹${season.price} once`}
      </button>
      <div style={{ fontSize: 11, opacity: 0.75, textAlign: "center" }}>Secure UPI / card via Razorpay · one-time payment</div>
    </div>
  );
}

// Free trial (lib/trial.js): a paid plan free for a few days, once. trial: the public offer;
// onStart starts it (the server checks account, email/phone and device); busy while it runs.
export function TrialCard({ trial, plans, onStart, busy }) {
  if (!trial) return null;
  const plan = plans.find((p) => p.id === trial.planId);
  const name = plan?.name || "Elite";
  return (
    <div className="ib-glow-card" style={{ borderRadius: 16, padding: 16, border: `1.5px solid ${T.brand.gold}`, background: `linear-gradient(135deg, ${T.goldSoft}, #FFFFFF)`, display: "flex", flexDirection: "column", gap: 8, textAlign: "left" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <Gift size={18} color={T.goldDark} />
        <span style={{ flex: 1, fontSize: 13, fontWeight: 800, letterSpacing: "0.04em", textTransform: "uppercase", color: T.brand.maroonDeep }}>Try {name} free</span>
        <span style={{ fontSize: 10.5, fontWeight: 700, color: T.brand.maroonDeep, background: T.brand.gold, borderRadius: 999, padding: "3px 9px" }}>{trial.days} days</span>
      </div>
      <div style={{ fontSize: 12.5, color: T.brand.maroonDeep, lineHeight: 1.45 }}>
        Everything in {name} for {trial.days} days. No payment, no card, nothing to cancel. After that you're back on Free unless you choose a plan. One trial per person and device.
      </div>
      <button
        className="ib-shine"
        onClick={onStart}
        disabled={busy}
        style={{ marginTop: 4, width: "100%", padding: "12px 0", borderRadius: 10, border: "none", fontWeight: 800, fontSize: 14, fontFamily: "inherit", background: T.brand.maroon, color: T.brand.cream, cursor: busy ? "default" : "pointer", opacity: busy ? 0.7 : 1 }}
      >
        {busy ? "Starting your trial…" : `Start my free ${trial.days}-day trial`}
      </button>
    </div>
  );
}

// Phones: the upgrade screen as a bottom sheet (REDESIGN_SPEC.md §5, page 6 #4) — the chat
// stays visible behind it, plans are picked from compact cards, and one button starts the
// same checkout as the full screen.
function UpgradeSheet({ plans, currentPlanId, reason, onChoose, busyPlan, onClose, seasonCard }) {
  const currentRank = planRank(currentPlanId);
  const options = plans.filter((p) => p.price > 0 && planRank(p.id) > currentRank);
  const [picked, setPicked] = useState(() => (options.find((p) => p.highlight) || options[0])?.id);
  const choice = options.find((p) => p.id === picked);
  const close = () => !busyPlan && onClose();
  return (
    <BottomSheet onClose={close}>
      <div style={{ fontFamily: T.font.mono, fontSize: 11, fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", color: T.gold, marginBottom: 6 }}>
        {reason ? "More doubts" : "Upgrade"}
      </div>
      <div style={{ fontSize: 24, lineHeight: "28px", fontWeight: 700, letterSpacing: "-0.02em", color: T.ink, marginBottom: 6 }}>Keep going — unlock more doubts</div>
      {reason && <div style={{ fontSize: 13.5, lineHeight: "20px", color: T.ink2, marginBottom: 14 }}>{reason}</div>}
      {seasonCard && <div style={{ margin: "4px 0 12px" }}>{seasonCard}</div>}
      {options.length === 0 ? (
        <div style={{ fontSize: 14, color: T.ink2, margin: "12px 0 18px" }}>You're already on the top plan.</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10, margin: "12px 0 14px" }}>
          {options.map((p) => {
            const tone = TONES[p.tone] || TONES.gold;
            const on = p.id === picked;
            return (
              <button
                key={p.id}
                onClick={() => setPicked(p.id)}
                aria-pressed={on}
                style={{ position: "relative", textAlign: "left", padding: 16, borderRadius: 16, background: T.card, border: on ? `2px solid ${T.ink}` : `1px solid ${T.rule}`, cursor: "pointer", fontFamily: "inherit" }}
              >
                {p.badge && <span style={{ position: "absolute", top: -9, right: 14, fontSize: 10, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: T.goldDark, background: T.goldSoft, borderRadius: 6, padding: "2px 7px" }}>{p.badge}</span>}
                <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                  <span style={{ flex: 1, fontSize: 15, fontWeight: 700, color: T.ink }}>{p.name}</span>
                  <span style={{ fontSize: 22, fontWeight: 800, color: tone.main }}>₹{p.price}</span>
                  <span style={{ fontSize: 11.5, color: T.ink3 }}>/month</span>
                </div>
                {on && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 5, marginTop: 10 }}>
                    {cardFeatures(p).filter((f) => !f.soon).slice(0, 4).map((f) => (
                      <div key={f.text} style={{ display: "flex", gap: 7, fontSize: 12.5, color: T.ink2 }}>
                        {f.badge ? <ModeBadge mode={f.badge} size={15} style={{ marginTop: 1 }} /> : <Check size={13} color={tone.main} style={{ flexShrink: 0, marginTop: 2 }} />} {f.text}
                      </div>
                    ))}
                  </div>
                )}
                {!on && p.tagline && <div style={{ fontSize: 12.5, color: T.ink3, marginTop: 4 }}>{p.tagline}</div>}
              </button>
            );
          })}
        </div>
      )}
      {choice && (
        <Button full onClick={() => onChoose(choice.id)} disabled={Boolean(busyPlan)} style={{ height: 50, fontSize: 15 }}>
          {busyPlan === choice.id ? "Opening checkout…" : `Continue with ${choice.name}`}
        </Button>
      )}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, fontSize: 11.5, color: T.ink3, margin: "10px 0 4px" }}>
        <Lock size={12} /> Secure UPI / card via Razorpay · Renews monthly · Cancel anytime
      </div>
      <button onClick={close} style={{ display: "block", width: "100%", minHeight: 44, border: "none", background: "transparent", fontSize: 13.5, fontWeight: 600, color: T.ink, cursor: "pointer", fontFamily: "inherit" }}>
        Maybe later — free doubts reset at midnight
      </button>
    </BottomSheet>
  );
}

// The upgrade screen. currentPlanId: the student's plan; reason: why it opened (optional);
// onChoose(planId): start checkout; busyPlan: plan id whose checkout is starting;
// sheet: show it as a bottom sheet (phones).
// seasonCard: an optional <SeasonCard/> shown above the monthly plans.
export function PlansModal({ plans, currentPlanId, reason, onChoose, busyPlan, onClose, sheet, seasonCard }) {
  if (sheet) return <UpgradeSheet plans={plans} currentPlanId={currentPlanId} reason={reason} onChoose={onChoose} busyPlan={busyPlan} onClose={onClose} seasonCard={seasonCard} />;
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
          {reason || "Pick the plan that fits how you prepare."} Monthly plans renew monthly. Cancel anytime from Settings.
        </div>
        {seasonCard && <div style={{ maxWidth: 560, marginBottom: 14 }}>{seasonCard}</div>}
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
