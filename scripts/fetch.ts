// Scrapes Reddit RSS (Apify fallback) + Facebook via Apify, within a hard monthly budget, enriches unseen posts with
// Gemini, and writes a pruned, newest-first listings.json.
import 'dotenv/config';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { Listing } from '../src/types';
import { AREAS } from '../src/lib/areas';
import { BLR_BOUNDS, inBangalore, lookupLocality } from './geo';

const OUT_FILE = process.env.LISTINGS_PATH ?? 'listings.json';
const GEOCACHE_FILE = process.env.GEOCACHE_PATH ?? 'geocache.json';
const META_FILE = process.env.META_PATH ?? 'meta.json';
const MAX_GEOCODES_PER_RUN = 20; // Nominatim allows 1 req/s; keep runs short
const USER_AGENT = 'Dwellio/1.0 (personal flatmate finder)';
const SUBREDDITS = ['FlatandFlatmatesBLR', 'FlatmatesinBangalore', 'FlatsAndFlatmatesBLR'];
const FB_GROUP = 'https://www.facebook.com/groups/flat.and.flatmates.without.brokers.bangalore/';
const POSTS_PER_SOURCE = 25;
// Retention: listings older than this are pruned on every run (hourly).
const MAX_AGE_DAYS = Number(process.env.MAX_AGE_DAYS) || 20;
const GEMINI_MODEL = process.env.GEMINI_MODEL ?? 'gemini-3.5-flash-lite';
const GEMINI_BATCH = 10;
const MAX_NEW_PER_RUN = Number(process.env.MAX_NEW_PER_RUN) || 60;


interface RawPost {
  id: string;
  source: Listing['source'];
  url: string;
  postedAt: string;
  title: string;
  text: string;
  images: string[];
}

type Enriched = Pick<
  Listing,
  'id' | 'intent' | 'area' | 'rent' | 'gender' | 'roomType' | 'summary' | 'locality' | 'landmark'
>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchWithRetry(url: string, init: RequestInit = {}, tries = 4): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, init);
    if (res.ok || attempt >= tries || (res.status !== 429 && res.status < 500)) return res;
    const wait = Number(res.headers.get('retry-after')) * 1000 || 2000 * 2 ** attempt;
    console.warn(`  ${res.status} from ${new URL(url).host}, retrying in ${wait / 1000}s`);
    await sleep(wait);
  }
}

// ---------- Reddit (Atom RSS) ----------

function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

const tag = (xml: string, name: string) =>
  xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`))?.[1]?.trim() ?? '';

function parseAtom(xml: string): RawPost[] {
  const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) ?? [];
  return entries.map((entry) => {
    const html = decodeEntities(tag(entry, 'content'));
    const images = [...html.matchAll(/<img[^>]+src="([^"]+)"/g)]
      .map((m) => decodeEntities(m[1]))
      .filter((src) => /redd\.it|redditmedia\.com|imgur/.test(src));
    const text = decodeEntities(
      html
        .replace(/<br\s*\/?>|<\/p>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/submitted by\s+\/u\/\S+[\s\S]*$/i, ''),
    )
      .replace(/[ \t]+/g, ' ')
      .replace(/\n\s*\n+/g, '\n')
      .trim();
    const published = tag(entry, 'published') || tag(entry, 'updated');
    return {
      id: `reddit_${tag(entry, 'id').replace(/^t3_/, '')}`,
      source: 'reddit',
      url: entry.match(/<link[^>]+href="([^"]+)"/)?.[1] ?? '',
      postedAt: new Date(published).toISOString(),
      title: decodeEntities(tag(entry, 'title')),
      text,
      images: [...new Set(images)],
    };
  });
}

async function fetchReddit(): Promise<RawPost[]> {
  const posts: RawPost[] = [];
  for (const sub of SUBREDDITS) {
    const url = `https://www.reddit.com/r/${sub}/new/.rss?limit=${POSTS_PER_SOURCE}`;
    try {
      const res = await fetchWithRetry(url, { headers: { 'User-Agent': USER_AGENT } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const parsed = parseAtom(await res.text()).slice(0, POSTS_PER_SOURCE);
      console.log(`  r/${sub}: ${parsed.length} posts`);
      posts.push(...parsed);
    } catch (err) {
      console.warn(`  r/${sub}: failed (${(err as Error).message})`);
    }
    await sleep(2000); // be polite to the unauthenticated RSS endpoint
  }
  return posts;
}

