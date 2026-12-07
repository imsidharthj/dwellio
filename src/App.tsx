import { useEffect, useMemo, useState } from 'react';
import type { Listing } from './types';
import FilterBar from './components/FilterBar';
import ListingCard from './components/ListingCard';
import MapView from './components/MapView';
import PreferencesDialog from './components/PreferencesDialog';
import { applyFilters, timeAgo } from './lib/filter';
import { AREAS } from './lib/areas';
import { DEFAULT_PREFS, isOnboarded, loadPrefs, markOnboarded, savePrefs, type Prefs } from './lib/prefs';

const DATA_URL = import.meta.env.VITE_DATA_URL || '/listings.json';
// The scraper writes meta.json next to listings.json on every run.
const META_URL = DATA_URL.replace(/listings\.json(\?.*)?$/, 'meta.json');
// A run is expected hourly; this long without one means the schedule has stalled.
const STALE_HOURS = 6;

type LoadState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; listings: Listing[] };

export default function App() {
  const [data, setData] = useState<LoadState>({ status: 'loading' });
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  const [firstVisit] = useState(() => !isOnboarded());
  const [prefsOpen, setPrefsOpen] = useState(firstVisit);
  const [view, setView] = useState<'list' | 'map'>('list');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [mapCollapsed, setMapCollapsed] = useState(() => {
    try {
      return localStorage.getItem('dwellio:mapCollapsed') === '1';
    } catch {
      return false;
    }
  });

  const toggleMap = (collapsed: boolean) => {
    setMapCollapsed(collapsed);
    try {
      localStorage.setItem('dwellio:mapCollapsed', collapsed ? '1' : '0');
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    const ctrl = new AbortController();
    fetch(DATA_URL, { signal: ctrl.signal, cache: 'no-cache' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<Listing[]>;
      })
      .then((listings) => setData({ status: 'ready', listings: Array.isArray(listings) ? listings : [] }))
      .catch((err: Error) => {
        if (err.name !== 'AbortError') setData({ status: 'error', message: err.message });
      });
    return () => ctrl.abort();
  }, []);

  const [lastRun, setLastRun] = useState<{ at: string; stale: boolean } | null>(null);
  useEffect(() => {
    // Optional: older data branches and local test files have no meta.json.
    fetch(META_URL, { cache: 'no-cache' })
      .then((res) => (res.ok ? res.json() : null))
      .then((meta: { lastRunAt?: string } | null) => {
        if (!meta?.lastRunAt) return;
        const stale = Date.now() - Date.parse(meta.lastRunAt) > STALE_HOURS * 3_600_000;
        setLastRun({ at: meta.lastRunAt, stale });
      })
      .catch(() => {});
  }, []);

  const listings = useMemo(() => (data.status === 'ready' ? data.listings : []), [data]);

  // Every supported area, so yours is pickable even before it has listings.
  const areaOptions = useMemo(() => {
    const extra = listings.map((l) => l.area).filter((a) => !(AREAS as readonly string[]).includes(a));
    return [...AREAS.filter((a) => a !== 'Other'), ...new Set(extra), 'Other'];
  }, [listings]);

  const matches = useMemo(() => applyFilters(listings, prefs), [listings, prefs]);

  // When nothing matches, show which single filter is the one holding results back.
  const relaxations = useMemo(() => {
    if (matches.length > 0 || listings.length === 0) return [];
    const options: { label: string; patch: Partial<Prefs> }[] = [
      { label: 'Remove the distance limit', patch: { pin: null } },
      { label: 'Any rent', patch: { maxRent: DEFAULT_PREFS.maxRent } },
      { label: 'All areas', patch: { areas: [] } },
      { label: 'Any gender', patch: { gender: 'all' } },
      { label: 'Any room type', patch: { roomTypes: [] } },
      { label: 'Include people seeking rooms', patch: { roomsOnly: false } },
    ];
    return options
      .filter(({ patch }) => Object.entries(patch).some(([k, v]) => prefs[k as keyof Prefs] !== v))
      .map((o) => ({ ...o, count: applyFilters(listings, { ...prefs, ...o.patch }).length }))
      .filter((o) => o.count > 0)
      .sort((a, b) => b.count - a.count);
  }, [matches.length, listings, prefs]);

  const updatePrefs = (patch: Partial<Prefs>) =>
    setPrefs((p) => {
      const next = { ...p, ...patch };
      savePrefs(next);
      return next;
    });

  const closePrefs = () => {
    markOnboarded();
    setPrefsOpen(false);
  };


  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo" aria-hidden="true" />
          <h1>Dwellio</h1>
          <span className="tagline">Bangalore flats &amp; flatmates</span>
        </div>
        {lastRun && (
          <span
            className={`updated${lastRun.stale ? ' stale' : ''}`}
            title={lastRun.stale ? 'The hourly scraper hasn’t run for a while. New listings will appear once it does.' : 'The scraper checks for new listings every hour.'}
          >
            <i className="status-dot" aria-hidden="true" />
            Updated {timeAgo(lastRun.at)}
          </span>
        )}
      </header>

      <FilterBar
        prefs={prefs}
        areaOptions={areaOptions}
        matchCount={matches.length}
        onChange={updatePrefs}
        onOpenPreferences={() => setPrefsOpen(true)}
      />

      <div className="view-toggle" role="tablist" aria-label="View">
        <button role="tab" aria-selected={view === 'list'} onClick={() => setView('list')}>
          List
        </button>
        <button role="tab" aria-selected={view === 'map'} onClick={() => setView('map')}>
          Map
        </button>
      </div>

      <main className={`content show-${view}${mapCollapsed ? ' map-collapsed' : ''}`}>
        <section className="results" aria-label="Listings">
          {data.status === 'loading' && <p className="state">Loading listings…</p>}
          {data.status === 'error' && (
            <p className="state">Couldn’t load listings ({data.message}). Try refreshing in a minute.</p>
          )}
          {data.status === 'ready' && matches.length === 0 && (
            <div className="state">
              <p>
                No listings match all your filters{relaxations.length > 0 && '. Try loosening one'}:
              </p>
              <div className="chips">
                {relaxations.map((r) => (
                  <button key={r.label} type="button" className="chip" onClick={() => updatePrefs(r.patch)}>
                    {r.label} <span className="chip-count">+{r.count}</span>
                  </button>
                ))}
                <button type="button" className="chip" onClick={() => setPrefsOpen(true)}>
                  Edit preferences
                </button>
              </div>
            </div>
          )}
          <div className="grid">
            {matches.map(({ listing, distance }) => (
              <ListingCard
                key={listing.id}
                listing={listing}
                distance={distance}
                active={listing.id === activeId}
                onHover={setActiveId}
              />
            ))}
          </div>
        </section>

        {mapCollapsed && (
          <button type="button" className="map-expand" onClick={() => toggleMap(false)} aria-label="Show map">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14" />
            </svg>
            <span>Show map</span>
          </button>
        )}
        {/* Hidden by CSS when collapsed on desktop; still used by the mobile Map tab.
            Remounting on toggle lets Leaflet measure its container again. */}
        <aside className="map-pane" aria-label="Map">
          <MapView
            key={mapCollapsed ? 'collapsed' : 'open'}
            matches={matches}
            pin={prefs.pin}
            radiusKm={prefs.radiusKm}
            onPinChange={(pin) => updatePrefs({ pin })}
            activeId={activeId}
            onHover={setActiveId}
            onCollapse={() => toggleMap(true)}
          />
        </aside>
      </main>

      <PreferencesDialog
        open={prefsOpen}
        initial={prefs}
        areaOptions={areaOptions}
        firstVisit={firstVisit}
        onSave={(p) => {
          updatePrefs(p);
          closePrefs();
        }}
        onClose={closePrefs}
      />
    </div>
  );
}
