import assert from 'node:assert/strict';
import test from 'node:test';
import { marketApi, MarketApiError } from '../lib/market-client.ts';

async function withMockedFetch(mockFetch, run) {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = mockFetch;
  try {
    await run();
  } finally {
    globalThis.fetch = previousFetch;
  }
}

test('sends app names to the validation API and returns matched listings', async () => {
  const expectedApps = [{
    name: 'Notion',
    appleStore: { name: 'Notion', id: '123', url: 'https://apps.apple.com/app/id123' },
    googlePlay: null,
    unavailableStores: []
  }];

  await withMockedFetch(async (url, init) => {
    assert.equal(url, '/api/validate-apps');
    assert.equal(init.method, 'POST');
    assert.deepEqual(JSON.parse(init.body), { apps: ['Notion'] });
    return Response.json({ apps: expectedApps });
  }, async () => {
    assert.deepEqual(await marketApi.validateApps(['Notion']), expectedApps);
  });
});

test('supports the ten-app input limit', async () => {
  const names = Array.from({ length: 10 }, (_, index) => `App ${index + 1}`);

  await withMockedFetch(async (_url, init) => {
    assert.equal(JSON.parse(init.body).apps.length, 10);
    return Response.json({ apps: [] });
  }, async () => {
    assert.deepEqual(await marketApi.validateApps(names), []);
  });
});

test('preserves the API message and status for missing app names', async () => {
  const message = '“Unknown App” doesn\'t exist in the App Store or Google Play Store.';

  await withMockedFetch(async () => Response.json({ error: message }, { status: 422 }), async () => {
    await assert.rejects(marketApi.validateApps(['Unknown App']), (error) => {
      assert.ok(error instanceof MarketApiError);
      assert.equal(error.status, 422);
      assert.equal(error.message, message);
      return true;
    });
  });
});
