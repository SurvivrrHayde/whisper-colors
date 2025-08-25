import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useSession } from '../session';
const API = "http://localhost:8000";

export default function Board(){
  const { me } = useSession();

  const [items, setItems]   = useState([]);
  const [cursor, setCursor] = useState(null);   // "time|id" or null
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);

  // --- refs so observer sees live values & we avoid duplicate requests
  const cursorRef  = useRef(null);
  const hasMoreRef = useRef(true);
  const inFlightRef = useRef(false);
  const lastCursorRequestedRef = useRef(null);

  useEffect(()=>{ cursorRef.current  = cursor;  }, [cursor]);
  useEffect(()=>{ hasMoreRef.current = hasMore; }, [hasMore]);

  const sentinelRef = useRef(null);

  const loadMore = useCallback(async () => {
    if (inFlightRef.current || !hasMoreRef.current) return;

    // prevent refetching the same cursor
    const cur = cursorRef.current || '__START__';
    if (lastCursorRequestedRef.current === cur) return;
    lastCursorRequestedRef.current = cur;

    inFlightRef.current = true;
    setLoading(true);

    try {
      const url = new URL(`${API}/api/artworks`);
      if (cursorRef.current) url.searchParams.set('cursor', cursorRef.current);

      const res = await fetch(url, { credentials: 'include' });
      const data = await res.json();
      const list = Array.isArray(data?.items) ? data.items : [];

      // de-dupe by id
      setItems(prev => {
        const seen = new Set(prev.map(i => i.id));
        const add  = list.filter(i => !seen.has(i.id));
        return [...prev, ...add];
      });

      const next = data?.next_cursor || null;

      // update refs immediately to avoid a race before React commits
      cursorRef.current  = next;
      hasMoreRef.current = !!next;

      setCursor(next);
      setHasMore(!!next);
    } catch (err) {
      console.error('feed error:', err);
      hasMoreRef.current = false;
      setHasMore(false);
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }, []);

  // initial page
  useEffect(() => { loadMore(); }, [loadMore]);

  // IntersectionObserver (simple, stable)
  useEffect(() => {
    if (!sentinelRef.current) return;
    const node = sentinelRef.current;

    const obs = new IntersectionObserver(
      (entries) => {
        const e = entries[0];
        if (!e.isIntersecting) return;
        if (inFlightRef.current || !hasMoreRef.current) return;
        loadMore();
      },
      { root: null, rootMargin: '600px 0px', threshold: 0.01 }
    );

    obs.observe(node);
    return () => obs.disconnect();
  }, [loadMore]);

  return (
    <div>
      <div className="card hero">
        <div className="hero-copy">
          <div className="hero-title">Explore color artworks</div>
          <div className="hero-sub">Speak → rings bloom from the center. Share yours on the global board.</div>
        </div>
        <Link to="/create" className="btn primary">{me?.is_guest ? 'Try Studio' : 'Create new'}</Link>
      </div>

      {me?.is_guest && (
        <div className="banner">
          You’re browsing as <b>{me?.handle}</b>. <Link to="/auth">Sign in</Link> to publish.
        </div>
      )}

      {/* GRID, not masonry */}
      <div className="board board-grid">
        {items.map(item => {
          const thumb = item.thumb_url ? `${API}${item.thumb_url}` : null;
          const video = `${API}${item.asset_url}`;
          return (
            <Link to={`/play/${item.id}`} className="card" key={item.id}>
              {thumb ? (
                <img className="thumb" src={thumb} alt={item.title || 'artwork'} loading="lazy" />
              ) : (
                <video className="thumb" src={video} autoPlay loop muted playsInline />
              )}
              <div className="meta">
                <div style={{overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',maxWidth:200}}>
                  {item.title || '(untitled)'}
                </div>
                <div>@{item.author?.handle}</div>
              </div>
            </Link>
          );
        })}
      </div>

      <div ref={sentinelRef} className="feed-footer">
        {loading ? 'Loading…' : hasMore ? '' : (items.length ? '— End —' : 'No posts yet. Be the first!')}
      </div>
    </div>
  );
}
