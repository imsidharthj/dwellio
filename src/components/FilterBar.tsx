import AreaPicker from './AreaPicker';
import {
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

export default function FilterBar({ prefs, areaOptions, matchCount, onChange, onOpenPreferences }: Props) {
  const areaLabel =
    prefs.areas.length === 0
      ? 'All areas'
      : prefs.areas.length === 1
        ? prefs.areas[0]
        : `${prefs.areas[0]} +${prefs.areas.length - 1}`;

  return (
    <div className="filterbar" role="search">
      <details className="filter popover">
        <summary>
          <span className="filter-label">Area</span>
          <span className="filter-value">{areaLabel}</span>
        </summary>
        <div className="popover-body">
          <AreaPicker
            options={areaOptions}
            selected={prefs.areas}
            onChange={(areas) => onChange({ areas })}
            onLocate={(pin) => onChange({ pin, areas: [] })}
          />
        </div>
      </details>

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

      <div className="filterbar-end">
        <span className="match-count" aria-live="polite">
          <strong>{matchCount}</strong> {matchCount === 1 ? 'match' : 'matches'}
        </span>
        <button type="button" className="btn ghost" onClick={onOpenPreferences}>
          Preferences
        </button>
      </div>
    </div>
  );
}