// ---------- Apify (budget-guarded) ----------
// Apify bills per result, so every run is capped twice: we compute a per-run
// budget from the month's remaining credit, and Apify enforces it server-side
// via maxItems + maxTotalChargeUsd. Runs are never retried (a retry = a 2nd bill).

const env = (name: string, fallback: number) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && process.env[name] !== '' ? v : fallback;
};
const APIFY_MONTHLY_CAP_USD = env('APIFY_MONTHLY_CAP_USD', 4.5); // leave headroom under the $5 free tier
const APIFY_EVERY_HOURS = env('APIFY_EVERY_HOURS', 4); // min hours between paid scrapes
const APIFY_MAX_RUN_USD = env('APIFY_MAX_RUN_USD', 0.25); // absolute ceiling for a single run
const APIFY_MIN_ITEMS = 3; // below this a run isn't worth its start fee

// USD per event (FREE tier), from the actors' published pricing.
const PRICING = {
  reddit: { actor: 'apify~reddit-scraper', start: 0.001, item: 0.004 },
  // start + one "filter-applied" event for onlyPostsNewerThan
  facebook: { actor: 'apify~facebook-groups-scraper', start: 0.003, item: 0.005 },
} as const;

const apifyHeaders = (token: string) => ({
  Authorization: `Bearer ${token}`,
  'Content-Type': 'application/json',
});

/** Start time (ms) of the actor's most recent run, or 0 if it has never run. */
async function lastRunAt(actor: string, token: string): Promise<number> {
  const res = await fetch(`https://api.apify.com/v2/acts/${actor}/runs?desc=1&limit=1`, {
    headers: apifyHeaders(token),
  });
  if (!res.ok) throw new Error(`runs HTTP ${res.status}`);
  const started = (await res.json()).data?.items?.[0]?.startedAt;
  return started ? Date.parse(started) : 0;
}

const HOUR = 3_600_000;
// GitHub's cron fires a few minutes late (or not at all), so allow some slack.
const SLACK = 15 * 60_000;

/**
 * Which paid source is due, judged from Apify's own run history rather than the
 * clock hour, so a skipped GitHub schedule only delays the next scrape.
 * Facebook gets 2 of every 3 paid runs: it only bills for posts newer than our
 * latest, so nearly every paid item is a new listing. Reddit gets the third.
 */
async function dueSource(
  needReddit: boolean,
  token: string,
): Promise<{ source: 'reddit' | 'facebook'; sinceLastMs: number } | null> {
  const [fb, rd] = await Promise.all([
    lastRunAt(PRICING.facebook.actor, token),
    lastRunAt(PRICING.reddit.actor, token),
  ]);
  const sinceLast = Date.now() - Math.max(fb, rd);
  if (!process.env.APIFY_FORCE && sinceLast < APIFY_EVERY_HOURS * HOUR - SLACK) {
    console.log(`  Apify: last paid run ${(sinceLast / HOUR).toFixed(1)}h ago, next after ${APIFY_EVERY_HOURS}h, skipping`);
    return null;
  }
  const source = needReddit && Date.now() - rd >= 3 * APIFY_EVERY_HOURS * HOUR - SLACK ? 'reddit' : 'facebook';
  return { source, sinceLastMs: sinceLast };
}

/**
 * USD this run may spend: the remaining credit's share for the hours since the
 * last paid run. GitHub skips many scheduled runs, so pacing by elapsed time
 * (not by an assumed run count) lets a late run catch up instead of underspending.
 */
