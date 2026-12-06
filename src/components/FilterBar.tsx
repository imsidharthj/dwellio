import { useEffect, useRef, useState, type ReactNode } from 'react';
import AreaPicker from './AreaPicker';
import {
  DEFAULT_PREFS,
  RADIUS_MAX,
  RADIUS_MIN,
  RENT_MAX,
  RENT_MIN,
  RENT_STEP,
  type GenderPref,
  type Prefs,
} from '../lib/prefs';

interface Props {
  prefs: Prefs;
  areaOptions: string[];
  matchCount: number;
  onChange: (patch: Partial<Prefs>) => void;
  onOpenPreferences: () => void;
}

const GENDERS: { value: GenderPref; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'male', label: 'Male / Any' },
  { value: 'female', label: 'Female / Any' },
];

const MOBILE_QUERY = '(max-width: 900px)';

function useIsMobile() {
  const [mobile, setMobile] = useState(() => window.matchMedia(MOBILE_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia(MOBILE_QUERY);
    const update = () => setMobile(mq.matches);
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  return mobile;
}

/** Closes on outside pointer-down or Escape while `open`. */
function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, close]);
  return ref;
}

export default function FilterBar({ prefs, areaOptions, matchCount, onChange, onOpenPreferences }: Props) {
  const mobile = useIsMobile();
  const [areaOpen, setAreaOpen] = useState(false);
  const [sheetRequested, setSheetOpen] = useState(false);
  const sheetOpen = sheetRequested && mobile; // never left open after resizing to desktop
  const areaRef = useDismiss(areaOpen && !mobile, () => setAreaOpen(false));

  // Lock page scroll behind the sheet.
  useEffect(() => {
    if (!sheetOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [sheetOpen]);

  const areaLabel =
    prefs.areas.length === 0
      ? 'All areas'
      : prefs.areas.length === 1
        ? prefs.areas[0]
        : `${prefs.areas[0]} +${prefs.areas.length - 1}`;

  const activeCount = [
    prefs.areas.length > 0,
    prefs.maxRent < RENT_MAX,
    prefs.gender !== 'all',
    prefs.pin != null,
    prefs.roomsOnly !== DEFAULT_PREFS.roomsOnly,
  ].filter(Boolean).length;

  const picker = (
    <AreaPicker
      options={areaOptions}
      selected={prefs.areas}
      onChange={(areas) => onChange({ areas })}
      onLocate={(pin) => {
        onChange({ pin, areas: [] });
        setAreaOpen(false);
      }}
    />
  );

  const matches = (
    <span className="match-count" aria-live="polite">
      <strong>{matchCount}</strong> {matchCount === 1 ? 'match' : 'matches'}
    </span>
  );

  const controls: ReactNode = (
    <>
      {mobile ? (
        <div className="filter-field">
          <span className="filter-label">Area</span>
          {picker}
        </div>
      ) : (
        <div className="filter popover" ref={areaRef}>
          <button
            type="button"
            className="popover-trigger"
            aria-expanded={areaOpen}
            aria-haspopup="dialog"
            onClick={() => setAreaOpen((o) => !o)}
          >
            <span className="filter-label">Area</span>
            <span className="filter-value">{areaLabel}</span>
          </button>
          {areaOpen && (
            <div className="popover-body" role="dialog" aria-label="Choose areas">
              {picker}
              <div className="popover-foot">
                <button type="button" className="btn primary small" onClick={() => setAreaOpen(false)}>
                  Done
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <label className="filter range">
        <span className="filter-label">Max rent</span>
        <span className="filter-value">
          {prefs.maxRent >= RENT_MAX ? 'Any' : `₹${prefs.maxRent.toLocaleString('en-IN')}`}
        </span>
        <input
          type="range"
          min={RENT_MIN}
          max={RENT_MAX}
          step={RENT_STEP}
          value={prefs.maxRent}
          onChange={(e) => onChange({ maxRent: Number(e.target.value) })}
        />
      </label>

      <div className="filter segmented" role="radiogroup" aria-label="Gender">
        {GENDERS.map((g) => (
          <button
            key={g.value}
            type="button"
            role="radio"
            aria-checked={prefs.gender === g.value}
            onClick={() => onChange({ gender: g.value })}
          >
            {g.label}
          </button>
        ))}
      </div>

      {prefs.pin && (
        <label className="filter range">
          <span className="filter-label">Within</span>
          <span className="filter-value">{prefs.radiusKm} km</span>
          <input
            type="range"
            min={RADIUS_MIN}
            max={RADIUS_MAX}
            step={1}
            value={prefs.radiusKm}
            onChange={(e) => onChange({ radiusKm: Number(e.target.value) })}
          />
        </label>
      )}

      <label className="filter toggle">
        <input
          type="checkbox"
          checked={prefs.roomsOnly}
          onChange={(e) => onChange({ roomsOnly: e.target.checked })}
        />
        <span>Rooms available only</span>
      </label>
    </>
  );

  if (mobile) {
    return (
      <>
        <div className="filterbar compact" role="search">
          <button type="button" className="btn filters-btn" onClick={() => setSheetOpen(true)}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <path d="M4 6h16M7 12h10M10 18h4" />
            </svg>
            Filters
            {activeCount > 0 && <span className="filters-count">{activeCount}</span>}
          </button>
          {matches}
          <button type="button" className="btn ghost" onClick={onOpenPreferences}>
            Preferences
          </button>
        </div>

        {sheetOpen && (
          <div className="sheet-backdrop" onClick={() => setSheetOpen(false)}>
            <div
              className="sheet"
              role="dialog"
              aria-modal="true"
              aria-label="Filters"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="sheet-head">
                <h2>Filters</h2>
                <button type="button" className="btn ghost small" onClick={() => onChange({ ...DEFAULT_PREFS })}>
                  Reset
                </button>
              </div>
              <div className="sheet-body">{controls}</div>
              <div className="sheet-foot">
                <button type="button" className="btn primary block" onClick={() => setSheetOpen(false)}>
                  Show {matchCount} {matchCount === 1 ? 'listing' : 'listings'}
                </button>
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <div className="filterbar" role="search">
      {controls}
      <div className="filterbar-end">
        {matches}
        <button type="button" className="btn ghost" onClick={onOpenPreferences}>
          Preferences
        </button>
      </div>
    </div>
  );
}
