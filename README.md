# Whisper Colors Social (MVP)

## Backend
- FastAPI + SQLite, guest cookie + simple auth, artworks feed, upload with thumbnail, static storage.
## Frontend
- CRA with router, Board (masonry), Studio (radial word petals), Auth (signup/login).

### Run
Backend:
```
cd backend
python -m venv .venv
. .venv/Scripts/Activate.ps1   # Windows
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

Frontend:
```
cd frontend
npx create-react-app .
npm install react-router-dom
npm start
```

Open http://localhost:3000
