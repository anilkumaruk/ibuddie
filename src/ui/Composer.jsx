import { useEffect, useRef, useState } from "react";
import { Plus, Camera, Mic, Phone, ArrowUp, ChevronDown, X, Loader2, Lock, Shapes } from "lucide-react";
import { T } from "../theme.js";
import { ModeBadge } from "../brand.jsx";

// The floating ask box (REDESIGN_SPEC.md §4). Row 1: the question. Row 2: attach, camera, mic,
// voice-language toggle and live call on the left; the model pill and the send button on the
// right. It only renders — sending, voice input and uploads stay in App.jsx.


// options: [{ key, label, note, locked? }] — note is a line under the name ("3/10 left today");
// a locked option shows a lock, and choosing it is App's cue to open the upgrade sheet.
// compact (phones): logo + arrow only. The full pill doesn't fit next to the icons and the send
// button on a ~360px screen and ended up covering the send button. The menu still shows names.
export function ModelPill({ value, label, options, onSelect, compact }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ position: "relative" }}>
      <button
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={compact ? `Answer mode: ${label}` : undefined}
        title={compact ? label : undefined}
        style={{
          display: "inline-flex", alignItems: "center", gap: compact ? 3 : 6, height: compact ? 32 : 28, padding: compact ? "0 6px 0 8px" : "0 8px 0 10px", borderRadius: 999, maxWidth: "100%",
          background: T.card, border: `1px solid ${T.rule2}`, fontSize: 12, fontWeight: 600, color: T.ink, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap",
        }}
      >
        <ModeBadge mode={value} size={16} />
        {!compact && <span style={{ maxWidth: 92, overflow: "hidden", textOverflow: "ellipsis" }}>{label}</span>}
        <ChevronDown size={13} color={T.ink3} style={{ transform: open ? "rotate(180deg)" : "none", transition: "transform .15s" }} />
      </button>
      {open && (
        <>
          <div onClick={() => setOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 39 }} />
          <div role="listbox" style={{ position: "absolute", bottom: "calc(100% + 8px)", right: 0, zIndex: 40, width: 220, background: T.card, border: `1px solid ${T.rule}`, borderRadius: 14, boxShadow: "0 8px 24px rgba(20,15,10,.14)", padding: 6 }}>
            {options.map((o) => (
              <button
                key={o.key}
                role="option"
                aria-selected={o.key === value}
                onClick={() => { onSelect(o.key); setOpen(false); }}
                style={{
                  display: "flex", alignItems: "center", gap: 10, width: "100%", minHeight: 44, padding: "7px 10px", borderRadius: 10, border: "none",
                  background: o.key === value ? T.sunk : "transparent", cursor: "pointer", fontFamily: "inherit", textAlign: "left",
                }}
              >
                <ModeBadge mode={o.key} size={22} style={o.locked ? { opacity: 0.5 } : undefined} />
                <span style={{ minWidth: 0, flex: 1 }}>
                  <span style={{ display: "block", fontSize: 13, fontWeight: 700, color: o.locked ? T.ink3 : T.ink }}>{o.label}</span>
                  {o.note && <span style={{ display: "block", fontSize: 11, color: T.ink3 }}>{o.note}</span>}
                </span>
                {o.locked && <Lock size={13} color={T.ink3} style={{ flexShrink: 0 }} />}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function IconButton({ label, onClick, active, children }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      style={{ width: 34, height: 36, borderRadius: 10, border: "none", background: active ? T.redSoft : "transparent", color: active ? T.red : T.ink2, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}
    >
      {children}
    </button>
  );
}

export default function Composer({
  value, onChange, onKeyDown, placeholder, onSend, canSend, sending,
  attachment, onRemoveAttachment, onAttach, onCamera, onDraw,
  recording, onMic, voiceLangLabel, onToggleVoiceLang, onCall,
  modelPill, compact, style,
}) {
  const ref = useRef(null);
  // Grow with the text, up to ~6 lines.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [value]);

  return (
    <div
      className="ibuddie-composer"
      style={{
        width: "100%", maxWidth: 760, margin: "0 auto", boxSizing: "border-box", background: T.card, border: `1px solid ${T.rule2}`,
        borderRadius: T.radius.xl, boxShadow: T.shadow.composer, padding: compact ? "10px 8px 8px" : "12px 12px 10px", ...style,
      }}
    >
      {attachment && (
        <div style={{ display: "inline-flex", alignItems: "center", gap: 8, background: T.sunk, borderRadius: 10, padding: "6px 6px 6px 8px", marginBottom: 8 }}>
          <img src={attachment.previewUrl} alt="Attached" style={{ width: 40, height: 40, borderRadius: 6, objectFit: "cover" }} />
          <span style={{ fontSize: 12, color: T.ink2 }}>Image attached</span>
          <button onClick={onRemoveAttachment} aria-label="Remove image" style={{ width: 32, height: 32, border: "none", background: "transparent", borderRadius: 8, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <X size={15} color={T.red} />
          </button>
        </div>
      )}
      <textarea
        ref={ref}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        rows={1}
        spellCheck={false}
        aria-label="Your question"
        style={{ display: "block", width: "100%", boxSizing: "border-box", minHeight: 44, border: "none", outline: "none", resize: "none", padding: "4px 4px 8px", fontFamily: T.font.body, fontSize: 15, lineHeight: "22px", color: T.ink, background: "transparent" }}
      />
      <div style={{ display: "flex", alignItems: "center", gap: 0, minWidth: 0 }}>
        <IconButton label="Attach an image" onClick={onAttach}><Plus size={18} /></IconButton>
        <IconButton label="Take a photo" onClick={onCamera}><Camera size={18} /></IconButton>
        {onDraw && <IconButton label="Draw a study diagram of what you typed" onClick={onDraw}><Shapes size={18} /></IconButton>}
        <IconButton label={recording ? "Stop voice input" : "Voice input"} onClick={onMic} active={recording}>
          <Mic size={18} style={{ animation: recording ? "pulse 1s infinite" : "none" }} />
        </IconButton>
        {/* Phones hide the language toggle for space; it's also in Settings → Voice. */}
        {onToggleVoiceLang && !compact && (
          <button
            onClick={onToggleVoiceLang}
            title="Voice input language"
            style={{ height: 26, padding: "0 7px", margin: "0 2px", borderRadius: 999, border: `1px solid ${T.rule2}`, background: "transparent", fontSize: 10.5, fontWeight: 700, color: T.ink3, cursor: "pointer", fontFamily: "inherit", flexShrink: 0 }}
          >
            {voiceLangLabel}
          </button>
        )}
        {onCall && <IconButton label="Talk live with iBuddie" onClick={onCall}><Phone size={17} /></IconButton>}
        <span style={{ flex: 1, minWidth: 4 }} />
        <span style={{ minWidth: 0, display: "flex" }}>{modelPill}</span>
        <button
          onClick={onSend}
          disabled={!canSend}
          aria-label="Ask"
          title="Ask"
          style={{
            width: 36, height: 36, marginLeft: 6, borderRadius: 12, border: "none", flexShrink: 0,
            background: canSend ? T.ink : T.rule, color: canSend ? T.paper : T.ink3,
            cursor: canSend ? "pointer" : "default", display: "flex", alignItems: "center", justifyContent: "center",
          }}
        >
          {sending ? <Loader2 size={17} style={{ animation: "spin 1s linear infinite" }} /> : <ArrowUp size={18} />}
        </button>
      </div>
    </div>
  );
}
