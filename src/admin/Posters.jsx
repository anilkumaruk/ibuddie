import { useState, useRef } from "react";
import { Loader2, Upload, Trash2, Eye, EyeOff, ImagePlus } from "lucide-react";
import { TEXT, MUTED, BORDER, panel, input, fmtDate } from "../college/theme.js";
import { Button, ErrorNote, Field } from "../college/ui.jsx";
import { POSTER_TYPES, POSTER_WIDTH, POSTER_RECOMMENDED, POSTER_MAX_BYTES } from "../../lib/poster.js";
import { callAdmin } from "./api.js";
import { CORS_HELP } from "./uploader.js";
import { useAdminData, PageHeader, Loading, Pill, Empty } from "./kit.jsx";

// Home poster (lib/poster.js): a festival or announcement image at the top of the student's
// Doubt Desk home, until they start their first chat or close it. The newest poster that's
// switched on is the one students see. Changes reach students within ~5 minutes (CDN cache).

const kb = (b) => `${Math.max(1, Math.round((b || 0) / 1024))} KB`;

// Shrinks the picked image to POSTER_WIDTH wide (never enlarges) as WebP, or JPEG where the
// browser can't make WebP, so students download ~150 KB instead of a multi-MB original.
async function prepareImage(file) {
  if (!Object.hasOwn(POSTER_TYPES, file.type)) throw new Error("Pick a JPG, PNG or WebP image.");
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, POSTER_WIDTH / img.naturalWidth);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    let blob = await new Promise((r) => canvas.toBlob(r, "image/webp", 0.88));
    if (!blob || blob.type !== "image/webp") blob = await new Promise((r) => canvas.toBlob(r, "image/jpeg", 0.88));
    if (!blob) throw new Error("This browser couldn't read the image.");
    if (blob.size > POSTER_MAX_BYTES) throw new Error("The image is still over 3 MB after resizing. Export a smaller one.");
    return { blob, width: canvas.width, height: canvas.height, preview: URL.createObjectURL(blob) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function putImage(url, blob) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", blob.type);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Storage refused the upload (${xhr.status}).`)));
    xhr.onerror = () => reject(new Error(CORS_HELP));
    xhr.send(blob);
  });
}

function Uploader({ onDone }) {
  const fileRef = useRef(null);
  const [picked, setPicked] = useState(null); // prepareImage() result
  const [alt, setAlt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function pick(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError("");
    try {
      if (picked) URL.revokeObjectURL(picked.preview);
      setPicked(await prepareImage(file));
      if (!alt) setAlt(file.name.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ").slice(0, 140));
    } catch (err) {
      setError(err.message);
    }
  }

  async function upload() {
    setBusy(true);
    setError("");
    try {
      const { id, url } = await callAdmin("poster-upload-url", { contentType: picked.blob.type });
      await putImage(url, picked.blob);
      await callAdmin("poster-save", { id, contentType: picked.blob.type, width: picked.width, height: picked.height, alt });
      URL.revokeObjectURL(picked.preview);
      setPicked(null);
      setAlt("");
      onDone();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ ...panel, marginBottom: 16 }}>
      <div style={{ fontSize: 15, fontWeight: 700, color: TEXT, marginBottom: 4 }}>Upload a poster</div>
      <div style={{ fontSize: 13, color: MUTED, marginBottom: 12 }}>
        Best size: <b>{POSTER_RECOMMENDED}</b> portrait, or a square 1080 × 1080. JPG, PNG or WebP. It's shrunk to {POSTER_WIDTH} px wide before upload, and it goes live for students as soon as it's uploaded.
      </div>
      <ErrorNote>{error}</ErrorNote>
      <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={pick} style={{ display: "none" }} />
      {!picked ? (
        <Button variant="secondary" onClick={() => fileRef.current?.click()}><ImagePlus size={14} /> Choose image</Button>
      ) : (
        <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "flex-start" }}>
          <img src={picked.preview} alt="" style={{ width: 200, borderRadius: 12, border: `1px solid ${BORDER}` }} />
          <div style={{ flex: 1, minWidth: 220 }}>
            <div style={{ fontSize: 12.5, color: MUTED, marginBottom: 10 }}>{picked.width} × {picked.height} · {kb(picked.blob.size)}</div>
            <Field label="Description (read aloud to blind students)">
              <input value={alt} onChange={(e) => setAlt(e.target.value)} maxLength={140} placeholder="Happy New Year 2027 from iBuddie" style={input} />
            </Field>
            <div style={{ display: "flex", gap: 8 }}>
              <Button onClick={upload} disabled={busy}>{busy ? <Loader2 size={14} className="spin" /> : <Upload size={14} />} Upload and show</Button>
              <Button variant="secondary" onClick={() => fileRef.current?.click()} disabled={busy}>Choose another</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function Posters() {
  const { data, error, busy, reload } = useAdminData("posters");
  const [working, setWorking] = useState("");
  const [actionError, setActionError] = useState("");

  async function run(id, action, payload) {
    setWorking(id);
    setActionError("");
    try {
      await callAdmin(action, { id, ...payload });
      await reload();
    } catch (e) {
      setActionError(e.message);
    } finally {
      setWorking("");
    }
  }
  function remove(p) {
    if (!window.confirm("Delete this poster? The image is removed for good. (To hide it for now, use Hide.)")) return;
    run(p.id, "poster-delete");
  }

  return (
    <div>
      <PageHeader title="Home poster" subtitle="Shown at the top of the student home page until they start their first chat or close it. Changes reach students within ~5 minutes." busy={busy} onRefresh={reload} />
      <Uploader onDone={reload} />
      <ErrorNote>{actionError}</ErrorNote>
      {!data ? <Loading error={error} /> : data.items.length === 0 ? (
        <Empty>No posters yet.</Empty>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 14 }}>
          {data.items.map((p) => (
            <div key={p.id} style={{ ...panel, padding: 12, opacity: p.active ? 1 : 0.7 }}>
              <img src={p.url} alt={p.alt} style={{ width: "100%", aspectRatio: `${p.width} / ${p.height}`, objectFit: "cover", borderRadius: 10, display: "block", background: "#F4EFEC" }} />
              <div style={{ display: "flex", gap: 6, alignItems: "center", margin: "10px 0 4px", flexWrap: "wrap" }}>
                {p.live ? <Pill tone="green">Showing to students</Pill> : p.active ? <Pill tone="grey">On (a newer one shows)</Pill> : <Pill tone="grey">Hidden</Pill>}
              </div>
              <div style={{ fontSize: 13, color: TEXT, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.alt || "No description"}</div>
              <div style={{ fontSize: 12, color: MUTED, marginBottom: 10 }}>{fmtDate(p.createdAt, true)} · {p.width} × {p.height} · {kb(p.bytes)}</div>
              <div style={{ display: "flex", gap: 6 }}>
                <Button small variant="secondary" disabled={working === p.id} onClick={() => run(p.id, "poster-active", { active: !p.active })}>
                  {working === p.id ? <Loader2 size={12} className="spin" /> : p.active ? <EyeOff size={12} /> : <Eye size={12} />} {p.active ? "Hide" : "Show"}
                </Button>
                <Button small variant="ghost" disabled={working === p.id} onClick={() => remove(p)}><Trash2 size={13} /> Delete</Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
