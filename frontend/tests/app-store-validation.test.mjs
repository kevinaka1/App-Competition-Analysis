import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getAppValidationIssue,
  hasExactAppName,
  validateAppNames
} from '../lib/app-store-validation.ts';

test('accepts an exact app listing found in either store', async () => {
  const apps = await validateAppNames(['Notion'], {
    appleStore: async () => ({ name: 'Notion', id: '123', url: 'https://apps.apple.com/app/id123' }),
    googlePlay: async () => null
  });

  assert.equal(getAppValidationIssue(apps), null);
  assert.equal(apps[0].appleStore?.id, '123');
  assert.equal(apps[0].googlePlay, null);
});

test('matches case and spacing variants but rejects partial names', () => {
  assert.equal(hasExactAppName('  Notion  Calendar ', 'notion calendar'), true);
  assert.equal(hasExactAppName('Notion Calendar Plus', 'Notion Calendar'), false);
});

test('returns the requested missing-app message when neither store has an exact match', async () => {
  const apps = await validateAppNames(['Unknown App'], {
    appleStore: async () => null,
    googlePlay: async () => null
  });

  assert.deepEqual(getAppValidationIssue(apps), {
    kind: 'missing',
    appNames: ['Unknown App'],
    message: '“Unknown App” doesn\'t exist in the App Store or Google Play Store.'
  });
});

test('reports an unavailable lookup instead of claiming an app is missing', async () => {
  const apps = await validateAppNames(['Unknown App'], {
    appleStore: async () => { throw new Error('Apple unavailable'); },
    googlePlay: async () => null
  });

  const issue = getAppValidationIssue(apps);
  assert.equal(issue?.kind, 'unavailable');
  assert.deepEqual(apps[0].unavailableStores, ['appleStore']);
});
