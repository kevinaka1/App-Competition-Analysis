# Python backend

This is the FastAPI service scaffold. It currently exposes `GET /health`; the Python review-clustering implementation can be added here independently of the Next.js frontend.

Run locally from this directory:

```sh
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload
```

The interactive API docs are available at `http://127.0.0.1:8000/docs` while the local server is running.
