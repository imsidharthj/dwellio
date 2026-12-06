import type { Listing } from '../types';

export type GenderPref = 'male' | 'female' | 'all';
export type LatLng = [number, number];

export interface Prefs {
  areas: string[]; // empty = all areas
  maxRent: number; // RENT_MAX means "no limit"
  gender: GenderPref;
  roomTypes: Listing['roomType'][]; // empty = all room types
  roomsOnly: boolean; // only intent === 'offering_room'
  pin: LatLng | null; // office / target location
  radiusKm: number;
}

export const RENT_MIN = 5_000;
export const RENT_MAX = 50_000;
export const RENT_STEP = 1_000;
export const RADIUS_MIN = 2;
export const RADIUS_MAX = 15;

export const DEFAULT_PREFS: Prefs = {
  areas: [],
  maxRent: RENT_MAX,
  gender: 'all',
  roomTypes: [],
  roomsOnly: true,
  pin: null,
  radiusKm: 5,
};

const KEY = 'dwellio:prefs';
const ONBOARDED_KEY = 'dwellio:onboarded';

// Storage can throw (private mode, blocked site data); preferences are a convenience.
export function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...DEFAULT_PREFS, ...JSON.parse(raw) } : DEFAULT_PREFS;
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePrefs(prefs: Prefs): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    /* ignore */
  }
}

export function isOnboarded(): boolean {
  try {
    return localStorage.getItem(ONBOARDED_KEY) === '1';
  } catch {
    return true; // don't nag on every visit if we can't remember the answer
  }
}

export function markOnboarded(): void {
  try {
    localStorage.setItem(ONBOARDED_KEY, '1');
  } catch {
    /* ignore */
  }
}

export const ROOM_TYPE_LABELS: Record<Listing['roomType'], string> = {
  private_room: 'Private room',
  shared_room: 'Shared room',
  entire_flat: 'Entire flat',
  unknown: 'Unknown',
};