async function apifyRunBudget(sinceLastMs: number, token: string): Promise<number> {
  const res = await fetch('https://api.apify.com/v2/users/me/limits', { headers: apifyHeaders(token) });
  if (!res.ok) throw new Error(`limits HTTP ${res.status}`);
  const { data } = await res.json();
  const used: number = data.current.monthlyUsageUsd;
  const cap = Math.min(APIFY_MONTHLY_CAP_USD, data.limits.maxMonthlyUsageUsd - 0.25);
  const hoursLeft = (Date.parse(data.monthlyUsageCycle.endAt) - Date.now()) / 3_600_000;
  const coveredHours = Math.min(Math.max(sinceLastMs / HOUR, APIFY_EVERY_HOURS), hoursLeft);
  const budget = Math.max(0, Math.min(APIFY_MAX_RUN_USD, ((cap - used) * coveredHours) / Math.max(hoursLeft, 1)));
  console.log(
    `  Apify: $${used.toFixed(3)} of $${cap.toFixed(2)} cap used, ${hoursLeft.toFixed(0)}h left in cycle, covering ${coveredHours.toFixed(1)}h -> $${budget.toFixed(4)} this run`,
  );
  return budget;
}

const itemsFor = (usd: number, p: { start: number; item: number }) => Math.floor((usd - p.start) / p.item);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function runActor(actor: string, input: object, maxItems: number, maxUsd: number, token: string): Promise<any[]> {
  const h = apifyHeaders(token);
  const qs = `maxItems=${maxItems}&maxTotalChargeUsd=${maxUsd.toFixed(4)}&waitForFinish=60`;
  const start = await fetch(`https://api.apify.com/v2/acts/${actor}/runs?${qs}`, {
    method: 'POST',
    headers: h,
    body: JSON.stringify(input),
  });
  if (!start.ok) throw new Error(`HTTP ${start.status}: ${(await start.text()).slice(0, 200)}`);
  let run = (await start.json()).data;
  const deadline = Date.now() + 8 * 60_000;
  while (!['SUCCEEDED', 'FAILED', 'ABORTED', 'TIMED-OUT'].includes(run.status)) {
    if (Date.now() > deadline) {
      await fetch(`https://api.apify.com/v2/actor-runs/${run.id}/abort`, { method: 'POST', headers: h });
      throw new Error(`run ${run.id} took too long, aborted`);
    }
    await sleep(10_000);
    run = (await (await fetch(`https://api.apify.com/v2/actor-runs/${run.id}`, { headers: h })).json()).data;
  }
  console.log(`    ${actor}: ${run.status}, $${(run.usageTotalUsd ?? 0).toFixed(4)}`);
  const items = await fetch(`https://api.apify.com/v2/datasets/${run.defaultDatasetId}/items?clean=1`, { headers: h });
  return items.ok ? items.json() : [];
}

const isImage = (u: unknown): u is string =>
  typeof u === 'string' && /^https:\/\//.test(u) && /i\.redd\.it|preview\.redd\.it|redditmedia\.com|imgur|\.(jpe?g|png|webp)/i.test(u);

async function fetchRedditApify(maxItems: number, maxUsd: number, token: string): Promise<RawPost[]> {
  const items = await runActor(
    PRICING.reddit.actor,
    {
      scrapeMode: 'posts',
      startUrls: SUBREDDITS.map((s) => ({ url: `https://www.reddit.com/r/${s}/new/` })),
      communitySort: 'new',
      maxPostsPerCommunity: Math.ceil(maxItems / SUBREDDITS.length),
      includeNsfw: false,
    },
    maxItems,
    maxUsd,
    token,
  );
  return items
    .filter((it) => it.id && it.url && it.createdAt)
    .map((it): RawPost => ({
      id: `reddit_${it.id}`, // same id scheme as RSS so dedupe works across both
      source: 'reddit',
      url: it.url,
      postedAt: new Date(it.createdAt).toISOString(),
      title: it.title ?? '',
      text: it.body ?? '',
      images: [...new Set([it.contentUrl, ...(it.imageUrls ?? []), ...(it.mediaUrls ?? []), it.thumbnailUrl].filter(isImage))],
    }));
}

async function fetchFacebook(maxItems: number, maxUsd: number, since: string, token: string): Promise<RawPost[]> {
  const items = await runActor(
    PRICING.facebook.actor,
    {
      startUrls: [{ url: FB_GROUP }],
      resultsLimit: maxItems,
      viewOption: 'CHRONOLOGICAL',
      onlyPostsNewerThan: since, // don't pay for posts we already have
    },
    maxItems,
    maxUsd,
    token,
  );
  return items
    .filter((it) => it.text && (it.postId || it.id || it.url))
    .map((it): RawPost => {
      const text: string = it.text;
      return {
        id: `facebook_${it.postId ?? it.id ?? it.url}`,
        source: 'facebook',
        url: it.url ?? it.facebookUrl ?? FB_GROUP,
        postedAt: new Date(it.time ?? it.date ?? Date.now()).toISOString(),
        title: text.split('\n')[0].slice(0, 120),
        text,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        images: (it.attachments ?? []).map((a: any) => a?.photo_image?.uri ?? a?.image?.uri ?? a?.thumbnail).filter(isImage),
      };
    });
}

