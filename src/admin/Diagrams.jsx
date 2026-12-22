import { useState } from "react";
import { Trash2, ExternalLink } from "lucide-react";
import { MUTED, BORDER, panel, input, fmtDate } from "../college/theme.js";
import { Button, ErrorNote } from "../college/ui.jsx";
import { callAdmin } from "./api.js";
import { useAdminData, PageHeader, Loading, Pill, Empty, Alert } from "./kit.jsx";

// Diagram library: study diagrams saved for reuse (api/_admin/diagrams.js). Anything wrong
// gets deleted here; the next student who asks for it gets a freshly drawn one.

export default function Diagrams() {
  const { data, error, busy, reload } = useAdminData("diagram-list");
  const [q, setQ] = useState("");
  const [acting, setActing] = useState("");
  const [err, setErr] = useState("");

  async function remove(item) {
    if (!window.confirm(`Delete "${item.name}" from the library? The next student who asks for it gets a newly drawn one.`)) return;
    setActing(item.key); setErr("");
    try { await callAdmin("diagram-delete", { key: item.key }); await reload(); } catch (e) { setErr(e.message); } finally { setActing(""); }
  }

  const items = (data?.items || []).filter((i) => !q || i.name.includes(q.toLowerCase().trim().replace(/\s+/g, "-")));
  return (
    <div>
      <PageHeader title="Diagram library" subtitle="Study diagrams saved for reuse — the next student asking for the same one gets it free." busy={busy} onRefresh={() => reload()}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search, e.g. heart" style={{ ...input, width: 200 }} />
      </PageHeader>
      <Alert tone="gold">
        Exact diagrams (rays, circuits, graphs, flowcharts) are drawn as SVG by iBuddie Mind; pictures (organs, apparatus) by the image model. Please check new ones now and then — a wrong diagram here is shown to every student who asks for it. Delete it and it's redrawn next time.
      </Alert>
      <ErrorNote>{err}</ErrorNote>
      {!data ? <Loading error={error} /> : items.length === 0 ? <div style={panel}><Empty>{data.total ? "Nothing matches that search." : "No diagrams saved yet. They appear here as students ask for them."}</Empty></div> : (
        <>
          <div style={{ fontSize: 12.5, color: MUTED, marginBottom: 10 }}>{data.total} saved{data.total > data.items.length ? ` · newest ${data.items.length} shown` : ""}</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 12 }}>
            {items.map((i) => (
              <div key={i.key} style={{ ...panel, padding: 10, display: "flex", flexDirection: "column", gap: 8 }}>
                <a href={i.url} target="_blank" rel="noreferrer" style={{ display: "block", background: "#fff", border: `1px solid ${BORDER}`, borderRadius: 8, aspectRatio: "4 / 3", overflow: "hidden" }}>
                  <img src={i.url} alt={i.name} loading="lazy" style={{ width: "100%", height: "100%", objectFit: "contain" }} />
                </a>
                <div style={{ fontSize: 12.5, fontWeight: 600, wordBreak: "break-word" }}>{i.name.replace(/-/g, " ")}</div>
                <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11.5, color: MUTED }}>
                  <Pill tone={i.type === "svg" ? "green" : "grey"}>{i.type === "svg" ? "exact" : "picture"}</Pill>
                  <span style={{ flex: 1 }}>{fmtDate(i.at)}</span>
                  <a href={i.url} target="_blank" rel="noreferrer" title="Open" style={{ color: MUTED }}><ExternalLink size={13} /></a>
                </div>
                <Button small variant="secondary" disabled={acting === i.key} onClick={() => remove(i)}><Trash2 size={12} /> Delete</Button>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
