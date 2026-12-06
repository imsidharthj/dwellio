import { useState } from 'react';
import type { Listing } from '../types';
import { formatRent, timeAgo } from '../lib/filter';
import { ROOM_TYPE_LABELS } from '../lib/prefs';

interface Props {
  listing: Listing;
  distance: number | null;
  active?: boolean;
  onHover?: (id: string | null) => void;
}

const GENDER_LABELS: Record<Listing['gender'], string | null> = {
  male: 'Male',
  female: 'Female',
  any: 'Any gender',
  unspecified: null,
};

export default function ListingCard({ listing: l, distance, active, onHover }: Props) {
  // Facebook CDN links expire, so a broken image falls back like a missing one.
  const [imgFailed, setImgFailed] = useState(false);
  const image = !imgFailed ? l.images[0] : undefined;
  const place = l.locality && l.locality !== l.area ? `${l.locality}, ${l.area}` : l.area;
  const gender = GENDER_LABELS[l.gender];

  return (
    <a
      className={`card${active ? ' active' : ''}`}
      href={l.url}
      target="_blank"
      rel="noopener noreferrer"
      onMouseEnter={() => onHover?.(l.id)}
      onMouseLeave={() => onHover?.(null)}
    >
      <div className="card-media">
        {image ? (
          <img src={image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setImgFailed(true)} />
        ) : l.source === 'reddit' ? (
          <>
            <img src="/reddit-placeholder.webp" alt="" loading="lazy" className="placeholder" />
            {/* The illustration shows sample details, so make clear it isn't this listing. */}
            <span className="badge on-media no-photos">No photos posted</span>
          </>
        ) : (
          <div className="card-fallback" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M3 10.5 12 4l9 6.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />
            </svg>
            <span>No photos</span>
          </div>
        )}
        <span className="badge on-media source">{l.source === 'reddit' ? 'Reddit' : 'Facebook'}</span>
        {l.images.length > 1 && !imgFailed && <span className="badge on-media count">{l.images.length} photos</span>}
      </div>

      <div className="card-body">
        <div className="card-head">
          <span className="rent">
            {formatRent(l.rent)}
            {l.rent != null && <small>/mo</small>}
          </span>
          <span className="date">{timeAgo(l.postedAt)}</span>
        </div>
        <p className="place">
          {place}
          {distance != null && <span className="distance"> · {distance.toFixed(1)} km</span>}
        </p>
        <p className="summary" title={l.summary}>
          {l.summary}
        </p>
        <div className="badges">
          {gender && <span className={`badge gender-${l.gender}`}>{gender}</span>}
          {l.roomType !== 'unknown' && <span className="badge">{ROOM_TYPE_LABELS[l.roomType]}</span>}
          {l.intent === 'looking_for_room' && <span className="badge seeking">Seeking a room</span>}
        </div>
      </div>
    </a>
  );
}
