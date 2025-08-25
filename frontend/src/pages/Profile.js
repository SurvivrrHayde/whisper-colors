// src/pages/Profile.jsx
import React, { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import Gallery from '../components/Gallery';

const API = process.env.REACT_APP_API_URL || 'http://localhost:8000';

export default function Profile() {
  const { handle } = useParams();

  const [user, setUser] = useState(null);
  const [items, setItems] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [hasMore, setHasMore] = useState(true);
  const [loadingUser, setLoadingUser] = useState(true);
  const [loadingFeed, setLoadingFeed] = useState(true);
  const [error, setError] = useState(null);

  // track seen items to avoid duplicates
  const seenIdsRef = useRef(new Set());
  // guard against concurrent fetches
  const inflightRef = useRef(false);

  // Fetch user profile
  useEffect(() => {
    let alive = true;
    setLoadingUser(true);
    setError(null);
    setUser(null);

    (async () => {
      try {
        const res = await fetch(`${API}/api/users/${encodeURIComponent(handle)}`);
        if (!alive) return;
        if (res.status === 404) {
          setError('User not found');
          setLoadingUser(false);
          return;
        }
        if (!res.ok) throw new Error('Failed to load user');
        const data = await res.json();
        setUser(data);
      } catch (e) {
        if (alive) setError(e.message || 'Failed to load user');
      } finally {
        if (alive) setLoadingUser(false);
      }
    })();

    return () => { alive = false; };
  }, [handle]);

  // Fetch artworks
  const loadFeed = useCallback(async ({ reset = false } = {}) => {
    if (!reset && (inflightRef.current || !hasMore)) return;

    inflightRef.current = true;
    setLoadingFeed(true);

    try {
      const base = `${API}/api/users/${encodeURIComponent(handle)}/artworks`;
      const params = new URLSearchParams({ limit: '20' });
      if (!reset && cursor) params.set('cursor', cursor);

      const res = await fetch(`${base}?${params.toString()}`);
      if (!res.ok) {
        if (res.status === 404) {
          setHasMore(false);
          return;
        }
        throw new Error('Failed to load gallery');
      }

      const data = await res.json();
      const next = data.next_cursor || null;
      const page = Array.isArray(data.items) ? data.items : [];

      // filter out duplicates
      const uniquePage = page.filter((it) => {
        if (!it?.id) return false;
        if (seenIdsRef.current.has(it.id)) return false;
        seenIdsRef.current.add(it.id);
        return true;
      });

      setItems((prev) => (reset ? uniquePage : [...prev, ...uniquePage]));

      // guard against infinite same-cursor loop
      if (next && next === cursor) {
        setHasMore(false);
        setCursor(null);
      } else {
        setCursor(next);
        setHasMore(!!next);
      }
    } catch (e) {
      setError(e.message || 'Failed to load gallery');
    } finally {
      setLoadingFeed(false);
      inflightRef.current = false;
    }
  }, [API, handle, cursor, hasMore]);

  // Reset and load feed on profile change
  useEffect(() => {
    setItems([]);
    setCursor(null);
    setHasMore(true);
    setError(null);
    seenIdsRef.current = new Set();
    loadFeed({ reset: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handle]);

  const createdAt = useMemo(() => {
    if (!user?.created_at) return '';
    try {
      return new Date(user.created_at).toLocaleDateString();
    } catch {
      return String(user.created_at);
    }
  }, [user]);

  return (
    <div>
      {/* Header */}
      <div
        className="card"
        style={{
          padding: 12,
          marginBottom: 12,
          display: 'grid',
          gridTemplateColumns: '1fr auto',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: '50%',
              background: 'linear-gradient(135deg,#383c45,#202228)',
              border: '1px solid #2a2d33',
            }}
            aria-hidden
          />
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontWeight: 700,
                fontSize: 18,
                lineHeight: 1.2,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              @{handle}
            </div>
            <div style={{ color: '#8a8f98', fontSize: 13 }}>
              {loadingUser
                ? 'Loading profile…'
                : user
                ? <>Joined {createdAt}</>
                : error || ''}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <Link to="/" className="btn" style={{ height: 32, padding: '0 12px' }}>
            Home
          </Link>
        </div>
      </div>

      {/* Gallery */}
      <div
        style={{
          display: 'flex',
          alignItems: 'baseline',
          justifyContent: 'space-between',
          marginBottom: 8,
        }}
      >
        <h3 style={{ margin: 0 }}>Gallery</h3>
        {items?.length ? (
          <div style={{ color: '#8a8f98', fontSize: 12 }}>
            {items.length} item{items.length !== 1 ? 's' : ''}
          </div>
        ) : null}
      </div>

      {error && !items.length ? (
        <div
          className="card"
          style={{
            padding: 12,
            color: '#ff8b8b',
            border: '1px solid #402b2b',
            background: '#251c1c',
          }}
        >
          {error}
        </div>
      ) : null}

      {!loadingFeed && !items.length && !error && (
        <div className="card" style={{ padding: 16, color: '#8a8f98' }}>
          No items yet.
        </div>
      )}

      <Gallery items={items} apiBase={API} />

      {/* Pagination */}
      <div style={{ display: 'flex', justifyContent: 'center', marginTop: 12 }}>
        {hasMore ? (
          <button
            className="btn"
            onClick={() => loadFeed()}
            disabled={loadingFeed || !hasMore}
            style={{ height: 36, padding: '0 14px' }}
          >
            {loadingFeed ? 'Loading…' : 'Load more'}
          </button>
        ) : items.length > 0 ? (
          <div style={{ color: '#8a8f98', fontSize: 12 }}>End of gallery</div>
        ) : null}
      </div>
    </div>
  );
}
