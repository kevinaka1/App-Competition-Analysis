import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSimilarAppsPrompt, normalizeAppCategory } from '../lib/app-category.ts';

test('normalizes a category and uses it as the market search input', () => {
  const category = normalizeAppCategory('  Fitness  ');
  assert.equal(category, 'Fitness');

  const prompt = buildSimilarAppsPrompt(category);
  assert.match(prompt.user, /App category:\nFitness/);
  assert.match(prompt.system, /exactly 10/);
  assert.doesNotMatch(prompt.system, /suggest.*app name/i);
});

test('accepts short category names', () => {
  assert.equal(normalizeAppCategory('AI'), 'AI');
});

test('rejects blank categories and values over the 100 character limit', () => {
  assert.equal(normalizeAppCategory('   '), null);
  assert.equal(normalizeAppCategory('x'.repeat(101)), null);
});
