import type { LatLng } from './prefs';

// Nominatim's policy forbids autocomplete, so this runs only on an explicit search.
const BLR_VIEWBOX = '77.4,13.2,77.85,12.75';

export async function geocodePlace(query: string): Promise<{ pin: LatLng; label: string } | null> {
  const qs = new URLSearchParams({
    q: `${query}, Bengaluru`,
    format: 'jsonv2',
    limit: '1',
    countrycodes: 'in',
    viewbox: BLR_VIEWBOX,
    bounded: '1',
  });
  const res = await fetch(`https://nominatim.openstreetmap.org/search?${qs}`, {
    headers: { 'Accept-Language': 'en' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const [hit] = (await res.json()) as { lat: string; lon: string; name?: string; display_name: string }[];
  if (!hit) return null;
  return { pin: [Number(hit.lat), Number(hit.lon)], label: hit.name || hit.display_name.split(',')[0] };
}
