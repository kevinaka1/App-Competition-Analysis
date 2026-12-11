# Tasks

- [x] 2026-11-30 — Upgrade Next.js from 16.4.2 to 16.4.6 for the security advisory.
- [x] 2026-11-30 — Rename the saved market input schema from ideas to categories and update API and seed code.
- [x] 2026-11-30 — Keep only categories.description for category text and populate category fixture user IDs in Supabase and seed code.
- [x] 2026-11-30 — Replace mock category descriptions with short app category labels in fixtures and Supabase.
- [x] 2026-11-30 — Collect 100 average and 100 negative reviews per app, combine them into up to 12 themes, and remove positive themes.
- [x] 2026-11-30 — Store review themes under one `combined` group while retaining average and negative review-fetch pools.
- [x] 2026-11-30 — Rebuild the review pipeline, saved analysis API, mock fixtures, and UI around up to 12 combined clusters per app.
- [x] 2026-11-30 — Remove the review theme sentiment field from the app schema, fixtures, seed, API, and Supabase table.
- [x] 2026-11-30 — Allow each app to produce 1–12 combined review clusters.
- [x] 2026-12-01 — Exclude reviews with fewer than six words before clustering.
- [x] 2026-12-01 — Collect a combined pool of up to 150 reviews rated 2–3 stars and 50 reviews rated 1–below 2 stars per app, and cluster it into up to 12 themes.
- [x] 2026-12-01 — Show one generic retry message when server failures prevent a usable result; suppress partial-store errors when reviews can still be displayed.
- [x] 2026-12-01 — Split the app into `frontend/` and `backend/`, scaffold FastAPI, and configure Vercel Root Directory to `frontend/`.
- [x] 2026-12-01 — Rewrite the repository README as a web-app introduction with the hosted app link; remove end-user local setup steps.
- [x] 2026-12-03 — Update the Next.js review-fetch API to accept selected whole-star scores and cap collection at 1,000 reviews per store, per app.
- [x] 2026-12-03 — Add Explore Market checkboxes for whole-star reviews and pass selected scores to review collection.
- [x] 2026-12-04 — Align review clustering validation with selected whole-star scores and the 2,000-review combined limit.
- [x] 2026-12-04 — Show generic UI copy for API failures while logging full errors to the console.
- [x] 2026-12-09 — Add an Explore Market app list capped at 10 entries and disable the market description at the limit.
- [x] 2026-12-09 — Make specific-app entry and category description mutually exclusive in the Explore Market frontend.
- [x] 2026-12-09 — Add an API that verifies app names against exact Apple App Store and Google Play search matches.
- [x] 2026-12-09 — Connect the specific-app form to the validation API and display store matches or errors.
- [x] 2026-12-10 — Rename the specific-app action to “Analyze these apps.”
- [x] 2026-12-10 — Run validated specific apps through metadata, review collection, clustering, and snapshot handling.
- [x] 2026-12-10 — Keep selected-app snapshot labels out of the category description field.
- [x] 2026-12-10 — Add a visible border and focus outline to the app category text area.

## Discovered During Work
- `PLANNING.md` is not present in this repository.
