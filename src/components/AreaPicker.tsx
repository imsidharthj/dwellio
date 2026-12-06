import { useState } from 'react';
import { geocodePlace } from '../lib/geocode';
import type { LatLng } from '../lib/prefs';

interface Props {
  options: string[];
  selected: string[];
  onChange: (areas: string[]) => void;
  /** Called when a searched place isn't one of the areas: pin it on the map instead. */
  onLocate?: (pin: LatLng, label: string) => void;
}

/** Multi-select chips with a search box. Nothing selected means every area. */
export default function AreaPicker({ options, selected, onChange, onLocate }: Props) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);

  const q = query.trim().toLowerCase();
  const visible = q ? options.filter((a) => a.toLowerCase().includes(q)) : options;

  const toggle = (area: string) =>
    onChange(selected.includes(area) ? selected.filter((a) => a !== area) : [...selected, area]);

  const search = async () => {
    if (!q) return;
    const exact = options.find((a) => a.toLowerCase() === q) ?? (visible.length === 1 ? visible[0] : null);
    if (exact) {
      if (!selected.includes(exact)) toggle(exact);
      setQuery('');
      setStatus(null);
      return;
    }
    if (!onLocate) return;
    setSearching(true);
    setStatus(null);
    try {
      const hit = await geocodePlace(query.trim());
      if (hit) {
        onLocate(hit.pin, hit.label);
        setStatus(`Pinned “${hit.label}” on the map. Showing listings nearby.`);
        setQuery('');
      } else {
        setStatus(`Couldn’t find “${query.trim()}” in Bangalore. Try a nearby landmark.`);
      }
    } catch {
      setStatus('Search failed. Check your connection, or click the map to drop a pin.');
    } finally {
      setSearching(false);
    }
  };

  return (
    <div>
      {/* Not a <form>: this also renders inside the preferences dialog's form. */}
      <div className="area-search">
        <input
          type="search"
          value={query}
          placeholder="Search any area or landmark…"
          aria-label="Search areas"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void search();
            }
          }}
        />
        <button type="button" className="btn" disabled={!q || searching} onClick={() => void search()}>
          {searching ? 'Finding…' : visible.length || !onLocate ? 'Add' : 'Find on map'}
        </button>
      </div>
      {status && <p className="area-status">{status}</p>}
      {q && visible.length === 0 && !status && onLocate && (
        <p className="area-status">Not in the list. Press Enter to find it on the map and show listings around it.</p>
      )}
      <div className="chips">
        {!q && (
          <button type="button" className="chip" aria-pressed={selected.length === 0} onClick={() => onChange([])}>
            All areas
          </button>
        )}
        {visible.map((area) => (
          <button
            key={area}
            type="button"
            className="chip"
            aria-pressed={selected.includes(area)}
            onClick={() => toggle(area)}
          >
            {area}
          </button>
        ))}
      </div>
    </div>
  );
}
