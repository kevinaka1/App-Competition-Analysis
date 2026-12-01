export interface MarketUser {
  id: string;
  name: string;
  email: string;
  initials: string;
}

export interface HistoryEntry {
  analysisId: string;
  categoryId: string;
  description: string;
  createdAt: string;
}

export interface ReviewTheme {
  id: string;
  name: string;
  example: string;
  mentions: number;
  reviews?: ClusterReview[];
}

export interface ClusterReview {
  id: string;
  store: 'appleStore' | 'googlePlay';
  score: number;
  title: string | null;
  text: string;
  createdAt: string | null;
}

export interface Competitor {
  id: string;
  name: string;
  appSummary: string;
  url: string | null;
  appleAppStoreUrl?: string | null;
  googlePlayUrl?: string | null;
  rating: number | null;
  similarityPercent: number | null;
  reviewThemes: { combined: ReviewTheme[] };
}

export interface MarketSnapshot {
  category: {
    id: string;
    userId: string;
    description: string;
    createdAt: string;
  };
  analysis: {
    id: string;
    categoryId: string;
    similarAppCount: number;
    reviewsScannedCount: number;
    sentimentGroupCount: number;
    createdAt: string;
  };
  competitors: Competitor[];
  hasUnassignedReviewThemes: boolean;
  summary: {
    similarAppCount: number;
    reviewsScannedCount: number;
    reviewCountLabel: string;
    sentimentGroupCount: number;
  };
  isDemo: boolean;
  isTemporary?: boolean;
}

export interface MarketFixtures {
  users: Array<{ mockId: string; name: string; email: string; initials: string }>;
  categories: Array<{ mockId: string; mockUserId: string; description: string; createdAt: string }>;
  analyses: Array<{ mockId: string; mockCategoryId: string; similarAppCount: number; reviewsScannedCount: number; sentimentGroupCount: number; createdAt: string }>;
  analysisCompetitors: Array<{ mockId: string; mockAnalysisId: string; appName: string; appSummary: string; appUrl: string; rating: number; matchPercent: number }>;
  reviewThemes: Array<{ mockId: string; mockAnalysisId: string; mockAnalysisCompetitorId: string; summary: string; exampleReview: string; mentions: number }>;
}
