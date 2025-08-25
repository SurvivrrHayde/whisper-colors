// src/components/PostComposer.js
import React, { useMemo, useState } from "react";
const API = "http://localhost:8000";

/**
 * Props:
 *  - open: boolean
 *  - onClose: fn()
 *  - blob: WebM Blob (required)
 *  - poster: Blob (PNG) | null
 *  - manifest: object (required)
 *  - onPosted: fn(artwork)  // called with server response
 *  - me: user (optional, to gate posting)
 */
export default function PostComposer({ open, onClose, blob, poster, manifest, onPosted, me }) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);

  const videoURL = useMemo(() => blob ? URL.createObjectURL(blob) : null, [blob]);
  const posterURL = useMemo(() => poster ? URL.createObjectURL(poster) : null, [poster]);

  if (!open) return null;

  async function postNow(){
    if (!me || me.is_guest){ alert("Sign in to publish"); return; }
    if (!blob || !manifest){ alert("Nothing to publish yet"); return; }

    try{
      setBusy(true);
      const form = new FormData();
      form.append("manifest", JSON.stringify(manifest));
      form.append("file", blob, "art.webm");
      if (poster) form.append("thumb", poster, "thumb.png");
      if (title) form.append("title", title);
      if (description) form.append("description", description);

      const r = await fetch(`${API}/api/artworks`, { method:"POST", body: form, credentials:"include" });
      if (!r.ok) throw new Error(await r.text());
      const data = await r.json();
      onPosted?.(data);
    } catch (e){
      alert(`Failed to post: ${e.message||e}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={styles.backdrop} onClick={onClose}>
      <div style={styles.panel} onClick={e=>e.stopPropagation()}>
        <div style={styles.header}>
          <div style={{fontWeight:600}}>Post your artwork</div>
          <button className="btn" onClick={onClose}>Close</button>
        </div>

        <div style={styles.body}>
          <div style={styles.preview}>
            {videoURL
              ? <video src={videoURL} poster={posterURL||undefined} controls loop style={styles.media}/>
              : <div className="center" style={{height:260, border:"1px dashed #2a2d33", borderRadius:12}}>No preview</div>
            }
          </div>
          <div style={styles.form}>
            <input className="input" placeholder="Title (optional)" value={title} onChange={e=>setTitle(e.target.value)} />
            <textarea className="input" rows="5" placeholder="Description (optional)"
              value={description} onChange={e=>setDescription(e.target.value)}
              style={{resize:"vertical"}} />
            <button className="btn" disabled={busy} onClick={postNow}>{busy ? "Posting…" : "Post"}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

const styles = {
  backdrop: {
    position:"fixed", inset:0, background:"rgba(0,0,0,0.55)", backdropFilter:"blur(2px)",
    display:"flex", alignItems:"center", justifyContent:"center", zIndex:99
  },
  panel: {
    width:"min(920px, 96vw)", background:"#15161a", border:"1px solid #24262b",
    borderRadius:16, boxShadow:"0 10px 40px rgba(0,0,0,.5)", padding:16
  },
  header: { display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:12 },
  body: { display:"grid", gridTemplateColumns:"1.2fr 1fr", gap:16 },
  preview: { background:"#0b0c10", border:"1px solid #24262b", borderRadius:12, padding:8 },
  media: { width:"100%", borderRadius:8 },
  form: { display:"grid", gap:10 }
};
