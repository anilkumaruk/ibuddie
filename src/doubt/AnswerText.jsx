import { Check } from "lucide-react";
import { T } from "../theme.js";
import { renderFormula } from "../renderFormula.jsx";

// Lays out an AI answer the way the redesign shows it (REDESIGN_SPEC.md §5, page 6 #3):
// formula lines in a mono block with a gold edge, numbered steps, and a green exam tip.
// The API returns plain text, so this reads structure from the text itself; anything it
// doesn't recognise is shown as an ordinary paragraph, so an odd answer never breaks.
// Runs on every streamed chunk, so it stays a cheap single pass.

const STEP = /^\s*(?:step\s*)?(\d{1,2})[.):]\s+(.+)$/i;
const BULLET = /^\s*[-•*]\s+(.+)$/;
const TIP = /^\s*((?:neet|jee|kcet|board|exam|pro|quick)\s*tip|tip|remember|key point|shortcut)\s*[:\-–—]\s*(.+)$/i;
const LABELLED_FORMULA = /^\s*(?:formula|equation)\s*[:\-–—]\s*(.+)$/i;

function isFormula(line) {
  const s = line.trim();
  if (s.length < 3 || s.length > 70 || !s.includes("=") || s.endsWith(":")) return false;
  const words = s.match(/[A-Za-z]{4,}/g) || [];
  return words.length <= 2;
}

// **bold** → <strong>; everything else as plain text.
function inline(text, keyBase) {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  return parts.map((p, i) => (i % 2 ? <strong key={`${keyBase}-${i}`} style={{ fontWeight: 700 }}>{p}</strong> : p));
}

function parse(text) {
  const blocks = [];
  let para = [];
  const flush = () => {
    if (para.length) blocks.push({ type: "p", text: para.join("\n") });
    para = [];
  };
  for (const line of text.split("\n")) {
    if (!line.trim()) { flush(); continue; }
    let m;
    if ((m = LABELLED_FORMULA.exec(line))) { flush(); blocks.push({ type: "formula", text: m[1].trim() }); continue; }
    if ((m = TIP.exec(line))) { flush(); blocks.push({ type: "tip", label: m[1], text: m[2] }); continue; }
    if ((m = STEP.exec(line))) {
      flush();
      const last = blocks[blocks.length - 1];
      if (last?.type === "steps") last.items.push({ n: m[1], text: m[2] });
      else blocks.push({ type: "steps", items: [{ n: m[1], text: m[2] }] });
      continue;
    }
    if ((m = BULLET.exec(line))) {
      flush();
      const last = blocks[blocks.length - 1];
      if (last?.type === "bullets") last.items.push(m[1]);
      else blocks.push({ type: "bullets", items: [m[1]] });
      continue;
    }
    if (isFormula(line)) { flush(); blocks.push({ type: "formula", text: line.trim() }); continue; }
    para.push(line.trim());
  }
  flush();
  return blocks;
}

export default function AnswerText({ text }) {
  return parse(text).map((b, i) => {
    if (b.type === "formula") {
      return (
        <div key={i} style={{ fontFamily: T.font.mono, fontSize: 14, lineHeight: "22px", color: T.ink, background: T.paper, borderLeft: `3px solid ${T.gold}`, borderRadius: "4px 10px 10px 4px", padding: "9px 14px", margin: "8px 0", overflowX: "auto", whiteSpace: "nowrap" }}>
          {renderFormula(b.text)}
        </div>
      );
    }
    if (b.type === "steps") {
      return (
        <ol key={i} style={{ listStyle: "none", padding: 0, margin: "8px 0", display: "flex", flexDirection: "column", gap: 8 }}>
          {b.items.map((it, j) => (
            <li key={j} style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
              <span style={{ width: 22, height: 22, borderRadius: 6, background: T.goldSoft, color: T.goldDark, fontSize: 11.5, fontWeight: 700, fontFamily: T.font.mono, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, marginTop: 1 }}>{it.n}</span>
              <span style={{ flex: 1, minWidth: 0 }}>{inline(it.text, `${i}-${j}`)}</span>
            </li>
          ))}
        </ol>
      );
    }
    if (b.type === "bullets") {
      return (
        <ul key={i} style={{ margin: "6px 0", paddingLeft: 20, display: "flex", flexDirection: "column", gap: 4 }}>
          {b.items.map((it, j) => <li key={j}>{inline(it, `${i}-${j}`)}</li>)}
        </ul>
      );
    }
    if (b.type === "tip") {
      return (
        <div key={i} style={{ display: "flex", gap: 8, alignItems: "flex-start", background: T.greenSoft, color: T.green, borderRadius: 12, padding: "10px 12px", margin: "10px 0", fontSize: 14, lineHeight: "21px" }}>
          <Check size={15} style={{ flexShrink: 0, marginTop: 3 }} />
          <span><strong style={{ fontWeight: 700, textTransform: "capitalize" }}>{b.label}:</strong> {inline(b.text, i)}</span>
        </div>
      );
    }
    return <p key={i} style={{ margin: "0 0 10px", whiteSpace: "pre-wrap" }}>{inline(b.text, i)}</p>;
  });
}
