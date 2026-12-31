import { useState } from "react";
import { X } from "lucide-react";

// The home poster card (admin panel → Home poster), at the top of the Doubt Desk home until
// the student starts their first chat or closes it (src/usePoster.js).

export default function HomePoster({ poster, compact, onClose }) {
  const [failed, setFailed] = useState(false);
  if (!poster || failed) return null;
  return (
    <div style={{ position: "relative", width: "100%", maxWidth: compact ? 440 : 340, margin: compact ? "0 auto 16px" : "0 auto 18px" }}>
      <img
        src={poster.url}
        alt={poster.alt || "iBuddie poster"}
        width={poster.width}
        height={poster.height}
        onError={() => setFailed(true)}
        style={{ display: "block", width: "100%", height: "auto", aspectRatio: `${poster.width} / ${poster.height}`, borderRadius: 18, boxShadow: "0 10px 28px rgba(74,10,30,0.22)", background: "#4A0A1E" }}
      />
      <button
        onClick={() => onClose(poster.id)}
        aria-label="Close poster"
        style={{ position: "absolute", top: 10, right: 10, width: 32, height: 32, borderRadius: 16, border: "none", background: "rgba(0,0,0,0.45)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}
      >
        <X size={17} />
      </button>
    </div>
  );
}