/** Paid sources. Reddit goes through Apify only when the free RSS path came back empty. */
async function fetchApify(needReddit: boolean, existing: Listing[]): Promise<RawPost[]> {
  const token = process.env.APIFY_API_TOKEN;
  if (!token) {
    console.log('  APIFY_API_TOKEN not set, skipping paid sources');
    return [];
  }
  const posts: RawPost[] = [];
  try {
    const due = await dueSource(needReddit, token);
    const budget = due ? await apifyRunBudget(due.sinceLastMs, token) : 0;
    // One source per paid run: split, a small budget leaves each too few items.
    const sources = due ? [due.source] : [];
    const share = budget;
    for (const src of sources) {
      const n = itemsFor(share, PRICING[src]);
      if (n < APIFY_MIN_ITEMS) {
        if (budget > 0) console.log(`  ${src} (Apify): budget too small for ${APIFY_MIN_ITEMS} items, skipping`);
        continue;
      }
      try {
        const latestFb = existing.find((l) => l.source === 'facebook')?.postedAt;
        const got =
          src === 'reddit'
            ? await fetchRedditApify(n, share, token)
            : await fetchFacebook(n, share, latestFb ?? `${MAX_AGE_DAYS} days`, token);
        console.log(`  ${src} (Apify): ${got.length} posts (max ${n})`);
        posts.push(...got);
      } catch (err) {
        console.warn(`  ${src} (Apify): failed (${(err as Error).message})`);
      }
    }
  } catch (err) {
    console.warn(`  Apify: budget check failed, skipping paid sources (${(err as Error).message})`);
  }
  return posts;
}

// ---------- Gemini enrichment ----------

const responseSchema = {
  type: 'ARRAY',
  items: {
    type: 'OBJECT',
    properties: {
      id: { type: 'STRING' },
      intent: { type: 'STRING', enum: ['offering_room', 'looking_for_room', 'other'] },
      area: { type: 'STRING', enum: [...AREAS] },
      rent: { type: 'INTEGER', nullable: true },
      gender: { type: 'STRING', enum: ['male', 'female', 'any', 'unspecified'] },
      roomType: { type: 'STRING', enum: ['private_room', 'shared_room', 'entire_flat', 'unknown'] },
      summary: { type: 'STRING' },
      locality: { type: 'STRING', nullable: true },
      landmark: { type: 'STRING', nullable: true },
    },
    required: ['id', 'intent', 'area', 'rent', 'gender', 'roomType', 'summary', 'locality', 'landmark'],
  },
};

const PROMPT = `You classify Bangalore flat/flatmate posts. For each post return:
- intent: "offering_room" if the poster HAS a room/flat/bed to give (flatmate wanted, room available, replacement needed, lease takeover). "looking_for_room" if the poster NEEDS a place to stay. "other" for anything else (questions, PG ads with no specifics, spam, furniture sales).
- area: map the locality to the closest of: ${AREAS.join(', ')}. Nearby localities map to the closest (e.g. Domlur/HAL/CV Raman Nagar -> Indiranagar; Ejipura/Adugodi -> Koramangala; Agara/Haralur -> HSR Layout; Kadubeesanahalli/Brookefield/ITPL/Mahadevapura -> Whitefield or Marathahalli by proximity; Kasavanahalli/Dommasandra -> Sarjapur Road; Banashankari -> Jayanagar). Use "Other" if unknown or outside these.
- rent: monthly rent in INR for ONE person as an integer (e.g. "18k" -> 18000, "20-22k" -> 20000). null if not stated. Never return deposit as rent.
- gender: the gender the flatmate must be ("male", "female"), "any" if explicitly open to all, else "unspecified".
- roomType: private_room, shared_room, entire_flat, or unknown.
- summary: one short, clean line (max 90 chars) describing the offer/need, no emojis, no phone numbers.
- locality: the most specific neighbourhood named, as written but correctly spelled (e.g. "Domlur", "HSR Sector 2", "Kadubeesanahalli"). null if none.
- landmark: a specific named apartment society, tech park, metro station, or road near the place (e.g. "Prestige Shantiniketan", "Ecospace", "Indiranagar Metro", "100 Feet Road"). null if none.
Return exactly one object per input post, echoing its id.`;

