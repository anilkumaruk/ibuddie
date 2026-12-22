import { useEffect, useState } from "react";
import { Plus, Trash2, ArrowUp, ArrowDown, Save, RotateCcw, Loader2 } from "lucide-react";
import { TEXT, MUTED, BORDER, panel, input, sectionTitle, fmtDate } from "../college/theme.js";
import { Button, ErrorNote, Field } from "../college/ui.jsx";
import { PAID_PLAN_IDS, PLAN_TONES, FEATURE_IDS, LIMIT_FEATURES, cleanPlan } from "../../lib/plans.js";
import { PlanCard } from "../PlanCards.jsx";
import { callAdmin } from "./api.js";
import { useAdminData, PageHeader, Loading, Alert, Pill } from "./kit.jsx";
import SeasonPassPanel from "./SeasonPass.jsx";
import TrialPanel from "./TrialPanel.jsx";

// Plans: edit the student subscription plans (name, price, card text, features, daily AI
// allowance) with a live preview of the pricing card. Saved to adminConfig/plans; the app
// picks changes up within ~5 minutes (CDN cache on /api/public?what=plans).

const clone = (x) => JSON.parse(JSON.stringify(x));

function PlanEditor({ plan, onChange, razorpay }) {
  const set = (k, v) => onChange({ ...plan, [k]: v });
  const setFeature = (i, patch) => set("features", plan.features.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  const move = (i, d) => {
    const next = [...plan.features];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    set("features", next);
  };
  let problem = "";
  try {
    cleanPlan(plan, plan.id);
  } catch (e) {
    problem = e.message;
  }
  const paid = PAID_PLAN_IDS.includes(plan.id);
  const rzpMatches = razorpay?.planId && razorpay.amount === Number(plan.price) * 100;

  return (
    <div style={{ ...panel, marginBottom: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
        <div style={{ ...sectionTitle, marginBottom: 0 }}>{plan.name || plan.id}</div>
        <code style={{ fontSize: 11.5, color: MUTED }}>{plan.id}</code>
        {paid && (rzpMatches
          ? <Pill tone="green" title={razorpay.planId}>Razorpay plan ready</Pill>
          : <Pill tone="gold">{razorpay?.planId ? "New price: a new Razorpay plan is made on save" : "Razorpay plan is made on save"}</Pill>)}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.25fr) minmax(260px, 1fr)", gap: 18 }} className="plans-grid">
        <div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Field label="Name"><input value={plan.name} onChange={(e) => set("name", e.target.value)} style={input} /></Field>
            <Field label="Price (₹ per month)">
              <input type="number" min={paid ? 1 : 0} value={plan.price} disabled={!paid} onChange={(e) => set("price", e.target.value === "" ? "" : Number(e.target.value))} style={input} />
            </Field>
            <Field label="Badge (top right)"><input value={plan.badge} onChange={(e) => set("badge", e.target.value)} style={input} /></Field>
            <Field label="Colour">
              <select value={plan.tone} onChange={(e) => set("tone", e.target.value)} style={input}>
                {PLAN_TONES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Tagline"><input value={plan.tagline} onChange={(e) => set("tagline", e.target.value)} style={input} /></Field>
          <Field label="Footer tag"><input value={plan.footer} onChange={(e) => set("footer", e.target.value)} style={input} /></Field>
          <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, color: TEXT, margin: "4px 0 12px" }}>
            <input type="checkbox" checked={plan.highlight} onChange={(e) => set("highlight", e.target.checked)} /> Highlight this card (coloured border)
          </label>

          <div style={{ fontSize: 12.5, fontWeight: 700, color: TEXT, margin: "6px 0 6px" }}>AI allowances (enforced by the server)</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            {FEATURE_IDS.map((k) => (
              <Field key={k} label={`${LIMIT_FEATURES[k].many[0].toUpperCase()}${LIMIT_FEATURES[k].many.slice(1)} / ${LIMIT_FEATURES[k].period}`} hint={Number(plan.limits?.[k]) === 0 ? "0 = not included" : undefined}>
                <input type="number" min={0} value={plan.limits?.[k] ?? 0} onChange={(e) => set("limits", { ...plan.limits, [k]: e.target.value === "" ? "" : Number(e.target.value) })} style={input} />
              </Field>
            ))}
          </div>

          {paid && (
            <Field label="Monthly AI cost cap per student (₹)" hint="Above this, Mind doubts are answered by Spark and diagrams pause until the 1st. Students never see it. 0 = no cap.">
              <input type="number" min={0} value={plan.costCap ?? 0} onChange={(e) => set("costCap", e.target.value === "" ? "" : Number(e.target.value))} style={input} />
            </Field>
          )}

          <div style={{ fontSize: 12.5, fontWeight: 700, color: TEXT, margin: "6px 0 6px" }}>Features on the card</div>
          {plan.features.map((f, i) => (
            <div key={i} style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 6 }}>
              <input value={f.text} onChange={(e) => setFeature(i, { text: e.target.value })} style={{ ...input, flex: 1 }} />
              <label title="Shows a 'Coming soon' tag" style={{ display: "flex", gap: 4, alignItems: "center", fontSize: 11.5, color: MUTED, whiteSpace: "nowrap" }}>
                <input type="checkbox" checked={f.soon} onChange={(e) => setFeature(i, { soon: e.target.checked })} /> Soon
              </label>
              <Button small variant="ghost" onClick={() => move(i, -1)} disabled={i === 0}><ArrowUp size={13} /></Button>
              <Button small variant="ghost" onClick={() => move(i, 1)} disabled={i === plan.features.length - 1}><ArrowDown size={13} /></Button>
              <Button small variant="ghost" onClick={() => set("features", plan.features.filter((_, j) => j !== i))}><Trash2 size={13} /></Button>
            </div>
          ))}
          <Button small variant="secondary" onClick={() => set("features", [...plan.features, { text: "", soon: false }])}><Plus size={13} /> Add feature</Button>
          {problem && <div style={{ marginTop: 10 }}><ErrorNote>{problem}</ErrorNote></div>}
        </div>
        <div>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: MUTED, marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.04em" }}>Preview</div>
          <PlanCard plan={{ ...plan, price: Number(plan.price) || 0, features: plan.features.filter((f) => f.text.trim()) }} compact />
        </div>
      </div>
    </div>
  );
}

