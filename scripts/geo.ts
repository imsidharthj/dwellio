// Tier 1 geocoding: static Bangalore locality centroids (no API calls).
// Keys are lowercase; aliases cover common spellings seen in posts.

const C: Record<string, [number, number]> = {
  indiranagar: [12.9784, 77.6408],
  koramangala: [12.9352, 77.6245],
  'hsr layout': [12.9121, 77.6446],
  whitefield: [12.9698, 77.7500],
  bellandur: [12.9304, 77.6784],
  marathahalli: [12.9569, 77.7011],
  'btm layout': [12.9166, 77.6101],
  jayanagar: [12.9250, 77.5938],
  'jp nagar': [12.9063, 77.5857],
  'sarjapur road': [12.9100, 77.6870],
  'electronic city': [12.8456, 77.6603],
  hebbal: [13.0358, 77.5970],
  domlur: [12.9610, 77.6387],
  'hal 2nd stage': [12.9719, 77.6412],
  'cv raman nagar': [12.9857, 77.6630],
  'old airport road': [12.9600, 77.6480],
  'murugeshpalya': [12.9567, 77.6563],
  ejipura: [12.9380, 77.6290],
  adugodi: [12.9430, 77.6100],
  'st bed layout': [12.9290, 77.6220],
  agara: [12.9240, 77.6470],
  haralur: [12.9050, 77.6690],
  'kudlu gate': [12.8920, 77.6390],
  bommanahalli: [12.9030, 77.6240],
  'kadubeesanahalli': [12.9395, 77.6950],
  brookefield: [12.9655, 77.7186],
  itpl: [12.9860, 77.7310],
  mahadevapura: [12.9890, 77.6950],
  kundalahalli: [12.9672, 77.7154],
  'aecs layout': [12.9620, 77.7140],
  hoodi: [12.9920, 77.7160],
  'kr puram': [13.0070, 77.6960],
  kasavanahalli: [12.9030, 77.6770],
  dommasandra: [12.8800, 77.7520],
  'carmelaram': [12.9050, 77.7060],
  hennur: [13.0400, 77.6400],
  'kalyan nagar': [13.0280, 77.6400],
  hrbr: [13.0190, 77.6440],
  banaswadi: [13.0140, 77.6510],
  'rt nagar': [13.0210, 77.5950],
  yelahanka: [13.1005, 77.5963],
  'manyata tech park': [13.0450, 77.6200],
  nagawara: [13.0430, 77.6230],
  thanisandra: [13.0580, 77.6330],
  malleshwaram: [13.0035, 77.5710],
  rajajinagar: [12.9910, 77.5540],
  yeshwanthpur: [13.0280, 77.5400],
  banashankari: [12.9255, 77.5468],
  basavanagudi: [12.9420, 77.5750],
  'bannerghatta road': [12.8880, 77.5970],
  arekere: [12.8870, 77.6000],
  hulimavu: [12.8780, 77.6000],
  'mg road': [12.9750, 77.6060],
  'richmond town': [12.9620, 77.6000],
  ulsoor: [12.9820, 77.6200],
  'frazer town': [12.9970, 77.6130],
  'vijayanagar': [12.9710, 77.5370],
  kengeri: [12.9080, 77.4830],
  'begur': [12.8730, 77.6280],
  'hosa road': [12.8780, 77.6580],
  'silk board': [12.9170, 77.6230],
  sarjapur: [12.8590, 77.7860],
  varthur: [12.9400, 77.7470],
  'panathur': [12.9370, 77.7130],
};

const ALIASES: Record<string, string> = {
  kormangala: 'koramangala', koramangla: 'koramangala', hsr: 'hsr layout', btm: 'btm layout',
  'j p nagar': 'jp nagar', 'jayanagara': 'jayanagar', 'e city': 'electronic city', ecity: 'electronic city',
  'electronics city': 'electronic city', 'indira nagar': 'indiranagar', 'marathalli': 'marathahalli',
  'kr puram': 'kr puram', 'k r puram': 'kr puram', 'manyata': 'manyata tech park',
  'kadubeesanahalli': 'kadubeesanahalli', 'kadubisanahalli': 'kadubeesanahalli', 'bellandur gate': 'bellandur',
  'whitefield main road': 'whitefield', 'outer ring road': 'bellandur', orr: 'bellandur',
};

export function lookupLocality(name: string | null | undefined): [number, number] | null {
  if (!name) return null;
  const key = name.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (C[key]) return C[key];
  if (ALIASES[key]) return C[ALIASES[key]];
  // "HSR Sector 2" / "JP Nagar 6th phase" -> longest known name contained in the string
  const hit = [...Object.keys(C), ...Object.keys(ALIASES)]
    .filter((k) => key.includes(k))
    .sort((a, b) => b.length - a.length)[0];
  return hit ? C[ALIASES[hit] ?? hit] : null;
}

// Rough Bangalore bounds used to sanity-check geocoder answers.
export const BLR_BOUNDS = { south: 12.75, north: 13.2, west: 77.4, east: 77.85 };
export const inBangalore = (lat: number, lng: number) =>
  lat > BLR_BOUNDS.south && lat < BLR_BOUNDS.north && lng > BLR_BOUNDS.west && lng < BLR_BOUNDS.east;
