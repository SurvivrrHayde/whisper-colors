// src/components/Gallery.jsx
import React from 'react';
import { Link } from 'react-router-dom';

/**
 * items: ArtworkOut[]
 * apiBase: e.g., http://localhost:8000
 */
export default function Gallery({ items, apiBase }) {
  if (!items || items.length === 0) return null;

  const grid = {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
    gap: 12,
  };

  const tile = {
    borderRadius: 10,
    overflow: 'hidden',
    border: '1px solid #24262b',
    background: '#0b0c10',
  };

  return (
    <div style={grid}>
      {items.map((item) => {
        const hasThumb = !!item.thumb_url;
        const asset = `${apiBase}${item.asset_url}`;
        const thumb = hasThumb ? `${apiBase}${item.thumb_url}` : null;

        return (
          <Link to={`/play/${item.id}`} key={item.id} className="card" style={{ ...tile, display: 'block' }}>
            <div style={{ position: 'relative', width: '100%', paddingTop: '100%' }}>
              {thumb ? (
                <img
                  src={thumb}
                  alt={item.title || 'Artwork'}
                  loading="lazy"
                  style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                />
              ) : (
                <video
                  src={asset}
                  autoPlay
                  loop
                  muted
                  playsInline
                  style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                />
              )}
            </div>
            <div
              title={item.title || '(untitled)'}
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
              {item.title || '(untitled)'}
            </div>
          </Link>
        );
      })}
    </div>
  );
}