export default function Plans() {
  const { data, error, busy, reload, setData } = useAdminData("plans");
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saved, setSaved] = useState("");

  useEffect(() => {
    if (data) setDraft(clone(data.plans));
  }, [data]);

  if (!data || !draft) return <><PageHeader title="Plans" /><Loading error={error} /></>;

  const dirty = JSON.stringify(draft) !== JSON.stringify(data.plans);
  const priceChanges = draft.filter((p) => PAID_PLAN_IDS.includes(p.id) && Number(p.price) !== data.plans.find((o) => o.id === p.id).price);
  let invalid = "";
  for (const p of draft) {
    try { cleanPlan(p, p.id); } catch (e) { invalid ||= e.message; }
  }

  async function save() {
    if (priceChanges.length && !window.confirm(
      `Change ${priceChanges.map((p) => `${p.name} to ₹${p.price}`).join(", ")}?\n\nNew students pay the new price. Students already subscribed keep paying their current price until they cancel. A new Razorpay plan is created for each new price.`,
    )) return;
    setSaving("save");
    setSaveError("");
    setSaved("");
    try {
      const res = await callAdmin("plan-save", { plans: Object.fromEntries(draft.map((p) => [p.id, p])) });
      setData(res);
      setSaved("Saved. Students see the change within about 5 minutes.");
    } catch (e) {
      setSaveError(e.message);
    } finally {
      setSaving("");
    }
  }

  async function reset() {
    if (!window.confirm("Put every plan back to the built-in version (names, prices, features, AI limits)?")) return;
    setSaving("reset");
    setSaveError("");
    setSaved("");
    try {
      setData(await callAdmin("plan-reset"));
      setSaved("Back to the built-in plans.");
    } catch (e) {
      setSaveError(e.message);
    } finally {
      setSaving("");
    }
  }

  return (
    <div>
      <style>{`@media (max-width: 900px) { .plans-grid { grid-template-columns: 1fr !important; } }`}</style>
      <PageHeader title="Plans" subtitle="Student subscription plans: prices, what each card says, and daily AI allowance." busy={busy} onRefresh={reload}>
        {dirty && <Button variant="secondary" onClick={() => setDraft(clone(data.plans))} disabled={!!saving}>Discard changes</Button>}
        <Button variant="secondary" onClick={reset} disabled={!!saving}>{saving === "reset" ? <Loader2 size={14} className="spin" /> : <RotateCcw size={14} />} Reset to built-in</Button>
        <Button onClick={save} disabled={!dirty || !!invalid || !!saving}>{saving === "save" ? <Loader2 size={14} className="spin" /> : <Save size={14} />} Save plans</Button>
      </PageHeader>
      <Alert tone="gold">
        What a plan unlocks in the app today is its <b>daily AI doubt allowance</b> and live voice calls (any paid plan). Features are what the card says; tick <b>Soon</b> for ones not built yet.
        Changing a price creates a new Razorpay plan: new students pay the new price, and current subscribers keep their old price until they cancel.
      </Alert>
      <ErrorNote>{saveError}</ErrorNote>
      {saved && <div style={{ fontSize: 13, color: "#2F6B4A", marginBottom: 10 }}>{saved}</div>}
      {data.updatedAt && <div style={{ fontSize: 12, color: MUTED, marginBottom: 10 }}>Last saved {fmtDate(data.updatedAt, true)}{data.updatedBy ? ` by ${data.updatedBy}` : ""}.</div>}
      <TrialPanel plans={data.plans} />
      <SeasonPassPanel plans={data.plans} />
      {draft.map((p, i) => (
        <PlanEditor key={p.id} plan={p} razorpay={data.razorpay?.[p.id]} onChange={(next) => setDraft(draft.map((x, j) => (j === i ? next : x)))} />
      ))}
      <div style={{ fontSize: 12, color: MUTED, borderTop: `1px solid ${BORDER}`, paddingTop: 10 }}>
        Older Haiku Pro and Sonnet Pro subscriptions keep working until they end: Haiku Pro counts as Starter, Sonnet Pro as Pro.
      </div>
    </div>
  );
}
