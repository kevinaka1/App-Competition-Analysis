import type { HistoryEntry, MarketSnapshot, MarketUser } from '@/types/market';
import type { ReviewStarScore } from '@/lib/review-limits';

export type { ReviewStarScore } from '@/lib/review-limits';

export interface SimilarAppResult {
  name: string;
  appSummary: string;
  appleAppStoreUrl: string | null;
  googlePlayUrl: string | null;
}

export interface CategoryAppsResponse {
  apps: SimilarAppResult[];
}

export interface ValidatedStoreListing {
  name: string;
  id: string;
  url: string;
}

export interface ValidatedAppName {
  name: string;
  appleStore: ValidatedStoreListing | null;
  googlePlay: ValidatedStoreListing | null;
  unavailableStores: Array<'appleStore' | 'googlePlay'>;
}

export interface AppMetadataResult extends SimilarAppResult {
  averageUserRating: number | null;
  reviewCount: number | null;
  errors: Partial<Record<'appleStore' | 'googlePlay', string>>;
}

export interface AppReviewsResult extends SimilarAppResult {
  reviews: Array<{ id: string; store: 'appleStore' | 'googlePlay'; score: number; title: string | null; text: string; createdAt: string | null }>;
  errors: Partial<Record<'appleStore' | 'googlePlay', string>>;
}

export interface ReviewCluster {
  clusterId: number;
  summary: string;
  exampleReview: string;
  mentions: number;
  reviews: Array<{ id: string; store: 'appleStore' | 'googlePlay'; score: number; title: string | null; text: string; createdAt: string | null }>;
}

export interface CreateAnalysisInput {
  categoryId?: string;
  appCategory: string;
  apps: AppMetadataResult[];
  reviewThemesByApp: Array<{ appIndex: number; clusters: ReviewCluster[] }>;
}

export class MarketApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'MarketApiError';
    this.status = status;
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { cache: 'no-store', ...init });
  } catch (error) {
    throw new MarketApiError(error instanceof Error ? error.message : 'Network request failed.', 0);
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new MarketApiError(body.error || 'The API request failed.', response.status);
  return body as T;
}

export const marketApi = {
  async getCurrentUser(): Promise<MarketUser | null> {
    return (await request<{ user: MarketUser | null }>('/api/users')).user;
  },
  async listHistory(): Promise<HistoryEntry[]> {
    return (await request<{ history: HistoryEntry[] }>('/api/history')).history;
  },
  async deleteCategory(categoryId: string): Promise<void> {
    await request<{ deleted: boolean; categoryId: string }>('/api/categories', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ categoryId })
    });
  },
  async getSnapshot(analysisId: string): Promise<MarketSnapshot | null> {
    const query = new URLSearchParams({ analysisId });
    return (await request<{ snapshot: MarketSnapshot }>(`/api/snapshot?${query}`)).snapshot;
  },
  async findAppsInCategory(appCategory: string): Promise<CategoryAppsResponse> {
    return request<CategoryAppsResponse>('/api/similar-apps', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appCategory })
    });
  },
  async validateApps(apps: string[]): Promise<ValidatedAppName[]> {
    const result = await request<{ apps: ValidatedAppName[] }>('/api/validate-apps', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apps })
    });
    return result.apps;
  },
  async getAppMetadata(apps: SimilarAppResult[]): Promise<AppMetadataResult[]> {
    const result = await request<{ apps: AppMetadataResult[] }>('/api/app-metadata', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apps })
    });
    return result.apps;
  },
  async getReviews(apps: SimilarAppResult[], stars: ReviewStarScore[] = [1, 2, 3]): Promise<AppReviewsResult[]> {
    const result = await request<{ apps: AppReviewsResult[] }>('/api/reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apps, stars })
    });
    return result.apps;
  },
  async clusterReviews(apps: AppReviewsResult[]): Promise<Array<{ appIndex: number; clusters: ReviewCluster[] }>> {
    const result = await request<{ apps: Array<{ appIndex: number; clusters: ReviewCluster[] }> }>('/api/cluster-reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        apps: apps.map((app, appIndex) => ({
          appIndex,
          reviews: app.reviews
        })),
        clustersPerApp: 12
      })
    });
    return result.apps;
  },
  async createAnalysis(input: CreateAnalysisInput): Promise<{ categoryId: string; analysisId: string }> {
    return request<{ categoryId: string; analysisId: string }>('/api/analyses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input)
    });
  }
};
