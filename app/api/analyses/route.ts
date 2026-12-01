import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { getSupabase } from '@/lib/supabase';
import { getAuthenticatedProfile } from '@/lib/auth';
import type { ClusterReview } from '@/lib/reviews/centroids';

export const dynamic = 'force-dynamic';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type CompetitorInput = {
  name: string;
  appSummary: string;
  appleAppStoreUrl: string | null;
  googlePlayUrl: string | null;
  averageUserRating: number | null;
  reviewCount: number | null;
};

type ReviewThemeInput = { clusterId: number; summary: string; exampleReview: string; mentions: number; reviews: ClusterReview[] };
type AppReviewThemesInput = { appIndex: number; clusters: ReviewThemeInput[] };
const CLUSTERS_PER_APP = 12;

function isAppleListing(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'apps.apple.com' && /\/id\d+/.test(url.pathname);
  } catch {
    return false;
  }
}

function isGooglePlayListing(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'play.google.com' && url.pathname === '/store/apps/details' && Boolean(url.searchParams.get('id'));
  } catch {
    return false;
  }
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

  const body = payload as Record<string, unknown>;
  const auth = await getAuthenticatedProfile().catch((error) => {
    console.error('Could not resolve the signed-in user.', error);
    return null;
  });
  if (!auth) return NextResponse.json({ error: 'You must sign in to continue.' }, { status: 401 });
  const userId = auth.profile.id;
  const existingCategoryId = typeof body.categoryId === 'string' ? body.categoryId.trim() : '';
  const appCategory = typeof body.appCategory === 'string' ? body.appCategory.trim() : '';
  if (existingCategoryId && !uuidPattern.test(existingCategoryId)) return NextResponse.json({ error: 'categoryId must be a valid UUID.' }, { status: 400 });
  if (!appCategory || appCategory.length > 100) {
    return NextResponse.json({ error: 'appCategory must contain between 1 and 100 characters.' }, { status: 400 });
  }
  if (!Array.isArray(body.apps) || body.apps.length < 1 || body.apps.length > 10) {
    return NextResponse.json({ error: 'apps must contain between 1 and 10 competitors.' }, { status: 400 });
  }

  if (!Array.isArray(body.reviewThemesByApp) || body.reviewThemesByApp.length !== body.apps.length) {
    return NextResponse.json({ error: 'reviewThemesByApp must provide one set of combined review themes for each app.' }, { status: 400 });
  }
  const normalizedReviewThemesByApp: AppReviewThemesInput[] = [];
  for (const [appIndex, item] of body.reviewThemesByApp.entries()) {
    if (typeof item !== 'object' || item === null) {
      return NextResponse.json({ error: `reviewThemesByApp[${appIndex}] must be an object.` }, { status: 400 });
    }
    const appThemes = item as Record<string, unknown>;
    if (appThemes.appIndex !== appIndex || !Array.isArray(appThemes.clusters) || appThemes.clusters.length < 1 || appThemes.clusters.length > CLUSTERS_PER_APP) {
      return NextResponse.json({ error: `reviewThemesByApp[${appIndex}] must include appIndex ${appIndex} and between 1 and ${CLUSTERS_PER_APP} combined clusters.` }, { status: 400 });
    }
    const normalized: ReviewThemeInput[] = [];
    for (const [themeIndex, themeValue] of appThemes.clusters.entries()) {
      if (typeof themeValue !== 'object' || themeValue === null) {
        return NextResponse.json({ error: `reviewThemesByApp[${appIndex}].clusters[${themeIndex}] must be an object.` }, { status: 400 });
      }
      const theme = themeValue as Record<string, unknown>;
      const summary = typeof theme.summary === 'string' ? theme.summary.trim() : '';
      const exampleReview = typeof theme.exampleReview === 'string' ? theme.exampleReview.trim() : '';
      const mentions = theme.mentions;
      const reviews = theme.reviews;
      if (theme.clusterId !== themeIndex || !summary || summary.split(/\s+/).length > 5 || !exampleReview || exampleReview.length > 5_000) {
        return NextResponse.json({ error: `reviewThemesByApp[${appIndex}].clusters[${themeIndex}] requires its ordered clusterId, a theme phrase of at most 5 words, and an example review.` }, { status: 400 });
      }
      if (!Number.isSafeInteger(mentions) || (mentions as number) < 1) {
        return NextResponse.json({ error: `reviewThemesByApp[${appIndex}].clusters[${themeIndex}].mentions must be a positive integer.` }, { status: 400 });
      }
      if (!Array.isArray(reviews) || reviews.length > 200 || reviews.some((review) =>
        typeof review !== 'object' || review === null ||
        typeof review.id !== 'string' || review.id.length > 500 ||
        (review.store !== 'appleStore' && review.store !== 'googlePlay') ||
        typeof review.score !== 'number' || !Number.isFinite(review.score) || review.score < 0.5 || review.score > 5 ||
        (review.title !== null && (typeof review.title !== 'string' || review.title.length > 5_000)) ||
        typeof review.text !== 'string' || !review.text.trim() || review.text.length > 5_000 ||
        (review.createdAt !== null && (typeof review.createdAt !== 'string' || !Number.isFinite(Date.parse(review.createdAt))))
      )) {
        return NextResponse.json({ error: `reviewThemesByApp[${appIndex}].clusters[${themeIndex}].reviews must contain at most 200 valid reviews.` }, { status: 400 });
      }
      normalized.push({ clusterId: themeIndex, summary, exampleReview, mentions: mentions as number, reviews: reviews as ClusterReview[] });
    }
    normalizedReviewThemesByApp.push({ appIndex, clusters: normalized });
  }

  const apps: CompetitorInput[] = [];
  for (const [index, item] of body.apps.entries()) {
    if (typeof item !== 'object' || item === null) {
      return NextResponse.json({ error: `apps[${index}] must be an object.` }, { status: 400 });
    }
    const app = item as Record<string, unknown>;
    const name = typeof app.name === 'string' ? app.name.trim() : '';
    const appSummary = typeof app.appSummary === 'string' ? app.appSummary.trim() : '';
    const appleAppStoreUrl = app.appleAppStoreUrl;
    const googlePlayUrl = app.googlePlayUrl;
    const rating = app.averageUserRating;
    const reviewCount = app.reviewCount;
    if (!name || !appSummary) return NextResponse.json({ error: `apps[${index}] requires a name and appSummary.` }, { status: 400 });
    if (appleAppStoreUrl !== null && !isAppleListing(appleAppStoreUrl)) {
      return NextResponse.json({ error: `apps[${index}].appleAppStoreUrl must be an Apple App Store URL or null.` }, { status: 400 });
    }
    if (googlePlayUrl !== null && !isGooglePlayListing(googlePlayUrl)) {
      return NextResponse.json({ error: `apps[${index}].googlePlayUrl must be a Google Play URL or null.` }, { status: 400 });
    }
    if (!appleAppStoreUrl && !googlePlayUrl) {
      return NextResponse.json({ error: `apps[${index}] must have at least one store URL.` }, { status: 400 });
    }
    if (typeof rating !== 'number' || !Number.isFinite(rating) || rating <= 0 || rating > 5) {
      return NextResponse.json({ error: `apps[${index}].averageUserRating must be greater than 0 and at most 5.` }, { status: 400 });
    }
    if (reviewCount !== null && (!Number.isSafeInteger(reviewCount) || (reviewCount as number) < 0)) {
      return NextResponse.json({ error: `apps[${index}].reviewCount must be a non-negative integer or null.` }, { status: 400 });
    }
    apps.push({
      name,
      appSummary,
      appleAppStoreUrl: appleAppStoreUrl as string | null,
      googlePlayUrl: googlePlayUrl as string | null,
      averageUserRating: rating as number | null,
      reviewCount: reviewCount as number | null
    });
  }

  const supabase = getSupabase();
  const { data: user, error: userError } = await supabase.from('users').select('id').eq('id', userId).maybeSingle();
  if (userError) {
    console.error('Could not verify the selected user for a new analysis.', userError);
    return NextResponse.json({ error: 'Could not verify the selected user.' }, { status: 500 });
  }
  if (!user) return NextResponse.json({ error: 'The selected user was not found.' }, { status: 404 });

  let categoryId: string | null = existingCategoryId || null;
  let createdNewCategory = false;
  if (categoryId) {
    const { data: existingCategory, error: existingCategoryError } = await supabase.from('categories')
      .select('id').eq('id', categoryId).eq('user_id', userId).maybeSingle();
    if (existingCategoryError) {
      console.error('Could not verify the selected category for re-analysis.', existingCategoryError);
      return NextResponse.json({ error: 'Could not verify the selected category.' }, { status: 500 });
    }
    if (!existingCategory) return NextResponse.json({ error: 'The selected category was not found for this user.' }, { status: 404 });
  }

  let analysisId: string | null = null;
  try {
    if (!categoryId) {
      const { data: category, error: categoryError } = await supabase.from('categories').insert({
        user_id: userId,
        description: appCategory
      }).select('id').single();
      if (categoryError) throw categoryError;
      categoryId = category.id;
      createdNewCategory = true;
    }

    const reviewCountTotal = normalizedReviewThemesByApp.flatMap(({ clusters }) => clusters)
      .reduce((total, theme) => total + theme.mentions, 0);
    const { data: analysis, error: analysisError } = await supabase.from('analyses').insert({
      category_id: categoryId,
      similar_app_count: apps.length,
      reviews_scanned_count: Math.min(reviewCountTotal, 2_147_483_647),
      sentiment_group_count: 1
    }).select('id').single();
    if (analysisError) throw analysisError;
    analysisId = analysis.id;

    const competitorResults = await Promise.all(apps.map((app) => supabase.from('analysis_competitors').insert({
      analysis_id: analysis.id,
      app_name: app.name,
      app_summary: app.appSummary,
      app_url: app.appleAppStoreUrl ?? app.googlePlayUrl,
      rating: app.averageUserRating
    }).select('id').single()));
    const competitorIds = competitorResults.map(({ data, error }) => {
      if (error) throw error;
      if (!data) throw new Error('A competitor row was inserted without returning its ID.');
      return data.id as string;
    });

    const reviewRows: Array<Record<string, unknown>> = [];
    const themeRows = normalizedReviewThemesByApp.flatMap(({ appIndex, clusters }) => clusters.map((theme) => {
      const themeId = randomUUID();
      theme.reviews.slice(0, 200).forEach((review, index) => reviewRows.push({
        review_theme_id: themeId,
        source_review_id: review.id,
        store: review.store,
        score: review.score,
        title: review.title,
        body: review.text,
        reviewed_at: review.createdAt,
        position: index + 1
      }));
      return {
        id: themeId,
        analysis_id: analysis.id,
        analysis_competitor_id: competitorIds[appIndex],
        summary: theme.summary,
        example_review: theme.exampleReview,
        mentions: theme.mentions
      };
    }));
    if (themeRows.length) {
      const { error: themesError } = await supabase.from('review_themes').insert(themeRows);
      if (themesError) throw themesError;
    }
    if (reviewRows.length) {
      const { error: reviewsError } = await supabase.from('review_cluster_reviews').insert(reviewRows);
      if (reviewsError) throw reviewsError;
    }

    if (!createdNewCategory) {
      const { error: oldAnalysesError } = await supabase.from('analyses')
        .delete().eq('category_id', categoryId).neq('id', analysis.id);
      if (oldAnalysesError) throw oldAnalysesError;
    }

    return NextResponse.json({ categoryId, analysisId }, { status: 201 });
  } catch (error) {
    if (createdNewCategory && categoryId) {
      const { error: cleanupError } = await supabase.from('categories').delete().eq('id', categoryId);
      if (cleanupError) console.error('Could not remove the partial category after analysis creation failed.', cleanupError);
    } else if (analysisId) {
      const { error: cleanupError } = await supabase.from('analyses').delete().eq('id', analysisId);
      if (cleanupError) console.error('Could not remove the partial re-analysis after competitor creation failed.', cleanupError);
    }
    console.error('Could not save the new market analysis to Supabase.', error);
    return NextResponse.json({ error: 'Could not save this analysis. Please try again.' }, { status: 500 });
  }
}