async function enrich(batch: RawPost[], apiKey: string): Promise<Enriched[]> {
  const input = batch.map((p) => ({ id: p.id, title: p.title, text: p.text.slice(0, 2000) }));
  const res = await fetchWithRetry(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: PROMPT }] },
        contents: [{ role: 'user', parts: [{ text: JSON.stringify(input) }] }],
        generationConfig: { responseMimeType: 'application/json', responseSchema, temperature: 0 },
      }),
    },
  );
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  const text: string | undefined = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error(`Gemini returned no content: ${JSON.stringify(data).slice(0, 300)}`);
  return JSON.parse(text) as Enriched[];
}

function toListing(post: RawPost, e: Enriched): Listing {
  return {
    id: post.id,
    source: post.source,
    url: post.url,
    postedAt: post.postedAt,
    title: post.title,
    images: post.images,
    intent: e.intent,
    area: (AREAS as readonly string[]).includes(e.area) ? e.area : 'Other',
    rent: typeof e.rent === 'number' && e.rent > 0 ? Math.round(e.rent) : null,
    gender: e.gender,
    roomType: e.roomType,
    summary: e.summary.trim(),
    locality: e.locality?.trim() || null,
    landmark: e.landmark?.trim() || null,
    lat: null,
    lng: null,
  };
}

// ---------- Geocoding ----------
// Tier 2: named landmarks via Nominatim, cached forever in geocache.json so each
// landmark is looked up at most once. Tier 1 (static table) covers the rest.

type GeoCache = Record<string, [number, number] | null>;
let geocodesThisRun = 0;

const kmBetween = ([la1, lo1]: [number, number], [la2, lo2]: [number, number]) => {
  const rad = Math.PI / 180;
  const a =
    Math.sin(((la2 - la1) * rad) / 2) ** 2 +
    Math.cos(la1 * rad) * Math.cos(la2 * rad) * Math.sin(((lo2 - lo1) * rad) / 2) ** 2;
  return 12_742 * Math.asin(Math.sqrt(a));
};

