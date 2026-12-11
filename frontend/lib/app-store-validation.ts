export type StoreName = 'appleStore' | 'googlePlay';

export type StoreAppListing = {
  name: string;
  id: string;
  url: string;
};

export type ValidatedAppName = {
  name: string;
  appleStore: StoreAppListing | null;
  googlePlay: StoreAppListing | null;
  unavailableStores: StoreName[];
};

export type AppStoreLookups = {
  appleStore: (name: string) => Promise<StoreAppListing | null>;
  googlePlay: (name: string) => Promise<StoreAppListing | null>;
};

export type AppValidationIssue = {
  kind: 'missing' | 'unavailable';
  appNames: string[];
  message: string;
};

const MAX_LOOKUP_CONCURRENCY = 3;

export function hasExactAppName(candidate: string, requested: string): boolean {
  // Reason: store titles may vary in capitalization or repeated whitespace; preserve punctuation and words.
  return normalizeAppName(candidate) === normalizeAppName(requested);
}

function normalizeAppName(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-US');
}

export async function validateAppNames(
  names: string[],
  lookups: AppStoreLookups
): Promise<ValidatedAppName[]> {
  const results = new Array<ValidatedAppName>(names.length);
  let nextIndex = 0;

  async function validateNext(): Promise<void> {
    while (nextIndex < names.length) {
      const index = nextIndex;
      nextIndex += 1;
      const name = names[index];
      const [appleResult, googleResult] = await Promise.allSettled([
        lookups.appleStore(name),
        lookups.googlePlay(name)
      ]);
      const unavailableStores: StoreName[] = [];

      if (appleResult.status === 'rejected') unavailableStores.push('appleStore');
      if (googleResult.status === 'rejected') unavailableStores.push('googlePlay');

      results[index] = {
        name,
        appleStore: appleResult.status === 'fulfilled' ? appleResult.value : null,
        googlePlay: googleResult.status === 'fulfilled' ? googleResult.value : null,
        unavailableStores
      };
    }
  }

  const workerCount = Math.min(MAX_LOOKUP_CONCURRENCY, names.length);
  await Promise.all(Array.from({ length: workerCount }, () => validateNext()));
  return results;
}

export function getAppValidationIssue(apps: ValidatedAppName[]): AppValidationIssue | null {
  const unresolvedApps = apps.filter((app) => !app.appleStore && !app.googlePlay);
  if (unresolvedApps.length === 0) return null;

  const appsWithUnavailableStores = unresolvedApps.filter((app) => app.unavailableStores.length > 0);
  if (appsWithUnavailableStores.length > 0) {
    const name = appsWithUnavailableStores[0].name;
    return {
      kind: 'unavailable',
      appNames: appsWithUnavailableStores.map((app) => app.name),
      message: `Could not verify “${name}” because a store search failed. Please try again.`
    };
  }

  return {
    kind: 'missing',
    appNames: unresolvedApps.map((app) => app.name),
    message: `“${unresolvedApps[0].name}” doesn't exist in the App Store or Google Play Store.`
  };
}
