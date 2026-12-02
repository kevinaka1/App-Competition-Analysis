import { NextRequest, NextResponse } from 'next/server';
import gplay, { type Review as GooglePlayReview } from '@mradex77/google-play-scraper';
import { reviews as appleStoreReviews, sort as appleStoreSort, type Review as AppleStoreReview } from '@perttu/app-store-scraper';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

const REVIEW_LIMITS = { twoToThreeStars: 150, oneToBelowTwoStars: 50 } as const;
const MIN_REVIEW_WORDS = 6;
const APPLE_MAX_PAGES = 10;
const GOOGLE_SCORES = [1, 2, 3] as const;
const RATING_BANDS = ['twoToThreeStars', 'oneToBelowTwoStars'] as const;
type RatingBand = (typeof RATING_BANDS)[number];
type Store = 'appleStore' | 'googlePlay';

type AppInput = {
  name: string;
  appleAppStoreUrl: string | null;
  googlePlayUrl: string | null;
};

type Review = {
  id: string;
  store: Store;
  score: number;
  title: string | null;
  text: string;
  createdAt: string | null;
};

type ScrapedReview = Review & { store: Store };
type ReviewBuckets = Record<RatingBand, ScrapedReview[]>;
type AppReviewResult = AppInput & {
  reviews: Review[];
  errors: Partial<Record<Store, string>>;
};

function hasEnoughWords(text: string): boolean {
  // Reason: short reviews provide too little context for reliable theme clustering.
  return text.split(/\s+/).filter(Boolean).length >= MIN_REVIEW_WORDS;
}

function appleIdFromUrl(value: string): number | null {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.hostname !== 'apps.apple.com') return null;
    const id = url.pathname.match(/\/id(\d+)(?:\/|$)/)?.[1];
    return id ? Number(id) : null;
  } catch {
    return null;
  }
}

function googlePlayIdFromUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.hostname !== 'play.google.com' || url.pathname !== '/store/apps/details') return null;
    const id = url.searchParams.get('id');
    console.log(id)
    return id && /^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

function ratingBandForScore(score: number): RatingBand | null {
  if (!Number.isFinite(score) || score < 1 || score > 3) return null;
  return score < 2 ? 'oneToBelowTwoStars' : 'twoToThreeStars';
}

function emptyReviewBuckets(): ReviewBuckets {
  return { twoToThreeStars: [], oneToBelowTwoStars: [] };
}

function hasReachedReviewLimits(buckets: ReviewBuckets): boolean {
  return RATING_BANDS.every((band) => buckets[band].length >= REVIEW_LIMITS[band]);
}

function normalizeAppleReview(review: AppleStoreReview): ScrapedReview | null {
  const text = typeof review.text === 'string' ? review.text.trim() : '';
  if (!text || !hasEnoughWords(text) || !ratingBandForScore(review.score)) return null;
  return {
    id: review.id,
    store: 'appleStore',
    score: review.score,
    title: review.title || null,
    text,
    createdAt: review.updated || null
  };
}

function normalizeGoogleReview(review: GooglePlayReview): ScrapedReview | null {
  const text = typeof review.text === 'string' ? review.text.trim() : '';
  if (!text || !hasEnoughWords(text) || !ratingBandForScore(review.score)) return null;
  return {
    id: review.id,
    store: 'googlePlay',
    score: review.score,
    title: review.title || null,
    text,
    createdAt: review.date || null
  };
}

function stripReviewMetadata(reviews: ScrapedReview[]): Review[] {
  return reviews.map(({ id, store, score, title, text, createdAt }) => ({ id, store, score, title, text, createdAt }));
}

function addReview(buckets: ReviewBuckets, review: ScrapedReview, seenIds: Set<string>) {
  const band = ratingBandForScore(review.score);
  if (!band || buckets[band].length >= REVIEW_LIMITS[band]) return;
  const key = `${review.store}:${review.id}`;
  if (seenIds.has(key)) return;
  seenIds.add(key);
  buckets[band].push(review);
}

async function fetchAppleReviews(appId: number): Promise<ReviewBuckets> {
  const buckets = emptyReviewBuckets();
  const seenIds = new Set<string>();
  const seenPageReviewIds = new Set<string>();

  for (let page = 1; page <= APPLE_MAX_PAGES && !hasReachedReviewLimits(buckets); page += 1) {
    const pageReviews = await appleStoreReviews({
      id: appId,
      country: 'us',
      sort: appleStoreSort.RECENT,
      page,
      requestOptions: { timeout: 15_000, retries: 1 }
    });
    if (pageReviews.length === 0) break;

    let newPageReviewCount = 0;
    for (const rawReview of pageReviews) {
      if (!seenPageReviewIds.has(rawReview.id)) newPageReviewCount += 1;
      seenPageReviewIds.add(rawReview.id);
      const review = normalizeAppleReview(rawReview);
      if (review) addReview(buckets, review, seenIds);
    }
    // Reason: keep paging through out-of-band reviews to find older reviews in the requested rating bands.
    if (newPageReviewCount === 0) break;
  }
  return buckets;
}

