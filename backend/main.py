# backend/main.py
from fastapi import FastAPI, UploadFile, File, Form, HTTPException, Depends, Response, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from typing import Optional, List
from sqlalchemy import create_engine, Column, String, Integer, DateTime, ForeignKey, Text, Boolean, and_, or_
from sqlalchemy.orm import sessionmaker, declarative_base, relationship
from sqlalchemy.sql import func
from passlib.hash import bcrypt
from itsdangerous import URLSafeSerializer

import os, uuid, json, datetime, shutil

# -------------------- Paths & DB --------------------
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
STORAGE_DIR = os.path.join(BASE_DIR, "storage")
os.makedirs(STORAGE_DIR, exist_ok=True)

DATABASE_URL = f"sqlite:///{os.path.join(BASE_DIR, 'app.db')}"
engine = create_engine(DATABASE_URL, connect_args={"check_same_thread": False})
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)
Base = declarative_base()

# -------------------- Secrets / Cookies --------------------
SECRET = os.environ.get("APP_SECRET", "dev-secret-change-me")
COOKIE_GUEST = "guest_token"
COOKIE_USER = "user_id"
COOKIE_MAX_AGE = 60 * 60 * 24 * 365 * 2  # 2 years
signer = URLSafeSerializer(SECRET, salt="guest")

