// src/pages/Player.js
import React, { useEffect, useRef, useState, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';

const API = 'http://localhost:8000';

/* -------------------- canvas: keep it square to parent -------------------- */
function useSquareCanvas(canvasRef) {
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;

    c.style.position = 'absolute';
    c.style.inset = '0';
    c.style.width = '100%';
    c.style.height = '100%';

    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      const side = Math.max(1, Math.floor(c.clientWidth * dpr));
      c.width = side;
      c.height = side;
    };

    const ro = new ResizeObserver(resize);
    ro.observe(c);
    resize();

    return () => ro.disconnect();
  }, [canvasRef]);
}

/* -------------------- encoding (same logic, formatted) -------------------- */
function mulberry32(a) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashWord(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
const VOWELS = new Set('aeiou');
function statsForWord(w) {
  const s = (w || '').toLowerCase().replace(/[^a-z]/g, '');
  const len = s.length || 1;
  let v = 0, c = 0;
  for (const ch of s) (VOWELS.has(ch) ? v++ : c++);
  const start = s[0] || 'a';
  const tri = s.slice(0, 3).padEnd(3, 'x');
  return { len, v, c, start, tri };
}
function encodeWord(word) {
  const h = hashWord(word), rnd = mulberry32(h), st = statsForWord(word);
  const baseHue = ((st.start.charCodeAt(0) - 97) / 25) * 360;
  const hue = (baseHue + st.v * 10 + ((st.tri.charCodeAt(0) % 7) * 3) + Math.floor(rnd() * 24)) % 360;
  const thickness = 24 + Math.min(90, st.c * 8 + Math.floor(rnd() * 10));
  const grain = 0.3 + Math.max(0, 1.0 - st.v * 0.12) + rnd() * 0.15;
  const light = 55 + Math.min(30, st.len * 2.2);
  const alpha = 0.55 + Math.min(0.2, st.len * 0.015);
  const speed = 0.55 + st.len * 0.018 + rnd() * 0.22;
  const sat = 58 + Math.min(30, st.v * 5 + Math.floor(rnd() * 6));
  return { hue, thickness, grain, light, alpha, speed, sat, seed: h };
}

/* -------------------- small style helpers -------------------- */
const btnPill = { height: 32, padding: '0 12px', border: 'none', background: 'transparent' };
const divider = { width: 1, height: 24, background: '#2a2d33' };

/* ======================================================================= */
/*                                   Player                                */
/* ======================================================================= */
export default function Player() {
  const { id } = useParams();
  const nav = useNavigate();

  // data
  const [art, setArt] = useState(null);
  const [recs, setRecs] = useState([]);
  const [status, setStatus] = useState('Loading…');

  // Optional UI state (not used for control flow)
  const [isRunning, setIsRunning] = useState(false);

  // playback engine (refs)
  const wordsRef = useRef([]);
  const cadenceRef = useRef(6);
  const cursorRef = useRef(0);
  const intervalRef = useRef(null);

  // canvas + rings + RAF
  const canvasRef = useRef(null);
  useSquareCanvas(canvasRef);
  const ringsRef = useRef([]);
  const rafRef = useRef(null);

  // header ref
  const headerRef = useRef(null);

  /* -------------------- canvas helpers -------------------- */
  const getContext = () => {
    const c = canvasRef.current;
    if (!c) return null;
    const ctx = c.getContext('2d');
    return ctx ? { c, ctx } : null;
  };

  const clearCanvas = useCallback(() => {
    const io = getContext();
    if (!io) return;
    const { c, ctx } = io;
    ctx.fillStyle = '#0b0c10';
    ctx.fillRect(0, 0, c.width, c.height);

    const g = ctx.createRadialGradient(
      c.width / 2, c.height / 2, c.width * 0.2,
      c.width / 2, c.height / 2, c.width * 0.6
    );
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.15)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, c.width, c.height);
  }, []);

  const drawRings = useCallback(() => {
    const io = getContext();
    if (!io) return;
    const { c, ctx } = io;

    clearCanvas();
    const cx = Math.round(c.width / 2);
    const cy = Math.round(c.height / 2);

    for (const ring of ringsRef.current) {
      const { hue, thickness, grain, light, alpha, sat, seed } = ring.config;
      const inner = Math.max(0, ring.r - thickness / 2);
      const outer = ring.r + thickness / 2;

      const grad = ctx.createRadialGradient(cx, cy, inner, cx, cy, outer);
      grad.addColorStop(0, `hsla(${hue}, ${sat}%, ${light + 8}%, ${alpha * 0.88})`);
      grad.addColorStop(
        1,
        `hsla(${(hue + 36) % 360}, ${Math.max(0, sat - 14)}%, ${Math.max(18, light - 22)}%, ${alpha * 0.38})`
      );

      ctx.strokeStyle = grad;
      ctx.lineWidth = thickness;
      ctx.beginPath();
      ctx.arc(cx, cy, ring.r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 3; i++) {
        ctx.lineWidth = Math.max(1, thickness * (0.12 + i * 0.09));
        ctx.strokeStyle = `hsla(${(hue + i * 10) % 360}, ${sat}%, ${light + 4 - i * 7}%, ${alpha * 0.14})`;
        ctx.beginPath();
        const segs = 180;
        for (let a = 0; a <= segs; a++) {
          const t = a / segs;
          const rr = ring.r + Math.sin((t + i * 0.33 + (seed % 97) / 97) * Math.PI * 2 * grain) * 1.2;
          const ang = t * Math.PI * 2;
          const x = cx + rr * Math.cos(ang);
          const y = cy + rr * Math.sin(ang);
          if (a === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.restore();
    }
  }, [clearCanvas]);

  /* -------------------- RAF control -------------------- */
  const animate = useCallback(() => {
    if (!rafRef.current) return; // paused

    const io = getContext();
    if (io) {
      const { c } = io;
      const maxR = Math.min(c.width, c.height) / 2 + 80;

      // advance + prune
      ringsRef.current = ringsRef.current
        .map((r) => ({ ...r, r: r.r + r.config.speed }))
        .filter((r) => r.r < maxR);

      drawRings();
    }

    if (rafRef.current) {
      rafRef.current = requestAnimationFrame(animate);
    }
  }, [drawRings]);

  const startRAF = useCallback(() => {
    if (!rafRef.current) {
      rafRef.current = requestAnimationFrame(animate);
    }
  }, [animate]);

  const stopRAF = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  /* -------------------- playback core -------------------- */
  const addWord = useCallback((w) => {
    ringsRef.current.unshift({ r: 8, config: encodeWord(w) });
    if (ringsRef.current.length > 140) ringsRef.current.pop();
  }, []);

  const stepOnce = useCallback(() => {
    const arr = wordsRef.current;
    if (!arr || cursorRef.current >= arr.length) {
      // End of sequence: stop adding words (but keep RAF for drift)
      if (intervalRef.current) clearInterval(intervalRef.current);
      intervalRef.current = null;
      setIsRunning(!!rafRef.current); // running if RAF is still on
      return;
    }
    addWord(arr[cursorRef.current++]);
  }, [addWord]);

  // Resume starts RAF always; starts interval only if there are words left
  const resume = useCallback(() => {
    // start animation if needed
    startRAF();

    // if we're mid-sequence, (re)start word timer
    if (!intervalRef.current && cursorRef.current < wordsRef.current.length) {
      const ivMs = Math.max(50, Math.floor(1000 / Math.max(1, cadenceRef.current)));
      intervalRef.current = setInterval(stepOnce, ivMs);
    }

    setIsRunning(true);
  }, [startRAF, stepOnce]);

  const pauseAll = useCallback(() => {
    if (intervalRef.current) clearInterval(intervalRef.current);
    intervalRef.current = null;
    stopRAF();
    setIsRunning(false);
  }, [stopRAF]);

  const restart = useCallback(() => {
    // Full reset, then resume
    pauseAll();
    ringsRef.current = [];
    clearCanvas();
    cursorRef.current = 0;
    resume();
  }, [pauseAll, clearCanvas, resume]);

  // The one button: always "Pause" (toggles pause/resume)
  const onPauseClick = useCallback(() => {
    if (intervalRef.current || rafRef.current) {
      // something is running → pause everything
      pauseAll();
    } else {
      // fully paused → resume (no label change)
      resume();
    }
  }, [pauseAll, resume]);

  /* -------------------- data load (+ autoplay), TDZ-safe cleanup --------- */
  useEffect(() => {
    let alive = true;

    (async () => {
      setStatus('Loading…');

      // Artwork
      try {
        const r = await fetch(`${API}/api/artworks/${id}`);
        if (!alive) return;
        if (!r.ok) {
          setStatus('Not found');
          setArt(null);
          wordsRef.current = [];
          cadenceRef.current = 6;
        } else {
          const d = await r.json();
          setArt(d);
          const m = d.manifest || {};
          wordsRef.current = Array.isArray(m.words) ? m.words : [];
          cadenceRef.current = Number(m.cadence) || 6;
          cursorRef.current = 0;
          setStatus(`${wordsRef.current.length} tokens`);
        }
      } catch {
        if (alive) setStatus('Failed to load');
      }

      // Recs
      try {
        const rr = await fetch(`${API}/api/artworks?limit=24`, { credentials: 'include' });
        if (!alive) return;
        const dd = await rr.json();
        const pool = (dd.items || []).filter((x) => String(x.id) !== String(id));
        for (let i = pool.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [pool[i], pool[j]] = [pool[j], pool[i]];
        }
        setRecs(pool.slice(0, 3));
      } catch {
        if (alive) setRecs([]);
      }

      // prepare canvas + autoplay (no Play button)
      ringsRef.current = [];
      clearCanvas();
      if (alive && (wordsRef.current.length || true)) {
        // always animate; if no words, you'll still see/feel resume/pause
        resume();
      }
    })();

    return () => {
      alive = false;
      // Inline cleanup (TDZ-safe)
      if (intervalRef.current) clearInterval(intervalRef.current);
      intervalRef.current = null;
      stopRAF();
      setIsRunning(false);
      ringsRef.current = [];
      clearCanvas();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, clearCanvas, stopRAF, resume]);

  // Extra safety on unmount
  useEffect(() => {
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
      intervalRef.current = null;
      stopRAF();
    };
  }, [stopRAF]);

  /* -------------------- keyboard shortcuts -------------------- */
  useEffect(() => {
    const onKey = (e) => {
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.code === 'Space') {
        e.preventDefault();
        onPauseClick(); // space = Pause/Resume
      } else if (e.key === 'r' || e.key === 'R') {
        restart();
      } else if (e.key === 'b' || e.key === 'B') {
        if (window.history.length > 1) nav(-1);
        else nav('/');
      } else if (e.key === 'n' || e.key === 'N') {
        // stop and navigate
        if (recs[0]?.id) {
          if (intervalRef.current) clearInterval(intervalRef.current);
          intervalRef.current = null;
          stopRAF();
          setIsRunning(false);
          nav(`/play/${recs[0].id}`);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [nav, recs, restart, onPauseClick, stopRAF]);

  /* -------------------- UI -------------------- */
  const Controls = (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0,
        border: '1px solid #2a2d33',
        borderRadius: 12,
        overflow: 'hidden',
        background: '#191b20',
      }}
    >
      <button className="btn" onClick={restart} title="Restart" style={btnPill}>
        ⟲
      </button>
      <div style={divider} />
      <button className="btn" onClick={onPauseClick} style={btnPill} title={isRunning ? 'Pause' : 'Resume'}>
        Pause
      </button>
      <div style={divider} />
      <button
        className="btn"
        onClick={() => recs[0]?.id && nav(`/play/${recs[0].id}`)}
        style={btnPill}
        title="Next"
      >
        Next ▷
      </button>
    </div>
  );

  return (
    <div>
      {/* Header */}
      <div
        ref={headerRef}
        className="card"
        style={{
          padding: 8,
          marginBottom: 10,
          display: 'grid',
          gridTemplateColumns: '1fr auto',
          alignItems: 'center',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <button
            className="btn"
            onClick={() => (window.history.length > 1 ? nav(-1) : nav('/'))}
            title="Back"
            style={{ height: 32, padding: '0 10px' }}
          >
            ←
          </button>
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontWeight: 600,
                lineHeight: 1.2,
                paddingBottom: 2,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {art?.title || '(untitled)'}
            </div>
            <div
              style={{
                color: '#8a8f98',
                fontSize: 12,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              @{art?.author?.handle}
            </div>
          </div>
        </div>
        <div style={{ justifySelf: 'end' }}>{Controls}</div>
      </div>

      {/* Layout: artwork + sidebar */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0,1fr) 220px',
          gap: 12,
          alignItems: 'start',
        }}
      >
        {/* LEFT: canvas + caption */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: 0 }}>
          <div style={{ width: 'min(95vw, 70vh)' }}>
            <div
              style={{
                position: 'relative',
                width: '100%',
                paddingTop: '100%',
                borderRadius: '50%',
                border: '1px solid #24262b',
                background: '#0b0c10',
                overflow: 'hidden',
                margin: '0 auto',
              }}
            >
              <canvas ref={canvasRef} />
            </div>
          </div>

          <div
            style={{
              marginTop: 8,
              color: '#8a8f98',
              fontSize: 14,
              display: '-webkit-box',
              WebkitLineClamp: 3,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
              maxWidth: 800,
              textAlign: 'center',
            }}
          >
            {art?.description || 'No description'}
          </div>
          <div style={{ color: '#8a8f98', fontSize: 12, marginTop: 6 }}>{status}</div>
        </div>

        {/* RIGHT: exactly 3 recs */}
        <aside
          className="card"
          style={{
            padding: 10,
            width: 200,
            maxWidth: 200,
            flex: '0 0 200px',
            alignSelf: 'flex-start',
          }}
        >
          <div style={{ fontWeight: 600, marginBottom: 8 }}>Up next</div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {recs.slice(0, 3).map((r) => {
              const hasThumb = !!r.thumb_url;
              const thumb = hasThumb ? `${API}${r.thumb_url}` : null;
              const video = `${API}${r.asset_url}`;

              return (
                <Link
                  to={`/play/${r.id}`}
                  key={r.id}
                  className="card"
                  style={{ overflow: 'hidden', padding: 0, borderRadius: 10, display: 'block' }}
                >
                  <div
                    style={{
                      position: 'relative',
                      width: '100%',
                      paddingTop: '80%',
                      background: '#0b0c10',
                    }}
                  >
                    {hasThumb ? (
                      <img
                        src={thumb}
                        alt={r.title || 'artwork'}
                        loading="lazy"
                        style={{
                          position: 'absolute',
                          inset: 0,
                          width: '100%',
                          height: '100%',
                          objectFit: 'contain',
                          display: 'block',
                        }}
                      />
                    ) : (
                      <video
                        src={video}
                        autoPlay
                        loop
                        muted
                        playsInline
                        style={{
                          position: 'absolute',
                          inset: 0,
                          width: '100%',
                          height: '100%',
                          objectFit: 'cover',
                          display: 'block',
                        }}
                      />
                    )}
                  </div>

                  <div
                    title={r.title || '(untitled)'}
                    style={{
                      padding: '6px 8px',
                      fontSize: 12,
                      fontWeight: 600,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      borderTop: '1px solid #24262b',
                      textAlign: 'center',
                    }}
                  >
                    {r.title || '(untitled)'}
                  </div>
                </Link>
              );
            })}

            {!recs.length && <div style={{ color: '#8a8f98', fontSize: 13 }}>No suggestions</div>}
          </div>
        </aside>
      </div>
    </div>
  );
}
