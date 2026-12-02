const mockData = require('../../frontend/mockData/market-fixtures.json');
const { requireUuidByMockId, upsertAndReturnIds } = require('./lib.js');

async function seedAnalyses(supabase, categoryUuidByMockId) {
  const mockAnalyses = mockData.analyses.map(analysis => ({
    mock_id: analysis.mockId,
    mock_category_id: analysis.mockCategoryId,
    similar_app_count: analysis.similarAppCount,
    reviews_scanned_count: analysis.reviewsScannedCount,
    sentiment_group_count: analysis.sentimentGroupCount,
    created_at: analysis.createdAt
  }));
  const analyses = mockAnalyses.map(({ mock_category_id, ...analysis }) => ({
    ...analysis,
    category_id: requireUuidByMockId(categoryUuidByMockId, mock_category_id, 'mock_category_id')
  }));
  return upsertAndReturnIds(supabase, 'analyses', analyses);
}

module.exports = { seedAnalyses };
