'use client';

import { type Media } from '../../lib/recipes';

/** Photos and videos of a recipe or a step; videos play inline on phones. */
export function MediaList({ items, onRemove }: { items: Media[]; onRemove?: (i: number) => void }) {
  if (!items.length) return null;
  return (
    <div className="recipe-media">
      {items.map((m, i) => (
        <figure key={`${m.key}${i}`} className="recipe-media-item">
          {m.kind === 'video' ? (
            <video src={m.url} controls playsInline preload="metadata" />
          ) : (
            <img src={m.url} alt="" loading="lazy" />
          )}
          {onRemove ? (
            <button type="button" className="media-x" aria-label="✕" onClick={() => onRemove(i)}>
              ✕
            </button>
          ) : null}
        </figure>
      ))}
    </div>
  );
}
