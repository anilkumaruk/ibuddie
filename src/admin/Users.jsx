import { useState, useEffect, useCallback } from "react";
import { Loader2, Search, RefreshCw, Download, Gift, Ban, CheckCircle2 } from "lucide-react";
import { TEXT, MUTED, BORDER, PAPER, GREEN, RED, panel, input, fmtDate, timeAgo, sectionTitle } from "../college/theme.js";
import { Button, ErrorNote, Modal } from "../college/ui.jsx";
import { callAdmin } from "./api.js";
import { downloadText } from "./kit.jsx";
import { PAID_PLAN_IDS, PLAN_LABELS } from "../../lib/plans.js";

// Users: every Firebase Auth account, searchable, with a detail view of the student's
// subscription, streak and college. From the detail view the team can turn an account off,
// or give / extend / take away free Pro. Listing costs no Firestore reads; opening a student
// costs two or three.

const TIER_LABEL = PLAN_LABELS;

function ProControls({ uid, subs, onChanged }) {
  const [tier, setTier] = useState("pro");
  const [days, setDays] = useState(30);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const current = subs[tier];
  const active = current?.active && current.expiresAt > Date.now();
  async function run(kind) {
    if (kind === "revoke" && !window.confirm(`Take away ${TIER_LABEL[tier]} now? If they pay through Razorpay, also cancel it on the Payments page or it will renew.`)) return;
    setBusy(kind);
    setError("");
    try {
      await callAdmin("user-pro", { uid, tier, days: Number(days), revoke: kind === "revoke" });
      onChanged();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  }
  return (
    <div style={{ marginTop: 16, padding: 14, background: "#FFFFFF", border: `1px solid ${BORDER}`, borderRadius: 12 }}>
      <div style={sectionTitle}><Gift size={14} style={{ verticalAlign: -2, marginRight: 6 }} />Free plan access</div>
      <ErrorNote>{error}</ErrorNote>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <select value={tier} onChange={(e) => setTier(e.target.value)} style={{ ...input, width: "auto" }}>
          {PAID_PLAN_IDS.map((id) => <option key={id} value={id}>{PLAN_LABELS[id]}</option>)}
        </select>
        <select value={days} onChange={(e) => setDays(e.target.value)} style={{ ...input, width: "auto" }}>
          {[7, 14, 30, 90, 180, 365].map((n) => <option key={n} value={n}>{n} days</option>)}
        </select>
        <Button small onClick={() => run("grant")} disabled={!!busy}>{busy === "grant" ? <Loader2 size={13} className="spin" /> : null}{active ? "Extend" : "Give"}</Button>
        {active && <Button small variant="danger" onClick={() => run("revoke")} disabled={!!busy}>Take away</Button>}
      </div>
      <div style={{ fontSize: 12, color: MUTED, marginTop: 8 }}>
        {active ? `${TIER_LABEL[tier]} until ${fmtDate(current.expiresAt, true)}${current.subscriptionId ? " (paid via Razorpay — extending adds days on top)" : ""}.` : `No ${TIER_LABEL[tier]} right now. Free days start today.`}
      </div>
    </div>
  );
}

// Latest questions from the student's saved chats, and what they did recently.
function Activity({ uid }) {
  const [a, setA] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => { callAdmin("user-activity", { uid }).then(setA).catch((e) => setError(e.message)); }, [uid]);
  const when = (at) => (at ? timeAgo(at) : "");
  const head = (t) => <div style={{ ...sectionTitle, marginTop: 18, marginBottom: 6 }}>{t}</div>;
  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!a) return <div style={{ padding: 14, textAlign: "center" }}><Loader2 size={16} color={MUTED} className="spin" /></div>;
  return (
    <div>
      {head("Recent questions")}
      {a.questions.length === 0 ? (
        <div style={{ fontSize: 13, color: MUTED }}>No saved chats.</div>
      ) : a.questions.map((q, i) => (
        <div key={i} style={{ padding: "8px 0", borderTop: `1px solid ${BORDER}` }}>
          <div style={{ fontSize: 13, color: TEXT, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{q.text}</div>
          <div style={{ fontSize: 11.5, color: MUTED, marginTop: 2 }}>{[q.subject, q.photo && "with a photo", when(q.at)].filter(Boolean).join(" · ")}</div>
        </div>
      ))}
      {head("Weak chapters")}
      {a.weak.tests === 0 ? (
        <div style={{ fontSize: 13, color: MUTED }}>No mock tests yet.</div>
      ) : (
        <div style={{ fontSize: 13 }}>
          {a.weak.weakChapters.length === 0 ? (
            <div style={{ color: MUTED }}>No chapter below 70% in chapter tests.</div>
          ) : a.weak.weakChapters.map((c, i) => (
            <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "6px 0", borderTop: `1px solid ${BORDER}` }}>
              <span style={{ color: TEXT }}>{c.chapter}{c.subject ? <span style={{ color: MUTED }}> · {c.subject}</span> : null}</span>
              <span style={{ color: c.pct < 40 ? RED : TEXT, fontWeight: 600, whiteSpace: "nowrap" }}>{c.pct}%<span style={{ color: MUTED, fontWeight: 400 }}> · {c.tests} test{c.tests > 1 ? "s" : ""}</span></span>
            </div>
          ))}
          {a.weak.wrongTopics.length > 0 && (
            <div style={{ color: MUTED, marginTop: 8 }}>Often wrong: <span style={{ color: TEXT }}>{a.weak.wrongTopics.map((t) => `${t.topic} (${t.n})`).join(", ")}</span></div>
          )}
          <div style={{ color: MUTED, marginTop: 6 }}>Last scores: {a.weak.recent.map((r) => `${r.score}/${r.total}`).join(" · ")} <span>({a.weak.tests} tests)</span></div>
        </div>
      )}
      {head("Recent actions")}
      {a.events.length === 0 ? (
        <div style={{ fontSize: 13, color: MUTED }}>Nothing recorded yet.</div>
      ) : a.events.slice(0, 15).map((e, i) => (
        <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "6px 0", borderTop: `1px solid ${BORDER}`, fontSize: 13 }}>
          <span style={{ color: e.limit ? RED : TEXT }}>{e.label}{e.n > 1 ? ` ×${e.n}` : ""}</span>
          <span style={{ color: MUTED, whiteSpace: "nowrap" }}>{e.inr ? `₹${e.inr.toFixed(2)} · ` : ""}{when(e.at)}</span>
        </div>
      ))}
      <div style={{ fontSize: 12, color: MUTED, marginTop: 10 }}>
        This month: {a.month.calls} AI calls · ₹{a.month.inr.toFixed(2)}{a.month.lastAt ? ` · last ${when(a.month.lastAt)}` : ""}
      </div>
    </div>
  );
}

