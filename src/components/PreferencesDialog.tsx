import { useEffect, useRef, useState } from 'react';
import AreaPicker from './AreaPicker';
import MapView from './MapView';
import {
  DEFAULT_PREFS,
  RADIUS_MAX,
  RADIUS_MIN,
  RENT_MAX,
  RENT_MIN,
  RENT_STEP,
  ROOM_TYPE_LABELS,
  type GenderPref,
  type Prefs,
} from '../lib/prefs';
import type { Listing } from '../types';

interface Props {
  open: boolean;
  initial: Prefs;
  areaOptions: string[];
  firstVisit: boolean;
  onSave: (prefs: Prefs) => void;
  onClose: () => void;
}

const ROOM_TYPES = (['private_room', 'shared_room', 'entire_flat'] as const) satisfies Listing['roomType'][];

export default function PreferencesDialog({ open, initial, areaOptions, firstVisit, onSave, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(initial);
  const set = (patch: Partial<Prefs>) => setDraft((d) => ({ ...d, ...patch }));

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setDraft(initial);
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, initial]);

  const toggleRoomType = (t: Listing['roomType']) =>
    set({ roomTypes: draft.roomTypes.includes(t) ? draft.roomTypes.filter((x) => x !== t) : [...draft.roomTypes, t] });

  return (
    <dialog ref={ref} className="prefs" onClose={onClose} aria-labelledby="prefs-title">
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          onSave(draft);
        }}
      >
        <header className="prefs-head">
          <h2 id="prefs-title">{firstVisit ? 'What are you looking for?' : 'Your preferences'}</h2>
          <p>Saved in this browser. You can change them any time from the filter bar.</p>
        </header>

        <section>
          <h3>Where do you want to live?</h3>
          <AreaPicker
            options={areaOptions}
            selected={draft.areas}
            onChange={(areas) => set({ areas })}
            onLocate={(pin) => set({ pin, areas: [] })}
          />
          <p className="hint">Or pin your office, and only listings within the radius are shown.</p>
          <div className="prefs-map">
            {open && <MapView pin={draft.pin} radiusKm={draft.radiusKm} onPinChange={(pin) => set({ pin })} />}
          </div>
          {draft.pin && (
            <label className="field">
              <span>
                Within <strong>{draft.radiusKm} km</strong> of the pin
              </span>
              <input
                type="range"
                min={RADIUS_MIN}
                max={RADIUS_MAX}
                value={draft.radiusKm}
                onChange={(e) => set({ radiusKm: Number(e.target.value) })}
              />
            </label>
          )}
        </section>

        <section>
          <h3>What’s your budget?</h3>
          <label className="field">
            <span>
              Up to{' '}
              <strong>{draft.maxRent >= RENT_MAX ? 'any rent' : `₹${draft.maxRent.toLocaleString('en-IN')} / month`}</strong>
            </span>
            <input
              type="range"
              min={RENT_MIN}
              max={RENT_MAX}
              step={RENT_STEP}
              value={draft.maxRent}
              onChange={(e) => set({ maxRent: Number(e.target.value) })}
            />
          </label>
        </section>

        <section>
          <h3>I am</h3>
          <div className="chips">
            {(
              [
                ['male', 'Male'],
                ['female', 'Female'],
                ['all', 'Show everything'],
              ] as [GenderPref, string][]
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className="chip"
                aria-pressed={draft.gender === value}
                onClick={() => set({ gender: value })}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="hint">Listings open to any gender, or that don’t say, are always included.</p>
        </section>

        <section>
          <h3>Room type</h3>
          <div className="chips">
            <button
              type="button"
              className="chip"
              aria-pressed={draft.roomTypes.length === 0}
              onClick={() => set({ roomTypes: [] })}
            >
              Any
            </button>
            {ROOM_TYPES.map((t) => (
              <button
                key={t}
                type="button"
                className="chip"
                aria-pressed={draft.roomTypes.includes(t)}
                onClick={() => toggleRoomType(t)}
              >
                {ROOM_TYPE_LABELS[t]}
              </button>
            ))}
          </div>
        </section>

        <footer className="prefs-foot">
          <button type="button" className="btn ghost" onClick={() => setDraft(DEFAULT_PREFS)}>
            Reset
          </button>
          <span className="spacer" />
          <button type="button" className="btn ghost" onClick={onClose}>
            {firstVisit ? 'Skip' : 'Cancel'}
          </button>
          <button type="submit" className="btn primary">
            Show listings
          </button>
        </footer>
      </form>
    </dialog>
  );
}
