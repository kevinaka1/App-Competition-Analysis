const mockData = require('../../frontend/mockData/market-fixtures.json');
const { requireUuidByMockId, upsertAndReturnIds } = require('./lib.js');

async function seedCategories(supabase, userUuidByMockId) {
  const mockCategories = mockData.categories.map(category => ({
    mock_id: category.mockId,
    mock_user_id: category.mockUserId,
    description: category.description,
    created_at: category.createdAt
  }));
  const categories = mockCategories.map(({ mock_user_id, ...category }) => ({
    ...category,
    mock_user_id,
    user_id: requireUuidByMockId(userUuidByMockId, mock_user_id, 'mock_user_id')
  }));
  return upsertAndReturnIds(supabase, 'categories', categories);
}

module.exports = { seedCategories };
