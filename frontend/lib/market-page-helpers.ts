import type { AppMetadataResult, CreateAnalysisInput, ReviewCluster, SimilarAppResult, ValidatedAppName } from '@/lib/market-client';
import type { MarketSnapshot } from '@/types/market';

export type AnalysisProgress = 'findingApps' | 'loadingMetadata' | 'fetchingReviews' | 'generatingThemes' | 'saving';

export const analysisProgressLabels: Record<AnalysisProgress, string> = {
  findingApps: 'Finding apps in this category…',
  loadingMetadata: 'Loading app details…',
  fetchingReviews: 'Collecting recent reviews…',
  generatingThemes: 'Generating review themes…',
  saving: 'Saving your snapshot…'
};

export const guestSnapshotTransferKey = 'app-competition-analysis:guest-snapshot-transfer';

export type GuestSnapshotTransfer = {
  snapshots: MarketSnapshot[];
  completedAnalysisIds: string[];
};

export function formatMentions(count: number): string {
  const value = count >= 1000 ? `${(count / 1000).toFixed(count % 1000 === 0 ? 0 : 1)}k` : count.toLocaleString();
  return `${value} mentions`;
}

export function displayReviewText(example: string): string {
  const lines = example.split(/\r?\n/);
  if (lines.length > 2 && lines[0].trim().toLocaleLowerCase() === lines[1].trim().toLocaleLowerCase()) {
    return lines.slice(2).join('\n').trim();
  }
  return example.trim();
}

export function createReviewInputsFromValidatedApps(apps: ValidatedAppName[]): SimilarAppResult[] {
  return apps.map((app) => ({
    name: app.name,
    appSummary: '',
    appleAppStoreUrl: app.appleStore?.url ?? null,
    googlePlayUrl: app.googlePlay?.url ?? null
  }));
}

export function categoryInputValueForSnapshot(description: string): string {
  if (description.startsWith('Apps: ') || description.length > 100) return '';
  return description;
}

export function createTemporarySnapshot(
  appCategory: string,
  apps: AppMetadataResult[],
  themesByApp: Array<{ appIndex: number; clusters: ReviewCluster[] }>
): MarketSnapshot {
  const createdAt = new Date().toISOString();
  const categoryId = `temporary-${crypto.randomUUID()}`;
  const reviewCount = themesByApp.reduce((total, { clusters }) =>
    total + clusters.reduce((appTotal, theme) => appTotal + theme.mentions, 0), 0);
  const sentimentGroupCount = themesByApp.some(({ clusters }) => clusters.length > 0) ? 1 : 0;
  const reviewCountLabel = reviewCount >= 1000
    ? `${(reviewCount / 1000).toFixed(1).replace(/\.0$/, '')}k`
    : String(reviewCount);

  return {
    category: { id: categoryId, userId: '', description: appCategory, createdAt },
    analysis: {
      id: `temporary-${crypto.randomUUID()}`,
      categoryId,
      similarAppCount: apps.length,
      reviewsScannedCount: reviewCount,
      sentimentGroupCount,
      createdAt
    },
    competitors: apps.map((app, appIndex) => {
      const appThemes = themesByApp.find((entry) => entry.appIndex === appIndex)?.clusters ?? [];
      const reviewThemes: MarketSnapshot['competitors'][number]['reviewThemes'] = {
        combined: appThemes.map((theme) => ({
          id: `temporary-${appIndex}-combined-${theme.clusterId}`,
          name: theme.summary,
          example: theme.exampleReview,
          mentions: theme.mentions,
          reviews: theme.reviews ?? []
        }))
      };
      return {
        id: `temporary-${appIndex}-${crypto.randomUUID()}`,
        name: app.name,
        appSummary: app.appSummary,
        url: app.appleAppStoreUrl ?? app.googlePlayUrl,
        appleAppStoreUrl: app.appleAppStoreUrl,
        googlePlayUrl: app.googlePlayUrl,
        rating: app.averageUserRating,
        similarityPercent: null,
        reviewThemes
      };
    }),
    hasUnassignedReviewThemes: false,
    summary: {
      similarAppCount: apps.length,
      reviewsScannedCount: reviewCount,
      reviewCountLabel,
      sentimentGroupCount
    },
    isDemo: false,
    isTemporary: true
  };
}

export function createAnalysisInput(snapshot: MarketSnapshot): CreateAnalysisInput {
  const apps = snapshot.competitors.map((competitor) => {
    let appleAppStoreUrl = competitor.appleAppStoreUrl ?? null;
    let googlePlayUrl = competitor.googlePlayUrl ?? null;
    if (!appleAppStoreUrl && !googlePlayUrl && competitor.url) {
      try {
        const url = new URL(competitor.url);
        if (url.hostname === 'apps.apple.com') appleAppStoreUrl = competitor.url;
        if (url.hostname === 'play.google.com') googlePlayUrl = competitor.url;
      } catch {
        // The write API rejects malformed or unsupported store URLs.
      }
    }
    if (competitor.rating !== null && (!Number.isFinite(competitor.rating) || competitor.rating <= 0)) {
      throw new Error(`Cannot save ${competitor.name}: its store rating is missing.`);
    }
    return {
      name: competitor.name,
      appSummary: competitor.appSummary,
      appleAppStoreUrl,
      googlePlayUrl,
      averageUserRating: competitor.rating,
      reviewCount: null,
      errors: {}
    };
  });

  return {
    appCategory: snapshot.category.description,
    apps,
    reviewThemesByApp: snapshot.competitors.map((competitor, appIndex) => ({
      appIndex,
      clusters: competitor.reviewThemes.combined.map((theme, clusterId) => ({
        clusterId,
        summary: theme.name,
        exampleReview: theme.example,
        mentions: theme.mentions,
        reviews: theme.reviews ?? []
      }))
    }))
  };
}

export function readGuestSnapshotTransfer(): GuestSnapshotTransfer | null {
  try {
    const stored = window.sessionStorage.getItem(guestSnapshotTransferKey);
    if (!stored) return null;
    const parsed: unknown = JSON.parse(stored);
    if (typeof parsed !== 'object' || parsed === null ||
        !Array.isArray((parsed as GuestSnapshotTransfer).snapshots) ||
        !Array.isArray((parsed as GuestSnapshotTransfer).completedAnalysisIds)) return null;
    return parsed as GuestSnapshotTransfer;
  } catch {
    return null;
  }
}