# -------------------- Models --------------------
class User(Base):
    __tablename__ = "users"
    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    handle = Column(String, unique=True, nullable=False)
    is_guest = Column(Boolean, default=False)
    guest_token = Column(String, unique=True, nullable=True)
    password_hash = Column(String, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    artworks = relationship("Artwork", back_populates="author")

class Artwork(Base):
    __tablename__ = "artworks"
    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    author_id = Column(String, ForeignKey("users.id"), nullable=False)
    asset_url = Column(String, nullable=False)
    thumb_url = Column(String, nullable=True)
    manifest = Column(Text, nullable=False, default="{}")
    like_count = Column(Integer, default=0)
    comment_count = Column(Integer, default=0)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    title = Column(String, nullable=True)
    description = Column(Text, nullable=True)
    author = relationship("User", back_populates="artworks")

class Like(Base):
    __tablename__ = "likes"
    user_id = Column(String, ForeignKey("users.id"), primary_key=True)
    artwork_id = Column(String, ForeignKey("artworks.id"), primary_key=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

class Comment(Base):
    __tablename__ = "comments"
    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    user_id = Column(String, ForeignKey("users.id"), nullable=False)
    artwork_id = Column(String, ForeignKey("artworks.id"), nullable=False)
    body = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

Base.metadata.create_all(bind=engine)

with engine.connect() as conn:
    cols = [r[1] for r in conn.exec_driver_sql("PRAGMA table_info(artworks);").fetchall()]
    if "title" not in cols:
        conn.exec_driver_sql("ALTER TABLE artworks ADD COLUMN title TEXT;")
    if "description" not in cols:
        conn.exec_driver_sql("ALTER TABLE artworks ADD COLUMN description TEXT;")

# -------------------- App --------------------
app = FastAPI(title="Whisper Colors Social API", version="0.3")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/storage", StaticFiles(directory=STORAGE_DIR), name="storage")

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

# -------------------- Schemas (use datetime) --------------------
from datetime import datetime as _dt

class UserOut(BaseModel):
    id: str
    handle: str
    is_guest: bool
    created_at: _dt
    class Config:
        from_attributes = True

class ArtworkOut(BaseModel):
    id: str
    author: UserOut
    asset_url: str
    thumb_url: Optional[str] = None
    manifest: dict
    like_count: int
    comment_count: int
    created_at: _dt
    title: Optional[str] = None
    description: Optional[str] = None

class FeedOut(BaseModel):
    items: List[ArtworkOut]
    next_cursor: Optional[str] = None

# -------------------- Helpers --------------------
def _current_user(request: Request, db):
    uid = request.cookies.get(COOKIE_USER)
    if uid:
        u = db.query(User).get(uid)
        if u:
            return u
    tok = request.cookies.get(COOKIE_GUEST)
    if tok:
        try:
            data = signer.loads(tok)
            gt = data.get("t")
            gu = db.query(User).filter_by(guest_token=gt).first()
            if gu:
                return gu
        except Exception:
            pass
    return None

def _artwork_to_out(a: Artwork) -> ArtworkOut:
    # Ensure manifest is dict
    try:
        man = json.loads(a.manifest) if a.manifest else {}
    except Exception:
        man = {}
    # Normalize asset paths as /storage/...
    def norm_url(u: str) -> str:
        return u if u.startswith("/storage/") else f"/storage/{os.path.basename(u)}"
    return ArtworkOut(
        id=a.id,
        author=UserOut.model_validate(a.author),
        asset_url=norm_url(a.asset_url),
        thumb_url=norm_url(a.thumb_url) if a.thumb_url else None,
        manifest=man,
        like_count=a.like_count,
        comment_count=a.comment_count,
        created_at=a.created_at,
        title=a.title,
        description=a.description,
    )

# -------------------- Identity --------------------
@app.post("/api/guest/init", response_model=UserOut)
def guest_init(request: Request, response: Response, db=Depends(get_db)):
    # If signed in, return real user
    uid = request.cookies.get(COOKIE_USER)
    if uid:
        u = db.query(User).get(uid)
        if u:
            return UserOut.model_validate(u)

    # Else reuse guest if present
    tok = request.cookies.get(COOKIE_GUEST)
    if tok:
        try:
            data = signer.loads(tok)
            gt = data.get("t")
            gu = db.query(User).filter_by(guest_token=gt).first()
            if gu:
                return UserOut.model_validate(gu)
        except Exception:
            pass

    # Else create guest
    guest_token = str(uuid.uuid4())
    handle = f"Guest-{str(uuid.uuid4())[:4]}"
    gu = User(handle=handle, is_guest=True, guest_token=guest_token)
    db.add(gu); db.commit(); db.refresh(gu)
    signed = signer.dumps({"t": guest_token})
    response.set_cookie(COOKIE_GUEST, signed, httponly=True, samesite="Lax", max_age=COOKIE_MAX_AGE)
    return UserOut.model_validate(gu)

@app.get("/api/me", response_model=UserOut)
def me(request: Request, db=Depends(get_db)):
    u = _current_user(request, db)
    if not u:
        raise HTTPException(401, "No session")
    return UserOut.model_validate(u)

class AuthIn(BaseModel):
    handle: str
    password: str

@app.post("/api/signup", response_model=UserOut)
def signup(data: AuthIn, response: Response, db=Depends(get_db)):
    if db.query(User).filter_by(handle=data.handle).first():
        raise HTTPException(400, "Handle already taken")
    u = User(handle=data.handle, is_guest=False, password_hash=bcrypt.hash(data.password))
    db.add(u); db.commit(); db.refresh(u)
    response.set_cookie(COOKIE_USER, u.id, samesite="Lax", max_age=COOKIE_MAX_AGE)
    return UserOut.model_validate(u)

@app.post("/api/login", response_model=UserOut)
def login(data: AuthIn, response: Response, db=Depends(get_db)):
    u = db.query(User).filter_by(handle=data.handle, is_guest=False).first()
    if not u or not u.password_hash or not bcrypt.verify(data.password, u.password_hash):
        raise HTTPException(401, "Invalid credentials")
    response.set_cookie(COOKIE_USER, u.id, samesite="Lax", max_age=COOKIE_MAX_AGE)
    return UserOut.model_validate(u)

@app.post("/api/logout")
def logout(response: Response):
    response.delete_cookie(COOKIE_USER, samesite="Lax")
    return {"ok": True}

# -------------------- Artworks --------------------
@app.get("/api/artworks", response_model=FeedOut)
def list_artworks(cursor: Optional[str] = None, limit: int = 20, db=Depends(get_db)):
    q = db.query(Artwork).order_by(Artwork.created_at.desc(), Artwork.id.desc())

    ts = None
    last_id = None
    if cursor:
        # supports "ts|id" or legacy "ts" only
        try:
            if "|" in cursor:
                ts_part, id_part = cursor.split("|", 1)
                ts = datetime.datetime.fromisoformat(ts_part)
                last_id = id_part
            else:
                ts = datetime.datetime.fromisoformat(cursor)
        except Exception:
            ts = None
            last_id = None

    if ts:
        if last_id:
            q = q.filter(or_(Artwork.created_at < ts,
                             and_(Artwork.created_at == ts, Artwork.id < last_id)))
        else:
            q = q.filter(Artwork.created_at < ts)

    rows = q.limit(limit).all()
    items = [_artwork_to_out(a) for a in rows]

    # next_cursor uses time|id so pagination is strictly forward
    if rows:
        last = rows[-1]
        next_cursor = f"{last.created_at.isoformat()}|{last.id}"
    else:
        next_cursor = None

    return FeedOut(items=items, next_cursor=next_cursor)

@app.get("/api/artworks/{art_id}", response_model=ArtworkOut)
def get_artwork(art_id: str, db=Depends(get_db)):
    a = db.query(Artwork).get(art_id)
    if not a:
        raise HTTPException(404, "Artwork not found")
    return _artwork_to_out(a)

@app.post("/api/artworks", response_model=ArtworkOut)
async def create_artwork(
    request: Request,
    manifest: str = Form(...),
    file: UploadFile = File(...),
    thumb: Optional[UploadFile] = File(None),
    title: Optional[str] = Form(None),
    description: Optional[str] = Form(None),
    db=Depends(get_db)
):
    user = _current_user(request, db)
    if not user or user.is_guest:
        raise HTTPException(403, "Login required to post")

    # save asset
    ext = ".webm"
    if file.filename and "." in file.filename:
        ext = "." + file.filename.split(".")[-1].lower()
    fname = f"{uuid.uuid4()}{ext}"
    dest = os.path.join(STORAGE_DIR, fname)
    with open(dest, "wb") as out:
        shutil.copyfileobj(file.file, out)
    asset_url = f"/storage/{fname}"

    # save thumb if present
    thumb_url = None
    if thumb:
        t_ext = ".png"
        if thumb.filename and "." in thumb.filename:
            t_ext = "." + thumb.filename.split(".")[-1].lower()
        tname = f"{uuid.uuid4()}{t_ext}"
        tdest = os.path.join(STORAGE_DIR, tname)
        with open(tdest, "wb") as out:
            shutil.copyfileobj(thumb.file, out)
        thumb_url = f"/storage/{tname}"

    # normalize manifest to JSON text
    try:
        _ = json.loads(manifest)
    except Exception:
        raise HTTPException(400, "Invalid manifest JSON")

    a = Artwork(author_id=user.id, asset_url=asset_url, thumb_url=thumb_url, manifest=manifest, title=title,
    description=description)
    db.add(a); db.commit(); db.refresh(a)
    return _artwork_to_out(a)

# -------------------- Comments & Likes (optional basics) --------------------
class CommentIn(BaseModel):
    body: str

@app.get("/api/artworks/{art_id}/comments", response_model=List[dict])
def list_comments(art_id: str, db=Depends(get_db)):
    rows = db.query(Comment).filter_by(artwork_id=art_id).order_by(Comment.created_at.asc()).all()
    out = []
    for c in rows:
        u = db.query(User).get(c.user_id)
        out.append({
            "id": c.id,
            "body": c.body,
            "created_at": c.created_at.isoformat() if isinstance(c.created_at, datetime.datetime) else str(c.created_at),
            "user": u.handle if u else "Unknown"
        })
    return out

@app.post("/api/artworks/{art_id}/comments")
def add_comment(art_id: str, data: CommentIn, request: Request, db=Depends(get_db)):
    user = _current_user(request, db)
    if not user or user.is_guest:
        raise HTTPException(403, "Login required")
    art = db.query(Artwork).get(art_id)
    if not art:
        raise HTTPException(404, "Artwork not found")
    c = Comment(user_id=user.id, artwork_id=art_id, body=data.body)
    art.comment_count += 1
    db.add(c); db.commit()
    return {"ok": True}

@app.get("/api/users/{handle}/artworks", response_model=FeedOut)
def user_artworks(handle: str, cursor: Optional[str] = None, limit: int = 20, db=Depends(get_db)):
    user = db.query(User).filter_by(handle=handle).first()
    if not user:
        raise HTTPException(404, "User not found")
    q = db.query(Artwork).filter_by(author_id=user.id).order_by(Artwork.created_at.desc(), Artwork.id.desc())

    ts = None
    last_id = None
    if cursor:
        try:
            if "|" in cursor:
                ts_part, id_part = cursor.split("|", 1)
                ts = datetime.datetime.fromisoformat(ts_part)
                last_id = id_part
            else:
                ts = datetime.datetime.fromisoformat(cursor)
        except Exception:
            ts = None
            last_id = None

    if ts:
        if last_id:
            q = q.filter(or_(Artwork.created_at < ts,
                             and_(Artwork.created_at == ts, Artwork.id < last_id)))
        else:
            q = q.filter(Artwork.created_at < ts)

    rows = q.limit(limit).all()
    items = [_artwork_to_out(a) for a in rows]
    if rows:
        last = rows[-1]
        next_cursor = f"{last.created_at.isoformat()}|{last.id}"
    else:
        next_cursor = None

    return FeedOut(items=items, next_cursor=next_cursor)

@app.get("/api/users/{handle}", response_model=UserOut)
def get_user(handle: str, db=Depends(get_db)):
    u = db.query(User).filter_by(handle=handle).first()
    if not u:
        raise HTTPException(404, "User not found")
    return UserOut.model_validate(u)