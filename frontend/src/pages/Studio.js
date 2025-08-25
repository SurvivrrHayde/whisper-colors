import React, { useEffect, useRef, useState, useCallback } from 'react';
import { useSession } from '../session';
import PostComposer from '../components/PostComposer';

const API = "http://localhost:8000";

/** ==================== calmer deterministic encoding ==================== */
function mulberry32(a){ return function(){ let t = a += 0x6D2B79F5; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; } }
function hashWord(s){ let h = 2166136261; for (let i=0;i<s.length;i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
const VOWELS = new Set("aeiou");
function statsForWord(w){
  const s = (w || "").toLowerCase().replace(/[^a-z]/g,'');
  const len = s.length || 1;
  let v=0,c=0; for (const ch of s){ if (VOWELS.has(ch)) v++; else c++; }
  const start = s[0] || 'a';
  const tri = s.slice(0,3).padEnd(3,'x');
  return { len, v, c, start, tri };
}
function encodeWord(word){
  const h = hashWord(word);
  const rnd = mulberry32(h);
  const st = statsForWord(word);
  const baseHue = ((st.start.charCodeAt(0)-97)/25)*360;
  const hue = (baseHue + st.v*10 + (st.tri.charCodeAt(0)%7)*3 + Math.floor(rnd()*24)) % 360;
  const thickness = 24 + Math.min(90, st.c * 8 + Math.floor(rnd()*10));
  const grain = 0.3 + Math.max(0, 1.0 - st.v*0.12) + rnd()*0.15;
  const light = 55 + Math.min(30, st.len*2.2);
  const alpha = 0.55 + Math.min(0.20, st.len*0.015);
  const speed = 0.55 + (st.len*0.018) + rnd()*0.22;
  const sat = 58 + Math.min(30, st.v*5 + Math.floor(rnd()*6));
  return { hue, thickness, grain, light, alpha, speed, sat, seed:h };
}

/** Square canvas sizing against its CSS box (hi-DPI) */
function useSquareCanvas(canvasRef) {
  useEffect(() => {
    const c = canvasRef.current; if (!c) return;
    c.style.position = 'absolute';
    c.style.inset = '0';
    c.style.width = '100%';     // override global canvas CSS
    c.style.height = '100%';    // override global canvas CSS
    const ro = new ResizeObserver(() => {
      const dpr = window.devicePixelRatio || 1;
      const side = Math.max(1, Math.floor(c.clientWidth * dpr));
      c.width = side; c.height = side;
    });
    ro.observe(c);
    return () => ro.disconnect();
  }, [canvasRef]);
}

/** ==================== Studio ==================== */
export default function Studio(){
  const { me } = useSession();

  const canvasRef = useRef(null);
  useSquareCanvas(canvasRef);

  // UI
  const [status, setStatus] = useState('Idle');

  // Recording (canvas capture) for posting later
  const [recorder, setRecorder] = useState(null);
  const [chunks, setChunks] = useState([]);
  const [isRecording, setIsRecording] = useState(false);

  // Word capture for manifest
  const wordsRef = useRef([]);
  const [wordCount, setWordCount] = useState(0);

  // Input mode
  const [mode, setMode] = useState('voice'); // 'voice' | 'type'

  // ----- Voice bits (kept from yours) -----
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const mediaStreamRef = useRef(null);
  const stopASRRef = useRef(null);
  const analyserRef = useRef(null);
  const prevSpecRef = useRef(null);
  const asrWordsRef = useRef([]);
  const asrCommittedRef = useRef(0);
  const [listening, setListening] = useState(false);
  const listeningRef = useRef(false);

  // ----- Type mode bits -----
  const [typedText, setTypedText] = useState('');
  const [typedCadence, setTypedCadence] = useState(6);     // words/sec
  const typedTimerRef = useRef(null);
  const [typedPlaying, setTypedPlaying] = useState(false); // queue play/pause

  // Rings + animation
  const ringsRef = useRef([]);
  const rafRef  = useRef(null);

  // Composer
  const [composerOpen, setComposerOpen] = useState(false);
  const [composeBlob, setComposeBlob] = useState(null);
  const [composePoster, setComposePoster] = useState(null);
  const [composeManifest, setComposeManifest] = useState(null);

  /** ---------- canvas boot + animator ---------- */
  const clearCanvas = useCallback(() => {
    const c = canvasRef.current, ctx = c?.getContext('2d'); if (!c || !ctx) return;
    ctx.fillStyle = "#0b0c10"; ctx.fillRect(0,0,c.width,c.height);
    const g = ctx.createRadialGradient(c.width/2,c.height/2, c.width*0.2, c.width/2,c.height/2, c.width*0.6);
    g.addColorStop(0,"rgba(255,255,255,0)");
    g.addColorStop(1,"rgba(0,0,0,0.15)");
    ctx.fillStyle = g; ctx.fillRect(0,0,c.width,c.height);
  }, []);

  const drawRings = useCallback(() => {
    const c = canvasRef.current, ctx = c?.getContext('2d'); if (!c || !ctx) return;
    clearCanvas();
    const cx = Math.round(c.width/2), cy = Math.round(c.height/2);
    for (const ring of ringsRef.current){
      const { hue, thickness, grain, light, alpha, sat, seed } = ring.config;
      const inner = Math.max(0, ring.r - thickness/2);
      const outer = ring.r + thickness/2;

      const grad = ctx.createRadialGradient(cx, cy, inner, cx, cy, outer);
      grad.addColorStop(0, `hsla(${hue}, ${sat}%, ${light+8}%, ${alpha*0.88})`);
      grad.addColorStop(1, `hsla(${(hue+36)%360}, ${Math.max(0,sat-14)}%, ${Math.max(18, light-22)}%, ${alpha*0.38})`);
      ctx.strokeStyle = grad;
      ctx.lineWidth = thickness;
      ctx.beginPath(); ctx.arc(cx,cy,ring.r,0,Math.PI*2); ctx.stroke();

      ctx.save(); ctx.globalCompositeOperation='lighter';
      for (let i=0;i<3;i++){
        ctx.lineWidth = Math.max(1, thickness*(0.12 + i*0.09));
        ctx.strokeStyle = `hsla(${(hue+i*10)%360}, ${sat}%, ${light+4-i*7}%, ${alpha*0.14})`;
        ctx.beginPath();
        const segs = 180;
        for (let a=0;a<=segs;a++){
          const t = a/segs;
          const rr = ring.r + Math.sin((t + i*0.33 + (seed%97)/97) * Math.PI*2*grain) * 1.2;
          const ang = t*Math.PI*2;
          const x = cx + rr*Math.cos(ang), y = cy + rr*Math.sin(ang);
          if (a===0) ctx.moveTo(x,y); else ctx.lineTo(x,y);
        }
        ctx.stroke();
      }
      ctx.restore();
    }
  }, [clearCanvas]);

  const animate = useCallback(() => {
    if (!rafRef.current) return;
    const c = canvasRef.current; if (!c) return;
    const maxR = Math.min(c.width,c.height)/2 + 80;
    ringsRef.current = ringsRef.current
      .map(r => ({ ...r, r: r.r + r.config.speed }))
      .filter(r => r.r < maxR);
    drawRings();
    if (rafRef.current) rafRef.current = requestAnimationFrame(animate);
  }, [drawRings]);

  const startRAF = useCallback(() => {
    if (!rafRef.current) { rafRef.current = requestAnimationFrame(animate); }
  }, [animate]);
  const stopRAF = useCallback(() => {
    if (rafRef.current){ cancelAnimationFrame(rafRef.current); rafRef.current = null; }
  }, []);

  useEffect(() => {
    // boot: clear & start animation
    clearCanvas();
    startRAF();
    return () => { stopRAF(); };
  }, [clearCanvas, startRAF, stopRAF]);

  function addWordLayer(word){
    const cfg = encodeWord(word || '');
    ringsRef.current.unshift({ r: 8, config: cfg });
    if (ringsRef.current.length > 140) ringsRef.current.pop();
    wordsRef.current.push(String(word));
    setWordCount(wordsRef.current.length);
    setStatus(`Word: ${String(word).slice(0, 24)}`);
  }

  /** ---------- Recording (canvas capture) ---------- */
  const startRecording = useCallback(() => {
    if (isRecording) return;
    const stream = canvasRef.current.captureStream(30);
    const mr = new MediaRecorder(stream, { mimeType: "video/webm;codecs=vp9" });
    setRecorder(mr); setChunks([]); setIsRecording(true);
    mr.ondataavailable = (e) => { if (e.data.size>0) setChunks(prev => [...prev, e.data]); };
    mr.start();
  }, [isRecording]);

  const stopRecording = useCallback(async () => {
    if (!isRecording || !recorder) return;
    await new Promise(res => { recorder.onstop = res; recorder.stop(); });
    setIsRecording(false);
  }, [isRecording, recorder]);

  /** ---------- Voice mode (ASR + VAD) ---------- */
  function looksSpeechy(centroid){ return centroid > 600 && centroid < 4500; }
  function computeFeatures(freqData, sampleRate){
    let sum=0, wsum=0;
    for (let i=0;i<freqData.length;i++){
      const mag=freqData[i]; const freq=(i*sampleRate)/(2*freqData.length);
      sum += freq*mag; wsum += mag;
    }
    const centroid = wsum>0 ? sum/wsum : 0;
    const prev = prevSpecRef.current || new Uint8Array(freqData.length);
    let flux = 0;
    for (let i=0;i<freqData.length;i++){
      const d = (freqData[i]-prev[i]); flux += (d>0? d: 0);
    }
    flux /= (freqData.length*255);
    prevSpecRef.current = freqData.slice(0);
    return { centroid, flux };
  }
  function synthTokenFrom(feat, durMs){
    const c = Math.round(feat.centroid);
    const f = Math.round(feat.flux*1000);
    const d = Math.round(durMs);
    return `w${d}-${c}-${f}`;
  }

  async function startMicASR(){
    if (!mediaStreamRef.current){
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = media;
    }
    const rec = new SR();
    rec.lang = 'en-US'; rec.continuous = true; rec.interimResults = true; rec.maxAlternatives = 1;
    rec.onstart = () => setStatus('Listening…');
    rec.onend = () => { if (listeningRef.current) try { rec.start(); } catch {} };
    rec.onresult = (e) => {
      let interimTail = ''; let tokens = [];
      for (let i = 0; i < e.results.length; i++){
        const r = e.results[i]; const txt = r[0].transcript.trim();
        if (r.isFinal) tokens.push(...txt.split(/\s+/).filter(Boolean));
        else interimTail = txt;
      }
      if (interimTail) tokens = tokens.concat(interimTail.split(/\s+/).filter(Boolean));
      asrWordsRef.current = tokens;
    };
    rec.onerror = () => setStatus('ASR error (continuing)…');
    rec.start();
    stopASRRef.current = () => { try { rec.stop(); } catch {} };
  }

  async function startMicFallback(){
    let media = mediaStreamRef.current;
    if (!media){
      media = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = media;
    }
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const src = audioCtx.createMediaStreamSource(media);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 2048; analyser.smoothingTimeConstant = 0.6;
    src.connect(analyser);
    analyserRef.current = { analyser, audioCtx };

    let inWord = false; let lastActive = performance.now(); let wordStart = performance.now();

    const loop = () => {
      if (!listeningRef.current) return;
      const { analyser, audioCtx } = analyserRef.current;
      const bin = new Uint8Array(analyser.frequencyBinCount);
      analyser.getByteFrequencyData(bin);
      const now = performance.now();
      const feat = computeFeatures(bin, audioCtx.sampleRate);
      const active = looksSpeechy(feat.centroid);

      if (active) lastActive = now;
      if (!inWord && active){ inWord = true; wordStart = now; setStatus('Word…'); }

      const gap = now - lastActive;
      if (inWord && gap > 150) {
        const dur = now - wordStart;
        const words = asrWordsRef.current;
        if (words && asrCommittedRef.current < words.length) {
          addWordLayer(words[asrCommittedRef.current++]);
        } else {
          if (dur >= 140 && dur <= 1400 && feat.flux > 0.05) addWordLayer(synthTokenFrom(feat, dur));
        }
        inWord = false; setStatus('Listening…');
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  const startVoice = useCallback(async () => {
    // start recording too (visual result)
    startRecording();

    asrWordsRef.current = []; asrCommittedRef.current = 0;
    if (SR) { await startMicASR(); await startMicFallback(); }
    else { await startMicFallback(); }
    listeningRef.current = true; setListening(true); setStatus('Listening…');
  }, [SR, startRecording]);

  const stopVoice = useCallback(async () => {
    listeningRef.current = false; setListening(false); setStatus('Idle');
    if (stopASRRef.current){ stopASRRef.current(); stopASRRef.current = null; }
    if (mediaStreamRef.current){ mediaStreamRef.current.getTracks().forEach(t=>t.stop()); mediaStreamRef.current = null; }
    await stopRecording();
  }, [stopRecording]);

  /** ---------- Type mode queue ---------- */
  const queuePlay = useCallback(() => {
    // start recording if not already (so typed sessions can be published)
    startRecording();

    if (typedTimerRef.current) return;
    const words = typedText.split(/\s+/).filter(Boolean);
    if (!words.length) { setStatus('Type some words first'); return; }

    let idx = 0;
    setTypedPlaying(true);
    setStatus('Typing…');
    typedTimerRef.current = setInterval(() => {
      if (idx >= words.length){
        clearInterval(typedTimerRef.current); typedTimerRef.current = null;
        setTypedPlaying(false);
        setStatus('Done (typed)');
        // keep recording running until user stops/publishes
        return;
      }
      addWordLayer(words[idx++]);
    }, Math.max(50, Math.floor(1000 / Math.max(1, Number(typedCadence) || 1))));
  }, [typedText, typedCadence, startRecording]);

  const queuePause = useCallback(() => {
    if (typedTimerRef.current){
      clearInterval(typedTimerRef.current); typedTimerRef.current = null;
      setTypedPlaying(false);
      setStatus('Paused (typed)');
    }
  }, []);

  const queueAddNow = useCallback(() => {
    const words = typedText.split(/\s+/).filter(Boolean);
    if (!words.length){ setStatus('Type some words first'); return; }
    words.forEach(addWordLayer);
    setStatus(`Added ${words.length} typed word(s)`);
  }, [typedText]);

  /** ---------- Publish ---------- */
  async function publish(){
    if (!chunks.length){ alert("Record something first"); return; }
    const blob = new Blob(chunks, { type: "video/webm" });
    const manifest = { viz: 'rings_v1', canvas: { w: canvasRef.current?.width || 800, h: canvasRef.current?.height || 800 }, cadence: 6, words: wordsRef.current };
    const poster = await new Promise(r => canvasRef.current.toBlob(r, 'image/png'));
    setComposeBlob(blob); setComposePoster(poster || null); setComposeManifest(manifest); setComposerOpen(true);
  }

  function handlePosted(art){
    setComposerOpen(false);
    setComposeBlob(null); setComposePoster(null); setComposeManifest(null);
    window.location.href = `/play/${art.id}`;
  }

  /** ---------- Utilities ---------- */
  function exportManifest(){
    const data = { viz:'rings_v1', canvas:{ w:canvasRef.current?.width||800, h:canvasRef.current?.height||800 }, cadence:6, words: wordsRef.current };
    const blob = new Blob([JSON.stringify(data,null,2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = `manifest-${Date.now()}.json`; a.click();
    URL.revokeObjectURL(url);
  }
  function importManifest(e){
    const file = e.target.files?.[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = ()=>{
      try{
        const m = JSON.parse(reader.result);
        const words = m?.words || [];
        wordsRef.current = words; setWordCount(words.length);
        setStatus(`Loaded ${words.length} tokens (local)`); ringsRef.current = []; clearCanvas();
      }catch{ alert('Manifest parse error'); }
    };
    reader.readAsText(file);
  }
  function resetArt(){
    asrWordsRef.current = []; asrCommittedRef.current = 0;
    ringsRef.current = []; wordsRef.current = [];
    setWordCount(0); clearCanvas(); setStatus('Idle');
  }

  /** ---------- Layout ---------- */
  return (
    <div>
      {/* Top controls */}
      <div style={{display:'flex',alignItems:'center',gap:12,marginBottom:12,flexWrap:'wrap'}}>
        {/* Mode switch */}
        <div style={{display:'inline-flex',border:'1px solid var(--border)',borderRadius:12,overflow:'hidden'}}>
          <button className="btn" style={{height:32}} onClick={()=>setMode('voice')} aria-pressed={mode==='voice'}>Voice</button>
          <div style={{width:1,height:32,background:'var(--border)'}} />
          <button className="btn" style={{height:32}} onClick={()=>setMode('type')} aria-pressed={mode==='type'}>Type</button>
        </div>

        {/* Voice controls */}
        {mode==='voice' && (
          <>
            {!listening
              ? <button className="btn primary" onClick={startVoice}>Mic On</button>
              : <button className="btn" onClick={stopVoice}>Stop</button>}
          </>
        )}

        {/* Type controls */}
        {mode==='type' && (
          <>
            {!typedPlaying
              ? <button className="btn primary" onClick={queuePlay}>Queue & Play</button>
              : <button className="btn" onClick={queuePause}>Pause Queue</button>}
            <button className="btn" onClick={queueAddNow}>Add Now</button>
            <label style={{display:'inline-flex',alignItems:'center',gap:6,color:'var(--muted)'}}>
              Cadence
              <input className="input" type="number" min="1" max="20" step="1" value={typedCadence} onChange={e=>setTypedCadence(e.target.value)} style={{width:70}} />
              <span style={{fontSize:12,color:'var(--muted)'}}>words/sec</span>
            </label>
          </>
        )}

        {/* Common controls */}
        <button className="btn" onClick={resetArt}>Clear</button>
        {!isRecording
          ? <button className="btn" onClick={startRecording}>Start Recording</button>
          : <button className="btn" onClick={stopRecording}>Stop Recording</button>}
        <button className="btn primary" onClick={publish}>Publish</button>

        <span style={{color:'var(--muted)'}}>{status}</span>
        <span style={{color:'var(--muted)'}}> · Words: {wordCount}</span>

        <div className="spacer" />

        {/* Studio-only utilities */}
        <button className="btn" onClick={exportManifest}>Export manifest</button>
        <label className="btn" style={{cursor:'pointer'}}>
          Import manifest
          <input type="file" accept="application/json" onChange={importManifest} style={{display:'none'}} />
        </label>

        {me?.is_guest && <span className="banner">Browsing as <b>{me?.handle}</b> (guest). Sign in to publish.</span>}
      </div>

      {/* Type mode editor */}
      {mode==='type' && (
        <div className="card simple" style={{marginBottom:12}}>
          <div style={{display:'grid',gridTemplateColumns:'1fr 200px',gap:12}}>
            <textarea
              className="input"
              rows={5}
              placeholder="Type words here (they’ll render as rings)…"
              value={typedText}
              onChange={e=>setTypedText(e.target.value)}
              style={{resize:'vertical', width:'100%'}}
            />
            <div style={{color:'var(--muted)',fontSize:13}}>
              Tips:
              <ul style={{margin:'6px 0 0 18px'}}>
                <li><b>Add Now</b> adds everything at once</li>
                <li><b>Queue & Play</b> emits words at your cadence</li>
                <li><b>Pause Queue</b> freezes the queue (visuals keep drifting)</li>
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* Centered stage */}
      <div
        className="center"
        style={{
          minHeight: 'min(80vh, 900px)',  // vertical centering space
          marginBottom: 12,
        }}
      >
        <div style={{ width: 'min(95vw, 70vh)', maxWidth: 900 }}>
          <div
            style={{
              position: 'relative',
              width: '100%',
              paddingTop: '100%', // perfect square
              borderRadius: '50%',
              border: '1px solid var(--border)',
              background: '#0b0c10',
              overflow: 'hidden',
              margin: '0 auto',
            }}
          >
            <canvas ref={canvasRef} />
          </div>
        </div>
      </div>

      {/* Post Composer */}
      <PostComposer
        open={composerOpen}
        onClose={()=>setComposerOpen(false)}
        blob={composeBlob}
        poster={composePoster}
        manifest={composeManifest}
        onPosted={handlePosted}
        me={me}
      />
    </div>
  );
}
