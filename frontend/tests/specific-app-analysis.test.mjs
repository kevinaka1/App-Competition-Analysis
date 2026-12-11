import assert from 'node:assert/strict';
import test from 'node:test';
import { createSelectedAppsCategory } from '../lib/app-category.ts';
import {
  categoryInputValueForSnapshot,
  createAnalysisInput,
  createReviewInputsFromValidatedApps,
  createTemporarySnapshot
} from '../lib/market-page-helpers.ts';

test('does not restore a selected-app snapshot title into the category field', () => {
  assert.equal(categoryInputValueForSnapshot('Apps: ChatGPT'), '');
});

test('restores a category snapshot title into the category field', () => {
  assert.equal(categoryInputValueForSnapshot('Fitness'), 'Fitness');
});

test('converts verified store matches into review API inputs', () => {
  const result = createReviewInputsFromValidatedApps([{
    name: 'Notion',
    appleStore: { name: 'Notion', id: '123', url: 'https://apps.apple.com/app/id123' },
    googlePlay: { name: 'Notion', id: 'com.notion.id', url: 'https://play.google.com/store/apps/details?id=com.notion.id' },
    unavailableStores: []
  }]);

  assert.deepEqual(result, [{
    name: 'Notion',
    appSummary: '',
    appleAppStoreUrl: 'https://apps.apple.com/app/id123',
    googlePlayUrl: 'https://play.google.com/store/apps/details?id=com.notion.id'
  }]);
});

test('creates a bounded title for a long list of selected app names', () => {
  const title = createSelectedAppsCategory(['App '.repeat(30), 'Second app', 'Third app']);

  assert.ok(title.length <= 100);
  assert.match(title, /\+ 2 more$/);
});

test('keeps a readable title for a single selected app', () => {
  assert.equal(createSelectedAppsCategory(['Notion']), 'Apps: Notion');
});

test('keeps selected apps with no store rating when building a snapshot save request', () => {
  const snapshot = createTemporarySnapshot('Apps: Notion', [{
    name: 'Notion',
    appSummary: '',
    appleAppStoreUrl: 'https://apps.apple.com/app/id123',
    googlePlayUrl: null,
    averageUserRating: null,
    reviewCount: null,
    errors: {}
  }], [{ appIndex: 0, clusters: [] }]);

  const input = createAnalysisInput(snapshot);
  assert.equal(input.apps[0].averageUserRating, null);
  assert.equal(input.apps[0].appSummary, '');
});