// `near` is the post's locality/area centroid. Names like "100 Feet Road" exist
// all over the city, so a hit more than 5 km from it is treated as a miss.
async function geocodeLandmark(
  landmark: string,
  near: [number, number] | null,
  cache: GeoCache,
): Promise<[number, number] | null> {
  const key = `${landmark.toLowerCase().trim()}|${near?.join(',') ?? ''}`;
  if (key in cache) return cache[key];
  if (geocodesThisRun >= MAX_GEOCODES_PER_RUN) return null; // try again next run
  geocodesThisRun++;
  await sleep(1500);
  const { west, north, east, south } = BLR_BOUNDS;
  const qs = new URLSearchParams({
    q: `${landmark}, Bengaluru`,
    format: 'jsonv2',
    limit: '1',
    countrycodes: 'in',
    viewbox: `${west},${north},${east},${south}`,
    bounded: '1',
  });
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/search?${qs}`, {
      headers: { 'User-Agent': USER_AGENT },
    });
    if (!res.ok) return null; // transient; don't cache
    const [hit] = (await res.json()) as { lat: string; lon: string }[];
    const coords: [number, number] | null = hit ? [Number(hit.lat), Number(hit.lon)] : null;
    const plausible = coords && inBangalore(...coords) && (!near || kmBetween(coords, near) <= 5);
    cache[key] = plausible ? coords : null;
    return cache[key];
  } catch {
    return null;
  }
}

async function locate(l: Listing, cache: GeoCache): Promise<void> {
  const centroid = lookupLocality(l.locality) || lookupLocality(l.area);
  const coords = (l.landmark && (await geocodeLandmark(l.landmark, centroid, cache))) || centroid;
  [l.lat, l.lng] = coords ?? [null, null];
}

function readJson<T>(file: string, fallback: T): T {
  if (!existsSync(file)) return fallback;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T;
  } catch {
    console.warn(`  could not parse ${file}, starting fresh`);
    return fallback;
  }
}

// ---------- Repost detection ----------
// People post the same ad to several subreddits (or twice in one), each with its
// own id. The title, minus emoji, punctuation and case, identifies a repost.

function fingerprint(title: string): string | null {
  const key = title.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '');
  return key.length >= 15 ? key : null; // short titles ("Room available") are too generic
}

/** Keeps the first listing per fingerprint; pass newest-first to keep the newest. */
function dropReposts<T extends { title: string }>(items: T[], seen = new Set<string>()): T[] {
  return items.filter((item) => {
    const key = fingerprint(item.title);
    if (!key) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// ---------- main ----------

async function main() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY is not set');

  // A missing file means a first run; an unreadable one must not be replaced by an empty list.
  const existing = (existsSync(OUT_FILE) ? (JSON.parse(readFileSync(OUT_FILE, 'utf8')) as Listing[]) : []).filter(
    (l) => l && l.id,
  );
  const geocache = readJson<GeoCache>(GEOCACHE_FILE, {});
  const seen = new Set(existing.map((l) => l.id));
  const cutoff = Date.now() - MAX_AGE_DAYS * 86_400_000;
  console.log(`Loaded ${existing.length} existing listings`);

  console.log('Fetching sources...');
  const rss = await fetchReddit();
  const raw = [...rss, ...(await fetchApify(rss.length === 0, existing))];
  // Newest first, capped to stay inside Gemini's free-tier daily quota; RSS
  // posts beyond the cap are picked up on the next run.
  const knownTitles = new Set(existing.map((l) => fingerprint(l.title)).filter((k): k is string => k != null));
  const candidates = [...new Map(raw.map((p) => [p.id, p])).values()]
    .filter((p) => !seen.has(p.id) && Date.parse(p.postedAt) >= cutoff)
    .sort((a, b) => Date.parse(b.postedAt) - Date.parse(a.postedAt));
  // Reposts of a listing we already have never reach Gemini.
  const unseen = dropReposts(candidates, knownTitles).slice(0, MAX_NEW_PER_RUN);
  if (candidates.length > unseen.length) console.log(`  skipped ${candidates.length - unseen.length} reposts / over cap`);
  console.log(`${raw.length} fetched, ${unseen.length} unseen -> Gemini (${GEMINI_MODEL})`);

  const fresh: Listing[] = [];
  for (let i = 0; i < unseen.length; i += GEMINI_BATCH) {
    const batch = unseen.slice(i, i + GEMINI_BATCH);
    try {
      const byId = new Map((await enrich(batch, apiKey)).map((e) => [e.id, e]));
      for (const post of batch) {
        const e = byId.get(post.id);
        if (e) fresh.push(toListing(post, e));
        else console.warn(`  no enrichment for ${post.id}`);
      }
    } catch (err) {
      // Leave these unseen so the next run retries them.
      console.warn(`  batch ${i / GEMINI_BATCH + 1} failed: ${(err as Error).message}`);
    }
  }

  const listings = dropReposts(
    [...fresh, ...existing]
      .filter((l) => Date.parse(l.postedAt) >= cutoff)
      .sort((a, b) => Date.parse(b.postedAt) - Date.parse(a.postedAt)),
  );

  // New listings, plus older ones from before coordinates existed.
  const toLocate = listings.filter((l) => l.lat == null);
  for (const l of toLocate) await locate(l, geocache);
  const located = listings.filter((l) => l.lat != null).length;
  console.log(`Geocoded ${toLocate.length} (${geocodesThisRun} Nominatim calls); ${located}/${listings.length} have coordinates`);

  writeFileSync(GEOCACHE_FILE, JSON.stringify(geocache, null, 2) + '\n');
  writeFileSync(OUT_FILE, JSON.stringify(listings, null, 2) + '\n');
  // Display only (the site's "Updated" label); the paid-scrape cooldown reads Apify's run history.
  writeFileSync(META_FILE, JSON.stringify({ lastRunAt: new Date().toISOString(), total: listings.length, added: fresh.length }) + '\n');
  console.log(`Wrote ${listings.length} listings (${fresh.length} new) to ${OUT_FILE}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
