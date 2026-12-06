import type { Listing } from '../types';
import { RENT_MAX, type LatLng, type Prefs } from './prefs';

export function distanceKm([lat1, lng1]: LatLng, [lat2, lng2]: LatLng): number {
  const rad = Math.PI / 180;
  const a =
    Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2;
  return 12_742 * Math.asin(Math.sqrt(a));
}

export interface Match {
  listing: Listing;
  distance: number | null; // km from the pin, when one is set
}

/**
 * Listings that fit the preferences. Unstated rent or gender is kept rather than
 * dropped, so a post that just didn't mention it isn't lost.
 */
export function applyFilters(listings: Listing[], p: Prefs): Match[] {
  const out: Match[] = [];
  for (const l of listings) {
    if (p.roomsOnly && l.intent !== 'offering_room') continue;
    if (p.areas.length && !p.areas.includes(l.area)) continue;
    if (p.maxRent < RENT_MAX && l.rent != null && l.rent > p.maxRent) continue;
    if (p.gender !== 'all' && l.gender !== p.gender && l.gender !== 'any' && l.gender !== 'unspecified') continue;
    if (p.roomTypes.length && !p.roomTypes.includes(l.roomType)) continue;

    let distance: number | null = null;
    if (p.pin) {
      if (l.lat == null || l.lng == null) continue;
      distance = distanceKm(p.pin, [l.lat, l.lng]);
      if (distance > p.radiusKm) continue;
    }
    out.push({ listing: l, distance });
  }
  return out;
}

/** Deterministic ~150m offset so listings sharing a locality centroid don't stack. */
export function jitter(l: Listing): LatLng | null {
  if (l.lat == null || l.lng == null) return null;
  let h = 0;
  for (const ch of l.id) h = (h * 31 + ch.charCodeAt(0)) | 0;
  const angle = ((h >>> 0) % 360) * (Math.PI / 180);
  const r = 0.0005 + (((h >>> 9) % 100) / 100) * 0.0012;
  return [l.lat + r * Math.sin(angle), l.lng + r * Math.cos(angle)];
}

export const formatRent = (rent: number | null) =>
  rent == null ? 'Rent n/a' : `₹${rent.toLocaleString('en-IN')}`;

export function timeAgo(iso: string): string {
  const mins = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}
