import { search as searchGooglePlay } from '@mradex77/google-play-scraper';
import { NextRequest, NextResponse } from 'next/server';
import {
  getAppValidationIssue,
  hasExactAppName,
  validateAppNames,
  type StoreAppListing
} from '@/lib/app-store-validation';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

const MAX_APPS = 10;
const MAX_APP_NAME_LENGTH = 120;
const STORE_REQUEST_TIMEOUT_MS = 12_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

async function searchAppleStore(name: string): Promise<StoreAppListing | null> {
  const url = new URL('https://itunes.apple.com/search');
  url.searchParams.set('term', name);
  url.searchParams.set('entity', 'software');
  url.searchParams.set('country', 'us');

  const response = await fetch(url, {
    cache: 'no-store',
    signal: AbortSignal.timeout(STORE_REQUEST_TIMEOUT_MS)
  });
  if (!response.ok) throw new Error(`Apple Search API returned ${response.status}.`);

  const payload: unknown = await response.json();
  if (!isRecord(payload) || !Array.isArray(payload.results)) {
    throw new Error('Apple Search API returned an invalid response.');
  }

  for (const result of payload.results) {
    if (!isRecord(result) || typeof result.trackName !== 'string' ||
      !hasExactAppName(result.trackName, name) || typeof result.trackId !== 'number' ||
      !Number.isSafeInteger(result.trackId) || result.trackId <= 0) continue;

    const id = String(result.trackId);
    return {
      name: result.trackName,
      id,
      url: `https://apps.apple.com/app/id${id}`
    };
  }
  return null;
}

async function searchGooglePlayStore(name: string): Promise<StoreAppListing | null> {
  const results = await searchGooglePlay({
    term: name,
    num: 50,
    country: 'us',
    lang: 'en',
    throttle: 1,
    requestOptions: { timeoutMs: STORE_REQUEST_TIMEOUT_MS, retries: 1 }
  });

  const exactMatch = results.find((result) =>
    hasExactAppName(result.title, name) &&
    /^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+$/.test(result.appId)
  );
  if (!exactMatch) return null;

  return {
    name: exactMatch.title,
    id: exactMatch.appId,
    url: `https://play.google.com/store/apps/details?id=${encodeURIComponent(exactMatch.appId)}`
  };
}

export async function POST(request: NextRequest) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }

  const candidates = isRecord(payload) ? payload.apps : undefined;
  if (!Array.isArray(candidates) || candidates.length < 1 || candidates.length > MAX_APPS) {
    return NextResponse.json({ error: `apps must contain between 1 and ${MAX_APPS} app names.` }, { status: 400 });
  }

  const appNames: string[] = [];
  for (const [index, candidate] of candidates.entries()) {
    if (typeof candidate !== 'string') {
      return NextResponse.json({ error: `apps[${index}] must be an app name.` }, { status: 400 });
    }
    const name = candidate.trim();
    if (!name || name.length > MAX_APP_NAME_LENGTH) {
      return NextResponse.json({
        error: `apps[${index}] must contain between 1 and ${MAX_APP_NAME_LENGTH} characters.`
      }, { status: 400 });
    }
    appNames.push(name);
  }

  try {
    const apps = await validateAppNames(appNames, {
      appleStore: searchAppleStore,
      googlePlay: searchGooglePlayStore
    });
    const issue = getAppValidationIssue(apps);
    if (issue) {
      return NextResponse.json({ error: issue.message, [issue.kind === 'missing' ? 'invalidApps' : 'unverifiedApps']: issue.appNames }, {
        status: issue.kind === 'missing' ? 422 : 502
      });
    }

    return NextResponse.json({ apps });
  } catch (error) {
    console.error('[validate apps API] Store name verification failed.', error);
    return NextResponse.json({ error: 'App store search is temporarily unavailable. Please try again.' }, { status: 502 });
  }
}
