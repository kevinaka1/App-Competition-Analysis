import marketFixtures from '@/mockData/market-fixtures.json';
import type { HistoryEntry, MarketFixtures, MarketSnapshot, MarketUser } from '@/types/market';

const mockDatabase = marketFixtures as MarketFixtures;

function inferCategory(description: string): string {
  if (/meal|food|recipe|cook|fridge|grocery|diet|nutrition/i.test(description)) return 'meal';
  if (/budget|money|finance|spend|bank|saving/i.test(description)) return 'budget';
  if (/fitness|workout|run|exercise|gym|training/i.test(description)) return 'fitness';
  return 'general';
}

function reviewCountLabel(count: number): string {
  return count >= 1000 ? `${(count / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(count);
}

function findCategory(id: string) {
  return mockDatabase.categories.find((category) => category.mockId === id);
}

function toSnapshot(analysis: MarketFixtures['analyses'][number], override?: { userId: string; description: string }): MarketSnapshot | null {
  const storedCategory = findCategory(analysis.mockCategoryId);
  if (!storedCategory) return null;

  const themeRows = mockDatabase.reviewThemes
    .filter((row) => row.mockAnalysisId === analysis.mockId && row.mockAnalysisCompetitorId)
    .sort((a, b) => b.mentions - a.mentions);
  const hasUnassignedReviewThemes = mockDatabase.reviewThemes.some((row) => row.mockAnalysisId === analysis.mockId && !row.mockAnalysisCompetitorId);
  const competitors = mockDatabase.analysisCompetitors
    .filter((row) => row.mockAnalysisId === analysis.mockId)
    .map((row) => {
      const reviewThemes: MarketSnapshot['competitors'][number]['reviewThemes'] = { combined: [] };
      themeRows.filter((theme) => theme.mockAnalysisCompetitorId === row.mockId)
        .forEach((theme) => reviewThemes.combined.push({ id: theme.mockId, name: theme.summary, example: theme.exampleReview, mentions: theme.mentions }));
      return { id: row.mockId, name: row.appName, appSummary: row.appSummary, url: row.appUrl, rating: row.rating, similarityPercent: row.matchPercent, reviewThemes };
    });

  return {
    category: {
      id: storedCategory.mockId,
      userId: override?.userId ?? storedCategory.mockUserId,
      description: override?.description ?? storedCategory.description,
      createdAt: storedCategory.createdAt
    },
    analysis: {
      id: analysis.mockId,
      categoryId: analysis.mockCategoryId,
      similarAppCount: analysis.similarAppCount,
      reviewsScannedCount: analysis.reviewsScannedCount,
      sentimentGroupCount: analysis.sentimentGroupCount,
      createdAt: analysis.createdAt
    },
    competitors,
    hasUnassignedReviewThemes,
    summary: {
      similarAppCount: analysis.similarAppCount,
      reviewsScannedCount: analysis.reviewsScannedCount,
      reviewCountLabel: reviewCountLabel(analysis.reviewsScannedCount),
      sentimentGroupCount: analysis.sentimentGroupCount
    },
    isDemo: true
  };
}

export const marketData = {
  async listUsers(): Promise<MarketUser[]> {
    return mockDatabase.users.map((user) => ({ id: user.mockId, name: user.name, email: user.email, initials: user.initials }));
  },

  async listHistory(userId: string): Promise<HistoryEntry[]> {
    const categoryIds = new Set(mockDatabase.categories.filter((category) => category.mockUserId === userId).map((category) => category.mockId));
    return mockDatabase.analyses
      .filter((analysis) => categoryIds.has(analysis.mockCategoryId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .flatMap((analysis) => {
        const category = findCategory(analysis.mockCategoryId);
        return category ? [{ analysisId: analysis.mockId, categoryId: category.mockId, description: category.description, createdAt: analysis.createdAt }] : [];
      });
  },

  async getSnapshot(analysisId: string): Promise<MarketSnapshot | null> {
    const analysis = mockDatabase.analyses.find((row) => row.mockId === analysisId);
    return analysis ? toSnapshot(analysis) : null;
  },

  async getSampleAnalysis(userId: string, description: string): Promise<MarketSnapshot> {
    const category = inferCategory(description);
    const analysis = mockDatabase.analyses.find((row) => {
      const storedCategory = findCategory(row.mockCategoryId);
      return storedCategory && inferCategory(storedCategory.description) === category;
    }) ?? mockDatabase.analyses[0];
    if (!analysis) throw new Error('No sample analysis is available for the demo.');
    const snapshot = toSnapshot(analysis, { userId, description });
    if (!snapshot) throw new Error('The sample analysis has no linked category.');
    return snapshot;
  }
};