export function Detail({ uid, onClose, onUserChanged = () => {} }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => callAdmin("user-detail", { uid }).then(setD).catch((e) => setError(e.message)), [uid]);
  useEffect(() => { load(); }, [load]);
  const subs = d ? Object.entries(d.subscriptions || {}) : [];
  async function toggleDisabled() {
    const off = !d.user.disabled;
    if (off && !window.confirm("Turn off this account? They're signed out within the hour and can't sign in again until you turn it back on.")) return;
    setBusy(true);
    setError("");
    try {
      const r = await callAdmin("user-disable", { uid, disabled: off });
      setD((x) => ({ ...x, user: r.user }));
      onUserChanged(r.user);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const row = (label, value) => (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "8px 0", borderTop: `1px solid ${BORDER}`, fontSize: 13 }}>
      <span style={{ color: MUTED }}>{label}</span><span style={{ color: TEXT, textAlign: "right", wordBreak: "break-all" }}>{value}</span>
    </div>
  );
  return (
    <Modal title={d?.user.name || d?.user.email || d?.user.phone || "Student"} onClose={onClose} width={560}>
      <ErrorNote>{error}</ErrorNote>
      {!d && !error && <div style={{ padding: 20, textAlign: "center" }}><Loader2 size={18} color={MUTED} className="spin" /></div>}
      {d && (
        <div>
          {row("Email", d.user.email || "–")}
          {row("Phone", d.user.phone || "–")}
          {row("Signs in with", d.user.method)}
          {row("Joined", fmtDate(d.user.createdAt, true) || "–")}
          {row("Last seen", d.user.lastSeenAt ? timeAgo(d.user.lastSeenAt) : "–")}
          {row("Subscription", subs.filter(([, s]) => s?.active).map(([k, s]) => `${PLAN_LABELS[k] || k}${s.expiresAt ? ` until ${fmtDate(s.expiresAt, true)}` : ""}`).join(", ") || "Free")}
          {row("Study streak", d.streak ? `${d.streak.current || 0} days (best ${d.streak.longest || 0})` : "–")}
          {row("Activity", d.stats ? `${d.stats.xp} XP · ${d.stats.doubts} doubts asked · ${d.stats.tests} tests` : "–")}
          {row("College", d.college ? `${d.college.role} · ${d.college.name || d.college.collegeId}${d.college.status !== "approved" ? ` (${d.college.status})` : ""}` : "–")}
          {row("Account", d.user.disabled ? <span style={{ color: RED, fontWeight: 600 }}>Turned off</span> : <span style={{ color: GREEN }}>Active</span>)}
          {row("User ID", <span style={{ fontFamily: "ui-monospace, Menlo, monospace", fontSize: 11.5 }}>{d.user.uid}</span>)}
          <div style={{ ...sectionTitle, marginTop: 18, marginBottom: 6 }}>Plan history</div>
          {(d.planHistory || []).length === 0 ? (
            <div style={{ fontSize: 13, color: MUTED }}>Free plan only. No trial, payment or free days yet.</div>
          ) : d.planHistory.map((h, i) => (
            <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "7px 0", borderTop: `1px solid ${BORDER}`, fontSize: 13 }}>
              <span style={{ color: TEXT }}>
                <b>{h.kind}</b>{h.plan ? ` · ${h.plan}` : ""}{h.amount ? ` · ₹${h.amount.toLocaleString("en-IN")}` : ""}
                {h.by ? <span style={{ color: MUTED }}> · by {h.by}</span> : null}
                {h.status ? <span style={{ color: MUTED }}> · {h.status}</span> : null}
              </span>
              <span style={{ color: h.state === "active" ? GREEN : MUTED, whiteSpace: "nowrap", textAlign: "right" }}>
                {h.from ? `${fmtDate(h.from, true)} → ` : ""}{h.until ? fmtDate(h.until, true) : "–"}{h.state === "active" ? " · active" : " · ended"}
              </span>
            </div>
          ))}
          {d.user.method !== "Guest" && <ProControls uid={uid} subs={d.subscriptions || {}} onChanged={load} />}
          <Activity uid={uid} />
          <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 14 }}>
            <Button variant={d.user.disabled ? "secondary" : "danger"} small onClick={toggleDisabled} disabled={busy}>
              {busy ? <Loader2 size={13} className="spin" /> : d.user.disabled ? <CheckCircle2 size={13} /> : <Ban size={13} />}
              {d.user.disabled ? "Turn account back on" : "Turn off account"}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

