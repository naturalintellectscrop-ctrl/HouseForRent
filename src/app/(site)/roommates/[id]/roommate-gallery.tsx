'use client';

import { useRef, useState } from 'react';
import { MediaImage } from '@/app/media-image';
import { Icon } from '@/app/ui';

/**
 * The roommate post photo gallery - the presentation-state island on the
 * detail page, same keyboard/ARIA contract as the property gallery but
 * carrying the POSTER photo shape (no provenance flags: roommate imagery is
 * never field-officer photography and never a development fixture - those
 * vocabularies belong to the listing pipeline).
 */
export function RoommateGallery({
  photos,
  altBase,
}: {
  photos: Array<{ id: string; url: string; thumbUrl: string }>;
  altBase: string;
}) {
  const [selected, setSelected] = useState(0);
  const thumbRefs = useRef<Array<HTMLButtonElement | null>>([]);

  if (photos.length === 0) {
    return (
      <div className="media">
        <div className="media-empty">
          <Icon.camera size={20} />
          <span>No photographs were attached to this post</span>
        </div>
      </div>
    );
  }

  const current = photos[selected] ?? photos[0];

  function onThumbKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      const next = Math.min(photos.length - 1, index + 1);
      setSelected(next);
      thumbRefs.current[next]?.focus();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = Math.max(0, index - 1);
      setSelected(prev);
      thumbRefs.current[prev]?.focus();
    }
  }

  return (
    <div>
      <div className="gallery-main">
        <div className="media">
          <MediaImage src={current.url} alt={`${altBase} (photo ${selected + 1} of ${photos.length})`} eager fetchHighPriority />
        </div>
      </div>
      {photos.length > 1 ? (
        <>
          <p className="sr-only" aria-live="polite">
            Photo {selected + 1} of {photos.length}
          </p>
          <div className="gallery-thumbs" role="group" aria-label="Photographs on this post">
            {photos.map((photo, i) => (
              <button
                key={photo.id}
                type="button"
                ref={(el) => {
                  thumbRefs.current[i] = el;
                }}
                className={`gallery-thumb${i === selected ? ' is-current' : ''}`}
                aria-current={i === selected}
                aria-label={`Photo ${i + 1} of ${photos.length}`}
                onKeyDown={(e) => onThumbKeyDown(e, i)}
                onClick={() => setSelected(i)}
              >
                <MediaImage src={photo.thumbUrl} alt="" />
              </button>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
