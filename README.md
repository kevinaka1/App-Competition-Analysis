# App Competition Analysis

This repository is organized as a small monorepo:

- [`frontend/`](frontend/) contains the Next.js, React, and TypeScript app. Vercel should use this directory as its Root Directory.
- [`backend/`](backend/) contains the FastAPI service scaffold for future Python-based review clustering work.
- [`supabase/`](supabase/) contains shared database migrations and seed scripts.

## Run the frontend

```sh
cd frontend
npm install
npm run dev
```

Copy `frontend/.env.example` to `frontend/.env.local` and add the app's environment variables there.

## Run the backend

```sh
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload
```

The backend health check is available at `http://127.0.0.1:8000/health`. The frontend and backend are separate services; deploy the FastAPI service independently when it is ready, then configure its URL in the frontend.

## Supabase

Database migrations and mock data seed scripts stay at the repository root under `supabase/`. Seed scripts load fixtures from `frontend/mockData/market-fixtures.json`.

For detailed app behavior, auth setup, API routes, and research pipeline notes, see [`frontend/README.md`](frontend/README.md).