export default function Users({ isMobile }) {
  const [query, setQuery] = useState("");
  const [guests, setGuests] = useState(false);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(null);
  const [exporting, setExporting] = useState(false);

  async function exportCsv() {
    setExporting(true);
    setError("");
    try {
      const r = await callAdmin("users-csv", { query, includeGuests: guests });
      downloadText(r.filename, r.csv);
    } catch (e) {
      setError(e.message);
    } finally {
      setExporting(false);
    }
  }

  const load = useCallback(async (q, g) => {
    setBusy(true);
    setError("");
    try {
      setData(await callAdmin("users", { query: q, includeGuests: g }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(() => load(query, guests), query ? 300 : 0);
    return () => clearTimeout(t);
  }, [query, guests, load]);

  return (
    <div>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12, marginBottom: 16 }}>
        <div>
          <div style={{ fontSize: 22, fontWeight: 800, color: TEXT }}>Users</div>
          <div style={{ fontSize: 13, color: MUTED, marginTop: 4 }}>{data ? `${data.matched.toLocaleString("en-IN")} of ${data.total.toLocaleString("en-IN")} ${guests ? "accounts" : "students"}${data.matched > data.users.length ? ` · showing newest ${data.users.length}` : ""}` : "Loading…"}</div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <Button variant="secondary" onClick={exportCsv} disabled={exporting || !data} >{exporting ? <Loader2 size={14} className="spin" /> : <Download size={14} />} Export CSV</Button>
          <Button variant="secondary" onClick={() => load(query, guests)} disabled={busy}>{busy ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />} Refresh</Button>
        </div>
      </div>

      <div style={panel}>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
          <div style={{ position: "relative", flex: 1, minWidth: 200 }}>
            <Search size={14} color={MUTED} style={{ position: "absolute", left: 10, top: 11 }} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, email, phone or user ID" style={{ ...input, paddingLeft: 30 }} />
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: TEXT, cursor: "pointer" }}>
            <input type="checkbox" checked={guests} onChange={(e) => setGuests(e.target.checked)} /> Include guest sessions
          </label>
        </div>
        <ErrorNote>{error}</ErrorNote>

        {!isMobile && (
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0,2fr) minmax(0,1.6fr) 90px 110px 100px", gap: 12, fontSize: 11.5, fontWeight: 700, color: MUTED, padding: "8px 0", borderBottom: `1px solid ${BORDER}` }}>
            <span>Name</span><span>Email / phone</span><span>Sign-in</span><span>Joined</span><span>Last seen</span>
          </div>
        )}
        {data?.users.map((u) => (
          <div key={u.uid} onClick={() => setOpen(u.uid)} style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr auto" : "minmax(0,2fr) minmax(0,1.6fr) 90px 110px 100px", gap: 12, padding: "10px 0", borderBottom: `1px solid ${BORDER}`, fontSize: 13, cursor: "pointer", alignItems: "center" }}>
            <span style={{ color: TEXT, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {u.name || <span style={{ color: MUTED, fontWeight: 400 }}>No name</span>}
              {u.disabled && <span style={{ fontSize: 11, color: RED, marginLeft: 6 }}>(turned off)</span>}
              {isMobile && <div style={{ fontSize: 12, color: MUTED, fontWeight: 400 }}>{u.email || u.phone}</div>}
            </span>
            {!isMobile && <span style={{ color: MUTED, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{u.email || u.phone || "–"}</span>}
            <span style={{ fontSize: 12, color: u.method === "Guest" ? MUTED : TEXT }}><span style={{ background: PAPER, borderRadius: 6, padding: "2px 7px" }}>{u.method}</span></span>
            {!isMobile && <span style={{ color: MUTED }}>{fmtDate(u.createdAt, true)}</span>}
            {!isMobile && <span style={{ color: u.lastSeenAt && Date.now() - u.lastSeenAt < 86400000 ? GREEN : MUTED }}>{timeAgo(u.lastSeenAt) || "–"}</span>}
          </div>
        ))}
        {data && data.users.length === 0 && <div style={{ padding: 24, textAlign: "center", fontSize: 13, color: MUTED }}>No users match.</div>}
      </div>
      {open && <Detail uid={open} onClose={() => setOpen(null)} onUserChanged={(u) => setData((x) => x && { ...x, users: x.users.map((r) => (r.uid === u.uid ? u : r)) })} />}
    </div>
  );
}
