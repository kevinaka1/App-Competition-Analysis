# App Competition Analysis

App Competition Analysis helps founders explore an app category, its leading apps, and their review themes. It is built with Next.js App Router, React, TypeScript, and npm. Supabase Auth supports Google OAuth sign-in. Each signed-in account gets a profile row linked to its private research history.

## Run locally

```sh
npm install
npm run dev
```

Run the category-discovery unit tests with `npm test` and create a production build with `npm run build`.

Copy `.env.example` to `.env.local`, then set the Supabase project URL and **publishable** key in the `NEXT_PUBLIC_` variables. The server also reads `SUPABASE_URL` and `SUPABASE_SECRET_KEY` (or `SUPABASE_SERVICE_ROLE_KEY`) for trusted database operations. Never put the secret key in a `NEXT_PUBLIC_` variable or commit either environment file. Open http://localhost:3000; signed-out visitors can use Home and Explore Market without logging in.

## Authentication setup

- In Supabase **Authentication → URL Configuration**, set the local Site URL to `http://localhost:3000` and add `http://localhost:3000/auth/callback` to the allowed redirect URLs. Add your deployed site and its `/auth/callback` URL there too.
- In Supabase **Authentication → Sign In / Providers → Google**, enable Google and enter the OAuth client ID and secret from Google Cloud. Google Cloud's authorized redirect URI is the Supabase callback URL shown on that provider settings page (`https://<project-ref>.supabase.co/auth/v1/callback`).
- The website currently offers Google sign-in only; it does not expose email/password sign-up.
- Visitors can use Home and Explore Market without signing in. Guest analyses stay in page memory and are not written to Supabase; they disappear on reload or when the visitor leaves the page. If a guest signs up or logs in from the app, their current temporary analyses are staged in session storage during the OAuth round trip, then saved to that account after authentication and shown in Your Work.
- Add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` to local `.env.local` and the Vercel project. A legacy Supabase anon key can be used as the publishable key value. Keep `SUPABASE_SECRET_KEY` server-only.

## API routes

- `GET /api/users` returns the signed-in user's profile, creating it the first time if needed, or `{ "user": null }` for a guest.
- `GET /api/history` returns only the signed-in user's saved categories and analyses, or an empty list for a guest.
- `DELETE /api/categories` accepts `{ "categoryId": "..." }` and deletes only the signed-in user's category; related records are removed by database cascades.
- `GET /api/snapshot?analysisId=...` returns a snapshot only when it belongs to the signed-in user.
- `POST /api/analyses` accepts an `appCategory` and saves a category row, with its analysis counts and competitor records under the signed-in user. Re-analyzing an existing category replaces its prior analysis snapshot. It uses the server-side Supabase secret and removes partial writes if a later insert fails.
- `POST /api/similar-apps` accepts `{ "appCategory": "..." }` and returns `{ "apps": [...] }`. OpenAI searches for ten prominent, relevant apps in the category; each result contains `{ name, appSummary, appleAppStoreUrl, googlePlayUrl }`. `appSummary` is a short phrase of at most five words. Store URLs are `null` when a listing cannot be verified. The category typed by the user is used as the analysis title; OpenAI does not generate an app name.
- `POST /api/validate-apps` accepts `{ "apps": ["App Name"] }` with 1–10 names and returns exact Apple App Store and Google Play matches with their listing IDs and URLs. Matching ignores capitalization and repeated whitespace but does not accept partial names. A `422` response identifies names with no exact match in either store; a `502` response indicates a store lookup failed, so existence could not be confirmed.
- `POST /api/app-metadata` accepts `{ "apps": [{ "name": "...", "appSummary": "...", "appleAppStoreUrl": "...", "googlePlayUrl": "..." }] }` and returns a combined rating (the higher store rating) and review count for each app. `appSummary` may be an empty string for user-selected apps. The review count averages Apple user ratings and Google Play ratings when both are available; otherwise it uses the available store count.
- `POST /api/reviews` accepts `{ "apps": [...], "stars": [1, 2, 3] }` and collects recent English reviews for each selected whole-star score. It caps each app at 1,000 Apple reviews and 1,000 Google Play reviews, dividing each store's limit evenly across selected scores. Reviews with fewer than six words are excluded. Apple's public review feed is paginated and filtered in the route because it does not support score filters; Google Play is queried separately for each selected score. If `stars` is omitted, it defaults to `[1, 2, 3]`.
- `POST /api/cluster-reviews` accepts up to 2,000 reviews per app with whole-star scores from 1 to 5, embeds that combined review list, and creates up to 12 themes per app before summarizing each theme with OpenAI. Each input review must contain at least six words.

Home, Explore Market, app-name validation, and live competitor/review research APIs are available to guests. The specific-app form validates names against both stores, then sends the verified listings through metadata lookup, review collection, and review clustering. Database-backed history, snapshot, delete, and save operations require a Supabase Auth session; research APIs derive ownership from that session rather than trusting a user ID supplied by the browser. Anonymous analyses live in React state until sign-in; when a guest chooses to authenticate, the app temporarily stages the snapshots in session storage so they survive the OAuth redirect, then imports them into the authenticated user's account. `mockApis/market-data.ts` still reads `mockData/market-fixtures.json` for its fixture-backed sample preview.

API failures are logged in the browser console while the UI shows “There was an internal error. Please try again.” Partial store failures do not show an error when the analysis can continue with reviews from another store. Categories with no eligible reviews keep their category-specific message.

The similar-app route uses the OpenAI Responses API with web search and structured output. Configure `OPENAI_API_KEY` on the server; `OPENAI_MODEL` is optional and defaults to `gpt-5.5`. This endpoint returns app listings for a category; it does not persist analyses or collect reviews.

`/api/app-metadata` is a Next.js TypeScript route. It uses Apple's iTunes lookup endpoint and the `@mradex77/google-play-scraper` npm package. It intentionally omits long store descriptions; the short `appSummary` comes from the similar-app discovery request. Run `npm run dev` locally to exercise it with the rest of the Next.js app. The scraper requires Node.js 22.12 or newer.

## Supabase seed data

`mockData/market-fixtures.json` contains illustrative fixtures, including app-specific themes for every mock competitor. The JavaScript seed scripts under `../supabase/seed/` use this same JSON file to seed users, categories, analyses, competitors, and review themes in parent-first order. Keep the seed `.env` private.

The migrations under `../supabase/migrations/` rename the old ideas table and foreign key, keep only `categories.description`, retain fixture user references in `categories.mock_user_id` alongside the real UUID `user_id` foreign key, use short category labels for mock categories, and remove the sentiment column from review themes.

Schema migrations live at `../supabase/migrations/`. For a hosted Supabase project, apply migrations with the Supabase CLI and run the seed script from `../supabase/seed/` as described there. Configure the public Supabase URL/publishable key and server-only `SUPABASE_URL`/`SUPABASE_SECRET_KEY` in Vercel project environment variables.
