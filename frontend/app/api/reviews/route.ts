import { NextRequest, NextResponse } from 'next/server';
import gplay, { type Review as GooglePlayReview } from '@mradex77/google-play-scraper';
import { reviews as appleStoreReviews, sort as appleStoreSort, type Review as AppleStoreReview } from '@perttu/app-store-scraper';
import { MAX_REVIEWS_PER_STORE_PER_APP, type ReviewStarScore } from '@/lib/review-limits';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

const MIN_REVIEW_WORDS = 6;
const APPLE_MAX_PAGES = 10;
const DEFAULT_STARS: StarScore[] = [1, 2, 3];
type StarScore = ReviewStarScore;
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
type ReviewBuckets = Map<StarScore, ScrapedReview[]>;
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
    return id && /^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

function isStarScore(value: unknown): value is StarScore {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5;
}

function emptyReviewBuckets(stars: StarScore[]): ReviewBuckets {
  return new Map(stars.map((score) => [score, []]));
}

function bucketsAreFull(buckets: ReviewBuckets, limitPerStar: number): boolean {
  return [...buckets.values()].every((reviews) => reviews.length >= limitPerStar);
}

function normalizeAppleReview(review: AppleStoreReview, selectedStars: Set<StarScore>): ScrapedReview | null {
  const text = typeof review.text === 'string' ? review.text.trim() : '';
  if (!text || !hasEnoughWords(text) || !selectedStars.has(review.score as StarScore)) return null;
  return {
    id: review.id,
    store: 'appleStore',
    score: review.score,
    title: review.title || null,
    text,
    createdAt: review.updated || null
  };
}

function normalizeGoogleReview(review: GooglePlayReview, selectedStars: Set<StarScore>): ScrapedReview | null {
  const text = typeof review.text === 'string' ? review.text.trim() : '';
  if (!text || !hasEnoughWords(text) || !selectedStars.has(review.score as StarScore)) return null;
  return {
    id: review.id,
    store: 'googlePlay',
    score: review.score,
    title: review.title || null,
    text,
    createdAt: review.date || null
  };
}

function addReview(
  buckets: ReviewBuckets,
  review: ScrapedReview,
  limitPerStar: number,
  seenIds: Set<string>
): void {
  const bucket = buckets.get(review.score as StarScore);
  const key = `${review.store}:${review.id}`;
  if (!bucket || bucket.length >= limitPerStar || seenIds.has(key)) return;
  seenIds.add(key);
  bucket.push(review);
}

async function fetchAppleReviews(
  appId: number,
  stars: StarScore[],
  limitPerStar: number
): Promise<ReviewBuckets> {
  const buckets = emptyReviewBuckets(stars);
  const selectedStars = new Set(stars);
  const seenIds = new Set<string>();
  const seenPageReviewIds = new Set<string>();

  for (let page = 1; page <= APPLE_MAX_PAGES && !bucketsAreFull(buckets, limitPerStar); page += 1) {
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
      const review = normalizeAppleReview(rawReview, selectedStars);
      if (review) addReview(buckets, review, limitPerStar, seenIds);
    }
    // Reason: keep paging past unselected scores to find recent reviews with requested scores.
    if (newPageReviewCount === 0) break;
  }
  return buckets;
}

async function fetchGoogleReviews(
  appId: string,
  stars: StarScore[],
  limitPerStar: number
): Promise<ReviewBuckets> {
  const results = await Promise.all(stars.map(async (score) => ({
    score,
    reviews: await gplay.reviewsAll({
      appId,
      score,
      sort: gplay.sort.NEWEST,
      country: 'us',
      lang: 'en',
      maxReviews: limitPerStar,
      throttle: 1,
      requestOptions: { timeoutMs: 15_000, retries: 1 }
    })
  })));
  const buckets = emptyReviewBuckets(stars);
  const selectedStars = new Set(stars);
  const seenIds = new Set<string>();
  for (const result of results) {
    for (const rawReview of result.reviews) {
      const review = normalizeGoogleReview(rawReview, selectedStars);
      if (review) addReview(buckets, review, limitPerStar, seenIds);
    }
  }
  return buckets;
}

