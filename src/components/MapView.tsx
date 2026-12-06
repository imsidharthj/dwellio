import { useEffect, useState } from 'react';
import { Circle, MapContainer, Marker, Popup, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { formatRent, jitter, type Match } from '../lib/filter';
import type { LatLng } from '../lib/prefs';

const BANGALORE: LatLng = [12.9716, 77.6146];

// A div icon avoids Leaflet's default PNG marker, whose paths break under Vite.
const pinIcon = L.divIcon({
  className: 'pin-icon',
  html: '<span></span>',
  iconSize: [20, 20],
  iconAnchor: [10, 10],
});

// Red pushpin for listings; the tip sits on the coordinate.
const PUSHPIN_SVG = `<svg width="26" height="36" viewBox="0 0 26 36" aria-hidden="true">
  <path d="M13 1C6.4 1 1 6.3 1 12.9 1 21.6 13 35 13 35s12-13.4 12-22.1C25 6.3 19.6 1 13 1z" fill="#e5383b" stroke="#a4161a" stroke-width="1.2"/>
  <circle cx="13" cy="12.5" r="4.6" fill="#fff"/>
</svg>`;
const listingIcon = (active: boolean) =>
  L.divIcon({
    className: `listing-pin${active ? ' active' : ''}`,
    html: PUSHPIN_SVG,
    iconSize: [26, 36],
    iconAnchor: [13, 35],
    popupAnchor: [0, -32],
  });
const PIN_ICON = listingIcon(false);
const PIN_ICON_ACTIVE = listingIcon(true);

interface Props {
  matches?: Match[];
  pin: LatLng | null;
  radiusKm: number;
  onPinChange: (pin: LatLng | null) => void;
  activeId?: string | null;
  onHover?: (id: string | null) => void;
  /** When set, shows a button that folds the map away. */
  onCollapse?: () => void;
}

function ClickToPin({ onPin }: { onPin: (p: LatLng) => void }) {
  useMapEvents({ click: (e) => onPin([e.latlng.lat, e.latlng.lng]) });
  return null;
}

function FlyTo({ target }: { target: LatLng | null }) {
  const map = useMap();
  useEffect(() => {
    // Only move the map when the pin lands off-screen (search, GPS), not on every click.
    if (target && !map.getBounds().pad(-0.1).contains(target)) {
      map.flyTo(target, Math.max(map.getZoom(), 13), { duration: 0.6 });
    }
  }, [map, target]);
  return null;
}

export default function MapView({ matches = [], pin, radiusKm, onPinChange, activeId, onHover, onCollapse }: Props) {
  const [flyTarget, setFlyTarget] = useState<LatLng | null>(null);
  const [gpsState, setGpsState] = useState<'idle' | 'locating' | 'error'>('idle');

  const useGps = () => {
    if (!navigator.geolocation) return setGpsState('error');
    setGpsState('locating');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const p: LatLng = [coords.latitude, coords.longitude];
        onPinChange(p);
        setFlyTarget(p);
        setGpsState('idle');
      },
      () => setGpsState('error'),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  return (
    <div className="map-wrap">
      <MapContainer center={pin ?? BANGALORE} zoom={pin ? 13 : 12} className="map" scrollWheelZoom>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <ClickToPin onPin={onPinChange} />
        <FlyTo target={flyTarget ?? pin} />

        {matches.map(({ listing: l }) => {
          const pos = jitter(l);
          if (!pos) return null;
          const active = l.id === activeId;
          return (
            <Marker
              key={l.id}
              position={pos}
              icon={active ? PIN_ICON_ACTIVE : PIN_ICON}
              zIndexOffset={active ? 1000 : 0}
              eventHandlers={{ mouseover: () => onHover?.(l.id), mouseout: () => onHover?.(null) }}
            >
              <Popup>
                <a className="map-popup" href={l.url} target="_blank" rel="noopener noreferrer">
                  <strong>{formatRent(l.rent)}</strong> · {l.locality ?? l.area}
                  <span>{l.summary}</span>
                </a>
              </Popup>
            </Marker>
          );
        })}

        {pin && (
          <>
            <Circle center={pin} radius={radiusKm * 1000} pathOptions={{ className: 'radius-circle' }} />
            <Marker
              position={pin}
              icon={pinIcon}
              zIndexOffset={2000}
              title="Your target location"
              draggable
              eventHandlers={{
                dragend: (e) => {
                  const { lat, lng } = (e.target as L.Marker).getLatLng();
                  onPinChange([lat, lng]);
                },
              }}
            />
          </>
        )}
      </MapContainer>

      <div className="map-controls">
        <button type="button" className="btn small" onClick={useGps} disabled={gpsState === 'locating'}>
          {gpsState === 'locating' ? 'Locating…' : 'Use my location'}
        </button>
        {pin && (
          <button type="button" className="btn small ghost" onClick={() => onPinChange(null)}>
            Clear pin
          </button>
        )}
        {onCollapse && (
          <button type="button" className="btn small icon" onClick={onCollapse} aria-label="Hide map" title="Hide map">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <path d="M15 4v16" />
            </svg>
          </button>
        )}
      </div>
      <p className="map-hint">
        {gpsState === 'error'
          ? 'Couldn’t get your location. Click the map to drop a pin instead.'
          : pin
            ? 'Drag the pin or click elsewhere to move it.'
            : 'Click the map to pin your office or target spot.'}
      </p>
    </div>
  );
}
