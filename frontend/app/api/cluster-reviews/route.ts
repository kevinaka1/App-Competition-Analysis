import { NextRequest, NextResponse } from 'next/server';
import { clusterReviews, summarizeReviewClusters, type ClusterReview } from '@/lib/reviews/centroids';
import { MAX_COMBINED_REVIEWS_PER_APP, MAX_REVIEWS_PER_STORE_PER_APP } from '@/lib/review-limits';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

const CLUSTERS_PER_APP = 12;
const MAX_REVIEW_LENGTH = 5_000;

type AppReviewInput = { appIndex: number; reviews: ClusterReview[] };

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

function isReview(value: unknown): value is ClusterReview {
  if (typeof value !== 'object' || value === null) return false;
  const review = value as Record<string, unknown>;
  const score = review.score;
  return typeof review.id === 'string' && review.id.length <= 500 &&
    (review.store === 'appleStore' || review.store === 'googlePlay') &&
    typeof score === 'number' && Number.isInteger(score) && score >= 1 && score <= 5 &&
    (review.title === null || (typeof review.title === 'string' && review.title.length <= MAX_REVIEW_LENGTH)) &&
    typeof review.text === 'string' && review.text.length <= MAX_REVIEW_LENGTH && review.text.trim().split(/\s+/).filter(Boolean).length >= 6 &&
    (review.createdAt === null || (typeof review.createdAt === 'string' && review.createdAt.length <= 100));
}

function reviewsWithinStoreLimits(reviews: ClusterReview[]): boolean {
  const appleReviewCount = reviews.filter((review) => review.store === 'appleStore').length;
  const googlePlayReviewCount = reviews.length - appleReviewCount;
  return appleReviewCount <= MAX_REVIEWS_PER_STORE_PER_APP && googlePlayReviewCount <= MAX_REVIEWS_PER_STORE_PER_APP;
}

export async function POST(request: NextRequest) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }

  if (typeof payload !== 'object' || payload === null || !('apps' in payload)) {
    return NextResponse.json({ error: 'apps must contain each app and its combined reviews.' }, { status: 400 });
  }

  const body = payload as { apps?: unknown; clustersPerApp?: unknown };
  if (!Array.isArray(body.apps) || body.apps.length < 1 || body.apps.length > 10) {
    return NextResponse.json({ error: 'apps must contain between 1 and 10 review sets.' }, { status: 400 });
  }
  if (body.clustersPerApp !== undefined && body.clustersPerApp !== CLUSTERS_PER_APP) {
    return NextResponse.json({ error: `clustersPerApp must be ${CLUSTERS_PER_APP}.` }, { status: 400 });
  }

  const apps: AppReviewInput[] = [];
  for (const [index, item] of body.apps.entries()) {
    if (typeof item !== 'object' || item === null) {
      return NextResponse.json({ error: `apps[${index}] must be an object.` }, { status: 400 });
    }
    const app = item as Record<string, unknown>;
    if (app.appIndex !== index || !Array.isArray(app.reviews)) {
      return NextResponse.json({ error: `apps[${index}] must include appIndex ${index} and its reviews.` }, { status: 400 });
    }
    const reviewsAreValid = app.reviews.every(isReview);
    const reviewsAreWithinStoreLimits = reviewsAreValid && reviewsWithinStoreLimits(app.reviews);
    if (app.reviews.length > MAX_COMBINED_REVIEWS_PER_APP || !reviewsAreWithinStoreLimits) {
      return NextResponse.json({
        error: `apps[${index}].reviews must contain at most ${MAX_REVIEWS_PER_STORE_PER_APP} reviews per store, with whole-star scores from 1 to 5 and at least six words each.`
      }, { status: 400 });
    }
    apps.push({ appIndex: index, reviews: app.reviews as ClusterReview[] });
  }

  try {
    const result = await mapWithConcurrency(apps, 2, async ({ appIndex, reviews }) => {
      const clusters = await clusterReviews(reviews, CLUSTERS_PER_APP, appIndex);
      if (clusters.length > CLUSTERS_PER_APP) {
        throw new Error(`App ${appIndex} returned ${clusters.length} clusters; the maximum is ${CLUSTERS_PER_APP}.`);
      }
      const summaries = await summarizeReviewClusters(clusters);
      return {
        appIndex,
        clusters: clusters.map((cluster) => summaries[`${appIndex}:${cluster.clusterId}`])
      };
    });

    return NextResponse.json({ apps: result, clustersPerApp: CLUSTERS_PER_APP });
  } catch (error) {
    console.error('Could not embed, cluster, and summarize reviews by app.', error);
    return NextResponse.json({ error: 'Could not cluster and summarize reviews. Check the OpenAI API key and try again.' }, { status: 502 });
  }
}