async function fetchGoogleReviews(appId: string): Promise<ReviewBuckets> {
  const reviewsByScore = await Promise.all(GOOGLE_SCORES.map(async (score) => gplay.reviewsAll({
    appId,
    score,
    sort: gplay.sort.NEWEST,
    country: 'us',
    lang: 'en',
    maxReviews: score === 1 ? REVIEW_LIMITS.oneToBelowTwoStars : REVIEW_LIMITS.twoToThreeStars,
    throttle: 1,
    requestOptions: { timeoutMs: 15_000, retries: 1 }
  })));
  const buckets = emptyReviewBuckets();
  const seenIds = new Set<string>();
  const normalizedByScore = reviewsByScore.map((scoreReviews) => scoreReviews
    .map(normalizeGoogleReview)
    .filter((review): review is ScrapedReview => review !== null));
  const maxReviewsAtOneScore = Math.max(0, ...normalizedByScore.map((reviews) => reviews.length));

  // Reason: alternate 2- and 3-star reviews so one score does not fill the entire 2–3-star quota.
  for (let index = 0; index < maxReviewsAtOneScore; index += 1) {
    for (const scoreReviews of normalizedByScore) {
      const review = scoreReviews[index];
      if (review) addReview(buckets, review, seenIds);
    }
  }
  return buckets;
}

function combineStoreReviews(apple: ReviewBuckets | null, google: ReviewBuckets | null): ScrapedReview[] {
  const combined = emptyReviewBuckets();
  const seenIds = new Set<string>();
  for (const band of RATING_BANDS) {
    const appleReviews = apple?.[band] ?? [];
    const googleReviews = google?.[band] ?? [];
    let appleIndex = 0;
    let googleIndex = 0;

    while (combined[band].length < REVIEW_LIMITS[band] && (appleIndex < appleReviews.length || googleIndex < googleReviews.length)) {
      const appleReview = appleReviews[appleIndex++];
      if (appleReview) addReview(combined, appleReview, seenIds);
      const googleReview = googleReviews[googleIndex++];
      if (googleReview) addReview(combined, googleReview, seenIds);
    }
  }
  return [...combined.twoToThreeStars, ...combined.oneToBelowTwoStars];
}

async function mapWithConcurrency<T, U>(items: T[], concurrency: number, mapper: (item: T) => Promise<U>): Promise<U[]> {
  const results = new Array<U>(items.length);
  let nextIndex = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex++;
      results[index] = await mapper(items[index]);
    }
  }));
  return results;
}

async function fetchAppReviews(app: AppInput): Promise<AppReviewResult> {
  const appleId = app.appleAppStoreUrl ? appleIdFromUrl(app.appleAppStoreUrl) : null;
  const googlePlayId = app.googlePlayUrl ? googlePlayIdFromUrl(app.googlePlayUrl) : null;
  const errors: AppReviewResult['errors'] = {};

  const [appleResult, googleResult] = await Promise.all([
    appleId
      ? fetchAppleReviews(appleId).then((reviews) => ({ reviews })).catch((error: unknown) => {
        console.error(`[reviews API] Apple Store scrape failed for ${app.name}`, error);
        return { error: 'Could not load Apple App Store reviews.' };
      })
      : Promise.resolve(null),
    googlePlayId
      ? fetchGoogleReviews(googlePlayId).then((reviews) => ({ reviews })).catch((error: unknown) => {
        console.error(`[reviews API] Google Play scrape failed for ${app.name}`, error);
        return { error: 'Could not load Google Play reviews.' };
      })
      : Promise.resolve(null)
  ]);

  if (appleResult && 'error' in appleResult) errors.appleStore = appleResult.error;
  if (googleResult && 'error' in googleResult) errors.googlePlay = googleResult.error;
  const apple = appleResult && 'reviews' in appleResult ? appleResult.reviews : null;
  const google = googleResult && 'reviews' in googleResult ? googleResult.reviews : null;

  return { ...app, reviews: stripReviewMetadata(combineStoreReviews(apple, google)), errors };
}

export async function POST(request: NextRequest) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }

  const candidates = typeof payload === 'object' && payload !== null && 'apps' in payload
    ? (payload as { apps?: unknown }).apps
    : undefined;
  if (!Array.isArray(candidates) || candidates.length < 1 || candidates.length > 10) {
    return NextResponse.json({ error: 'apps must contain between 1 and 10 app listings.' }, { status: 400 });
  }

  const apps: AppInput[] = [];
  for (const [index, candidate] of candidates.entries()) {
    if (typeof candidate !== 'object' || candidate === null) {
      return NextResponse.json({ error: `apps[${index}] must be an object.` }, { status: 400 });
    }
    const app = candidate as Record<string, unknown>;
    const name = typeof app.name === 'string' ? app.name.trim() : '';
    const appleAppStoreUrl = app.appleAppStoreUrl;
    const googlePlayUrl = app.googlePlayUrl;
    if (!name) return NextResponse.json({ error: `apps[${index}].name is required.` }, { status: 400 });
    if (appleAppStoreUrl !== null && (typeof appleAppStoreUrl !== 'string' || !appleIdFromUrl(appleAppStoreUrl))) {
      return NextResponse.json({ error: `apps[${index}].appleAppStoreUrl must be an Apple App Store listing URL or null.` }, { status: 400 });
    }
    if (googlePlayUrl !== null && (typeof googlePlayUrl !== 'string' || !googlePlayIdFromUrl(googlePlayUrl))) {
      return NextResponse.json({ error: `apps[${index}].googlePlayUrl must be a Google Play listing URL or null.` }, { status: 400 });
    }
    if (!appleAppStoreUrl && !googlePlayUrl) {
      return NextResponse.json({ error: `apps[${index}] must have at least one store listing URL.` }, { status: 400 });
    }
    apps.push({ name, appleAppStoreUrl: appleAppStoreUrl as string | null, googlePlayUrl: googlePlayUrl as string | null });
  }

  const results = await mapWithConcurrency(apps, 3, fetchAppReviews);
  console.log('[reviews API]', JSON.stringify({ apps: results, reviewLimitsPerApp: REVIEW_LIMITS }, null, 2));
  return NextResponse.json({ apps: results, reviewLimitsPerApp: REVIEW_LIMITS });
}