function combineStoreReviews(
  apple: ReviewBuckets | null,
  google: ReviewBuckets | null,
  stars: StarScore[]
): ScrapedReview[] {
  const seenIds = new Set<string>();
  const combined: ScrapedReview[] = [];

  for (const score of stars) {
    for (const review of [...(apple?.get(score) ?? []), ...(google?.get(score) ?? [])]) {
      const key = `${review.store}:${review.id}`;
      if (seenIds.has(key)) continue;
      seenIds.add(key);
      combined.push(review);
    }
  }
  return combined;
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

async function fetchAppReviews(app: AppInput, stars: StarScore[], limitPerStar: number): Promise<AppReviewResult> {
  const appleId = app.appleAppStoreUrl ? appleIdFromUrl(app.appleAppStoreUrl) : null;
  const googlePlayId = app.googlePlayUrl ? googlePlayIdFromUrl(app.googlePlayUrl) : null;
  const errors: AppReviewResult['errors'] = {};

  const [appleResult, googleResult] = await Promise.all([
    appleId
      ? fetchAppleReviews(appleId, stars, limitPerStar).then((reviews) => ({ reviews })).catch((error: unknown) => {
        console.error(`[reviews API] Apple Store scrape failed for ${app.name}`, error);
        return { error: 'Could not load Apple App Store reviews.' };
      })
      : Promise.resolve(null),
    googlePlayId
      ? fetchGoogleReviews(googlePlayId, stars, limitPerStar).then((reviews) => ({ reviews })).catch((error: unknown) => {
        console.error(`[reviews API] Google Play scrape failed for ${app.name}`, error);
        return { error: 'Could not load Google Play reviews.' };
      })
      : Promise.resolve(null)
  ]);

  if (appleResult && 'error' in appleResult) errors.appleStore = appleResult.error;
  if (googleResult && 'error' in googleResult) errors.googlePlay = googleResult.error;
  const apple = appleResult && 'reviews' in appleResult ? appleResult.reviews : null;
  const google = googleResult && 'reviews' in googleResult ? googleResult.reviews : null;

  return { ...app, reviews: combineStoreReviews(apple, google, stars), errors };
}

export async function POST(request: NextRequest) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }

  if (typeof payload !== 'object' || payload === null) {
    return NextResponse.json({ error: 'Request body must be an object.' }, { status: 400 });
  }
  const body = payload as { apps?: unknown; stars?: unknown };
  const candidates = body.apps;
  if (!Array.isArray(candidates) || candidates.length < 1 || candidates.length > 10) {
    return NextResponse.json({ error: 'apps must contain between 1 and 10 app listings.' }, { status: 400 });
  }

  const stars = body.stars === undefined ? DEFAULT_STARS : body.stars;
  if (!Array.isArray(stars) || stars.length < 1 || stars.length > 5 || !stars.every(isStarScore)) {
    return NextResponse.json({ error: 'stars must contain one or more whole-star scores from 1 to 5.' }, { status: 400 });
  }
  const selectedStars = stars as StarScore[];
  if (new Set(selectedStars).size !== selectedStars.length) {
    return NextResponse.json({ error: 'stars cannot contain duplicates.' }, { status: 400 });
  }
  const reviewLimitPerStarPerStore = Math.floor(MAX_REVIEWS_PER_STORE_PER_APP / selectedStars.length);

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

  const results = await mapWithConcurrency(apps, 3, (app) => fetchAppReviews(app, selectedStars, reviewLimitPerStarPerStore));
  const response = {
    apps: results,
    selectedStars,
    reviewLimitPerStore: MAX_REVIEWS_PER_STORE_PER_APP,
    reviewLimitPerStarPerStore
  };
  console.log('[reviews API]', JSON.stringify(response, null, 2));
  return NextResponse.json(response);
}
