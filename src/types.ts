export interface Listing {
  id: string;
  source: 'reddit' | 'facebook';
  url: string;
  postedAt: string; // ISO string
  title: string;
  images: string[];
  intent: 'offering_room' | 'looking_for_room' | 'other';
  area: string; // Normalized Bangalore locality
  rent: number | null; // Monthly INR
  gender: 'male' | 'female' | 'any' | 'unspecified';
  roomType: 'private_room' | 'shared_room' | 'entire_flat' | 'unknown';
  summary: string; // 1-line clean summary
  locality: string | null; // Finer neighbourhood as written, e.g. "Domlur"
  landmark: string | null; // e.g. "Ecospace", "Manyata Tech Park"
  lat: number | null;
  lng: number | null;
}
