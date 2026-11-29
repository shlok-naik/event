"""Vercel entrypoint: exposes a module-level FastAPI `app` (vercel.json -> "entrypoint": "index:app").

Locally keep using `uvicorn app.main:app --reload`.
"""
from app.main import create_app

app = create_app()
