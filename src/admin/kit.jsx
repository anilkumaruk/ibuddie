import { useState, useEffect, useCallback, useRef } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { TEXT, MUTED, BORDER, PAPER, GREEN, RED, RED_SOFT, RED_LINE, GOLD, INK } from "../college/theme.js";
import { Button, ErrorNote } from "../college/ui.jsx";
import { callAdmin } from "./api.js";

// Small pieces shared by the admin pages.

// Loads `action` on mount (and when deps change). Returns { data, error, busy, reload }.
export function useAdminData(action, payload = {}, deps = []) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const payloadRef = useRef(payload);
  payloadRef.current = payload;
  const reload = useCallback(async (extra = {}) => {
    setBusy(true);
    setError("");
    try {
      setData(await callAdmin(action, { ...payloadRef.current, ...extra }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }, [action]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { reload(); }, [reload, ...deps]);
  return { data, error, busy, reload, setData };
}

export function PageHeader({ title, subtitle, busy, onRefresh, children }) {
  return (
    <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12, marginBottom: 16, flexWrap: "wrap" }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 22, fontWeight: 800, color: TEXT }}>{title}</div>
        {subtitle && <div style={{ fontSize: 13, color: MUTED, marginTop: 4 }}>{subtitle}</div>}
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {children}
        {onRefresh && <Button variant="secondary" onClick={() => onRefresh()} disabled={busy}>{busy ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />} Refresh</Button>}
      </div>
    </div>
  );
}

export function Loading({ error }) {
  if (error) return <ErrorNote>{error}</ErrorNote>;
  return <div style={{ padding: 40, textAlign: "center" }}><Loader2 size={22} color={MUTED} className="spin" /></div>;
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div style={{ display: "flex", gap: 4, borderBottom: `1px solid ${BORDER}`, marginBottom: 16, overflowX: "auto" }}>
      {tabs.map((t) => {
        const active = t.key === value;
        return (
          <button key={t.key} onClick={() => onChange(t.key)} style={{
            border: "none", background: "none", padding: "10px 14px", fontSize: 13.5, fontWeight: active ? 700 : 500, cursor: "pointer",
            color: active ? TEXT : MUTED, borderBottom: `2px solid ${active ? INK : "transparent"}`, marginBottom: -1, whiteSpace: "nowrap",
          }}>
            {t.label}{t.count ? <span style={{ marginLeft: 6, fontSize: 11.5, background: PAPER, borderRadius: 999, padding: "1px 7px" }}>{t.count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

const TONES = {
  green: { color: GREEN, background: "#EEF6F0" },
  red: { color: RED, background: RED_SOFT, border: RED_LINE },
  gold: { color: GOLD, background: "#FBF5E4" },
  grey: { color: MUTED, background: PAPER },
  ink: { color: "#FFFFFF", background: INK },
};

export function Pill({ tone = "grey", children, title }) {
  const t = TONES[tone] || TONES.grey;
  return <span title={title} style={{ display: "inline-block", fontSize: 11.5, fontWeight: 600, color: t.color, background: t.background, borderRadius: 999, padding: "2px 8px", whiteSpace: "nowrap" }}>{children}</span>;
}

export function Empty({ children }) {
  return <div style={{ padding: 28, textAlign: "center", fontSize: 13, color: MUTED }}>{children}</div>;
}

export function Alert({ tone = "red", children }) {
  const t = tone === "red" ? { color: RED, background: RED_SOFT, border: `1px solid ${RED_LINE}` } : { color: GOLD, background: "#FBF5E4", border: "1px solid #EADBB0" };
  return <div style={{ ...t, borderRadius: 12, padding: "10px 14px", fontSize: 13, marginBottom: 14, lineHeight: 1.45 }}>{children}</div>;
}

export function downloadText(filename, text, type = "text/csv;charset=utf-8") {
  // BOM so Excel opens UTF-8 names (Kannada, Hindi) correctly.
  const blob = new Blob(["﻿", text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const pct = (x) => (x == null ? "–" : `${Math.round(x * 100)}%`);
export const usd = (x) => `$${(x || 0) < 10 ? (x || 0).toFixed(2) : Math.round(x || 0).toLocaleString("en-IN")}`;
export const inr = (x) => `₹${Math.round(x || 0).toLocaleString("en-IN")}`;
export const num = (x) => (x == null ? "–" : Number(x).toLocaleString("en-IN"));

export function Row({ label, children }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "8px 0", borderTop: `1px solid ${BORDER}`, fontSize: 13 }}>
      <span style={{ color: MUTED }}>{label}</span><span style={{ color: TEXT, textAlign: "right", wordBreak: "break-word" }}>{children}</span>
    </div>
  );
}
