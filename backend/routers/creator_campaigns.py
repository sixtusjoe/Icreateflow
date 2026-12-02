"""Creator campaigns — artist campaign pages, who joined them, what they posted.

Mounted from main.py:

    from routers import creator_campaigns as creator_campaigns_router
    app.include_router(creator_campaigns_router.build_router(admin_required))

and `await creator_campaigns_router.ensure_seed()` runs at startup.

Two halves, with different trust:

* **Public** (`/api/public/campaigns…`): the home page lists campaigns, each
  campaign page reads its own, and anyone on an *active* campaign page can
  join and submit TikTok links. Nobody signs in, so the server re-checks
  every field the page checks, throttles per address, and never lets a
  second join with the same email replace the first — otherwise anyone who
  knew a creator's email could redirect their payouts.
* **Admin** (`/api/admin/creator-campaigns…`): create and edit campaigns,
  switch them between active / paused / ended, and see the full member
  rows, payout details included. Nothing else returns payout details.

A campaign is a CreatorCampaign row; an unknown slug is a 404.
"""
from __future__ import annotations

import re
import secrets
import time
from collections import defaultdict, deque
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable, Optional
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from pydantic import BaseModel
from sqlalchemy import case, delete, func, select, update
from sqlalchemy.exc import IntegrityError

import database as db
from database import (
    CreatorCampaign as Campaign,
    CreatorCampaignMember as Member,
    CreatorCampaignVideo as Video,
)

FOLLOWER_RANGES = {"1K–10K", "10K–50K", "50K–150K"}
VIDEO_STATUSES = {"in_review", "approved", "rejected", "paid"}
CAMPAIGN_STATUSES = {"active", "paused", "ended"}
MAX_LINKS = 5
MAX_COVER_BYTES = 25 * 1024 * 1024
MAX_VIDEO_BYTES = 120 * 1024 * 1024

#: Words the admin routes use after /creator-campaigns/, so no campaign may
#: take them as its address.
RESERVED_SLUGS = {"videos", "members", "new"}

MEDIA_DIR = Path("uploads") / "creator-campaigns"

_SLUG = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$")
_HANDLE = re.compile(r"^[A-Za-z0-9._]{2,30}$")
_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_TRC20 = re.compile(r"^T[1-9A-HJ-NP-Za-km-z]{33}$")
_NUBAN = re.compile(r"^\d{10}$")
_TIKTOK_HOSTS = {"tiktok.com", "www.tiktok.com", "m.tiktok.com", "vm.tiktok.com", "vt.tiktok.com"}

#: The first campaign, shipped with its media in the frontend's public folder.
#: Inserted once, into an empty table, so the page that was already live keeps
#: working and becomes editable from the admin page like any other.
SEED = dict(
    slug="lancastarmoon", name="Vibe to the Moon", artist="Lancastarmoon", artist_handle="lancastarmoon",
    description="Showcasing the energy that comes from listening to the voice of Lancastarmoon.",
    sound="No Sleep", pay_per_10k=100, status="active",
    cover_url="/campaigns/lancastarmoon/cover.jpg",
    hero_video_url="/campaigns/lancastarmoon/hero-720.mp4",
    hero_video_hd_url="/campaigns/lancastarmoon/hero-1080.mp4",
    hero_poster_url="/campaigns/lancastarmoon/hero-poster.jpg",
)


async def ensure_seed() -> None:
    conn = await db.get_db()
    try:
        s = conn.session
        if (await s.execute(select(func.count()).select_from(Campaign))).scalar_one() == 0:
            s.add(Campaign(**SEED))
            await s.commit()
    finally:
        await conn.close()


# --------------------------------------------------------------------------
# throttle — in-process, which is enough with the single gunicorn worker
# --------------------------------------------------------------------------

_hits: dict[str, deque] = defaultdict(deque)


def _client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for", "")
    if fwd:
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def _throttle(request: Request, bucket: str, limit: int, window_s: int = 3600) -> None:
    key = f"{bucket}:{_client_ip(request)}"
    now = time.monotonic()
    q = _hits[key]
    while q and now - q[0] > window_s:
        q.popleft()
    if len(q) >= limit:
        raise HTTPException(429, "Too many tries from this connection. Wait a while and try again.")
    q.append(now)


# --------------------------------------------------------------------------
# helpers
# --------------------------------------------------------------------------

def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


async def _get_campaign(s, slug: str) -> Campaign:
    c = (await s.execute(select(Campaign).where(Campaign.slug == slug))).scalar_one_or_none()
    if c is None:
        raise HTTPException(404, "There is no campaign at this address.")
    return c


def _require_open(c: Campaign, action: str) -> None:
    if c.status == "paused":
        raise HTTPException(423, f"This campaign is paused, so it isn't taking {action} right now. Check back soon.")
    if c.status == "ended":
        raise HTTPException(410, f"This campaign has ended and isn't taking {action}.")


def _handle(v: Optional[str], *, required: bool, label: str) -> Optional[str]:
    v = (v or "").strip().lstrip("@").strip()
    if not v:
        if required:
            raise HTTPException(422, f"Add your {label} handle.")
        return None
    if not _HANDLE.match(v):
        raise HTTPException(422, f"That {label} handle doesn't look right. Use letters, numbers, dots and underscores.")
    return v.lower()


def _email(v: str) -> str:
    v = (v or "").strip().lower()
    if not _EMAIL.match(v) or len(v) > 254:
        raise HTTPException(422, "Add an email we can reach you on, like you@example.com.")
    return v


def _tiktok_url(v: str) -> str:
    v = (v or "").strip()
    if not v:
        raise HTTPException(422, "Paste at least one TikTok video link.")
    if not re.match(r"^https?://", v, re.I):
        v = "https://" + v
    parts = urlsplit(v)
    if (parts.hostname or "").lower() not in _TIKTOK_HOSTS or not parts.path.strip("/"):
        raise HTTPException(422, "One of those isn't a TikTok link. In the TikTok app tap Share, then Copy link.")
    # Drop tracking query strings so the same video can't be submitted twice
    # under two different-looking links.
    return f"https://{parts.hostname.lower()}{parts.path.rstrip('/')}"


def _iso(d: Optional[datetime]) -> Optional[str]:
    if d is None:
        return None
    if d.tzinfo is None:
        d = d.replace(tzinfo=timezone.utc)
    return d.isoformat()


def _campaign_row(c: Campaign) -> dict:
    return {
        "slug": c.slug, "name": c.name, "artist": c.artist, "artist_handle": c.artist_handle,
        "description": c.description, "sound": c.sound, "pay_per_10k": c.pay_per_10k,
        "status": c.status, "cover_url": c.cover_url, "hero_video_url": c.hero_video_url,
        "hero_video_hd_url": c.hero_video_hd_url, "hero_poster_url": c.hero_poster_url,
        "created_at": _iso(c.created_at), "ended_at": _iso(c.ended_at),
    }


def _member_row(m: Member, videos: int = 0) -> dict:
    return {
        "id": m.id, "campaign_slug": m.campaign_slug, "email": m.email,
        "tiktok_handle": m.tiktok_handle, "instagram_handle": m.instagram_handle,
        "youtube_handle": m.youtube_handle, "follower_range": m.follower_range,
        "payout_method": m.payout_method, "usdt_wallet": m.usdt_wallet,
        "bank_name": m.bank_name, "bank_account_number": m.bank_account_number,
        "bank_account_name": m.bank_account_name, "created_at": _iso(m.created_at),
        "videos": videos,
    }


def _video_row(v: Video, m: Optional[Member]) -> dict:
    return {
        "id": v.id, "campaign_slug": v.campaign_slug, "member_id": v.member_id,
        "tiktok_handle": m.tiktok_handle if m else None, "email": m.email if m else None,
        "url": v.url, "status": v.status, "views": v.views, "note": v.note,
        "created_at": _iso(v.created_at), "reviewed_at": _iso(v.reviewed_at),
    }


def _text(v: Optional[str], *, label: str, required: bool, max_len: int) -> Optional[str]:
    v = (v or "").strip()
    if not v:
        if required:
            raise HTTPException(422, f"Add the {label}.")
        return None
    if len(v) > max_len:
        raise HTTPException(422, f"The {label} is too long — keep it under {max_len} characters.")
    return v


def _pay(v: Optional[int]) -> int:
    if v is None or not (1 <= v <= 100_000):
        raise HTTPException(422, "Pay per 10K views must be a whole number of dollars, at least 1.")
    return v


async def _read_capped(f: UploadFile, cap: int, what: str) -> bytes:
    data = bytearray()
    while chunk := await f.read(1024 * 1024):
        data += chunk
        if len(data) > cap:
            raise HTTPException(413, f"That {what} is too big — keep it under {cap // (1024 * 1024)} MB.")
    return bytes(data)


async def _save_cover(slug: str, f: UploadFile) -> str:
    """Opened with Pillow rather than trusted by its name, turned upright,
    shrunk to 1600px on the long side and saved as JPEG."""
    from io import BytesIO
    from PIL import Image, ImageOps, UnidentifiedImageError

    raw = await _read_capped(f, MAX_COVER_BYTES, "image")
    try:
        img = Image.open(BytesIO(raw))
        img = ImageOps.exif_transpose(img).convert("RGB")
    except (UnidentifiedImageError, OSError):
        raise HTTPException(422, "The cover must be an image — a JPG, PNG or WebP.")
    img.thumbnail((1600, 1600))
    d = MEDIA_DIR / slug
    d.mkdir(parents=True, exist_ok=True)
    name = f"cover-{secrets.token_hex(4)}.jpg"
    img.save(d / name, "JPEG", quality=84, optimize=True, progressive=True)
    return f"/api/files/{(d / name).as_posix()}"


async def _save_video(slug: str, f: UploadFile) -> str:
    raw = await _read_capped(f, MAX_VIDEO_BYTES, "video")
    # Every MP4/MOV starts with a box whose type is "ftyp".
    if len(raw) < 12 or raw[4:8] != b"ftyp":
        raise HTTPException(422, "The hero video must be an MP4.")
    d = MEDIA_DIR / slug
    d.mkdir(parents=True, exist_ok=True)
    name = f"hero-{secrets.token_hex(4)}.mp4"
    (d / name).write_bytes(raw)
    return f"/api/files/{(d / name).as_posix()}"


def _drop_upload(url: Optional[str]) -> None:
    """Remove a file this module uploaded. The shipped /campaigns/... files
    belong to the frontend and are never touched."""
    prefix = f"/api/files/{MEDIA_DIR.as_posix()}/"
    if url and url.startswith(prefix):
        try:
            (MEDIA_DIR / url[len(prefix):]).unlink(missing_ok=True)
        except OSError:
            pass


def _has_file(f: Optional[UploadFile]) -> bool:
    return f is not None and bool(f.filename)


# --------------------------------------------------------------------------
# request bodies
# --------------------------------------------------------------------------

class JoinIn(BaseModel):
    tiktok_handle: str
    email: str
    instagram_handle: Optional[str] = None
    youtube_handle: Optional[str] = None
    follower_range: Optional[str] = None
    payout_method: str
    usdt_wallet: Optional[str] = None
    bank_name: Optional[str] = None
    bank_account_number: Optional[str] = None
    bank_account_name: Optional[str] = None
    agreed: bool = False


class VideosIn(BaseModel):
    tiktok_handle: str
    email: str
    urls: list[str]


class VideoPatch(BaseModel):
    status: Optional[str] = None
    views: Optional[int] = None
    note: Optional[str] = None


class StatusIn(BaseModel):
    status: str


# --------------------------------------------------------------------------
# router
# --------------------------------------------------------------------------

#: Active first, then paused, then ended; newest first within each.
_ORDER = (case((Campaign.status == "active", 0), (Campaign.status == "paused", 1), else_=2), Campaign.created_at.desc())


def build_router(admin_required: Callable) -> APIRouter:
    r = APIRouter()

    # ---------------------------------------------------------------- public
    @r.get("/api/public/campaigns")
    async def list_campaigns():
        conn = await db.get_db()
        try:
            rows = (await conn.session.execute(select(Campaign).order_by(*_ORDER))).scalars().all()
        finally:
            await conn.close()
        return [_campaign_row(c) for c in rows]

    @r.get("/api/public/campaigns/{slug}")
    async def campaign_info(slug: str):
        conn = await db.get_db()
        try:
            c = await _get_campaign(conn.session, slug)
        finally:
            await conn.close()
        return _campaign_row(c)

    @r.post("/api/public/campaigns/{slug}/join")
    async def join(slug: str, body: JoinIn, request: Request):
        conn = await db.get_db()
        try:
            _require_open(await _get_campaign(conn.session, slug), "new creators")
        finally:
            await conn.close()
        _throttle(request, "join", limit=12)

        tiktok = _handle(body.tiktok_handle, required=True, label="TikTok")
        email = _email(body.email)
        ig = _handle(body.instagram_handle, required=False, label="Instagram")
        yt = _handle(body.youtube_handle, required=False, label="YouTube")
        followers = body.follower_range if body.follower_range in FOLLOWER_RANGES else None
        if not body.agreed:
            raise HTTPException(422, "Tick the box to confirm you've read the rules.")

        method = (body.payout_method or "").strip().lower()
        wallet = bank = acct = acct_name = None
        if method == "usdt":
            wallet = (body.usdt_wallet or "").strip()
            if not _TRC20.match(wallet):
                raise HTTPException(422, "Add a TRC20 wallet address. It starts with T and is 34 characters long.")
        elif method == "bank":
            bank = (body.bank_name or "").strip()
            acct = (body.bank_account_number or "").strip()
            acct_name = (body.bank_account_name or "").strip()
            if not bank or len(bank) > 80:
                raise HTTPException(422, "Choose your bank.")
            if not _NUBAN.match(acct):
                raise HTTPException(422, "Add your 10-digit account number.")
            if len(acct_name) < 3 or len(acct_name) > 120:
                raise HTTPException(422, "Add the account name as your bank shows it.")
        else:
            raise HTTPException(422, "Choose how you want to be paid.")

        conn = await db.get_db()
        try:
            s = conn.session
            existing = (await s.execute(
                select(Member.id).where(Member.campaign_slug == slug, Member.email == email)
            )).scalar_one_or_none()
            if existing is not None:
                raise HTTPException(
                    409,
                    "This email has already joined the campaign. You can submit your videos now. "
                    "To change your payment details, contact support.",
                )
            s.add(Member(
                campaign_slug=slug, email=email, tiktok_handle=tiktok,
                instagram_handle=ig, youtube_handle=yt, follower_range=followers,
                payout_method=method, usdt_wallet=wallet, bank_name=bank,
                bank_account_number=acct, bank_account_name=acct_name,
            ))
            try:
                await s.commit()
            except IntegrityError:
                await s.rollback()
                raise HTTPException(409, "This email has already joined the campaign. You can submit your videos now.")
        finally:
            await conn.close()
        return {"ok": True, "email": email, "tiktok_handle": tiktok}

    @r.post("/api/public/campaigns/{slug}/videos")
    async def submit_videos(slug: str, body: VideosIn, request: Request):
        conn = await db.get_db()
        try:
            _require_open(await _get_campaign(conn.session, slug), "videos")
        finally:
            await conn.close()
        _throttle(request, "videos", limit=40)

        tiktok = _handle(body.tiktok_handle, required=True, label="TikTok")
        email = _email(body.email)
        raw = [u for u in (body.urls or []) if (u or "").strip()]
        if not raw:
            raise HTTPException(422, "Paste at least one TikTok video link.")
        if len(raw) > MAX_LINKS:
            raise HTTPException(422, f"Submit up to {MAX_LINKS} links at a time.")
        urls = list(dict.fromkeys(_tiktok_url(u) for u in raw))

        conn = await db.get_db()
        try:
            s = conn.session
            member = (await s.execute(
                select(Member).where(Member.campaign_slug == slug, Member.email == email)
            )).scalar_one_or_none()
            if member is None:
                raise HTTPException(404, "We couldn't find that email in this campaign. Join the campaign first.")
            if member.tiktok_handle != tiktok:
                raise HTTPException(422, "That TikTok handle doesn't match the one you joined with.")

            taken = set((await s.execute(
                select(Video.url).where(Video.campaign_slug == slug, Video.url.in_(urls))
            )).scalars().all())
            fresh = [u for u in urls if u not in taken]
            for u in fresh:
                s.add(Video(campaign_slug=slug, member_id=member.id, url=u))
            try:
                await s.commit()
            except IntegrityError:
                await s.rollback()
                raise HTTPException(409, "One of those videos was just submitted. Check your links and try again.")
        finally:
            await conn.close()
        return {"ok": True, "added": len(fresh), "already_submitted": len(taken)}

    # ------------------------------------------------------- admin: campaigns
    @r.get("/api/admin/creator-campaigns")
    async def admin_campaigns(_admin: dict = Depends(admin_required)):
        conn = await db.get_db()
        try:
            s = conn.session
            rows = (await s.execute(select(Campaign).order_by(*_ORDER))).scalars().all()
            members = dict((await s.execute(
                select(Member.campaign_slug, func.count()).group_by(Member.campaign_slug)
            )).all())
            videos = dict((await s.execute(
                select(Video.campaign_slug, func.count()).group_by(Video.campaign_slug)
            )).all())
            waiting = dict((await s.execute(
                select(Video.campaign_slug, func.count()).where(Video.status == "in_review").group_by(Video.campaign_slug)
            )).all())
        finally:
            await conn.close()
        return [
            {**_campaign_row(c), "members": members.get(c.slug, 0), "videos": videos.get(c.slug, 0),
             "in_review": waiting.get(c.slug, 0)}
            for c in rows
        ]

    @r.post("/api/admin/creator-campaigns")
    async def admin_create_campaign(
        slug: str = Form(...), name: str = Form(...), artist: str = Form(...),
        description: str = Form(""), artist_handle: Optional[str] = Form(None),
        sound: Optional[str] = Form(None), pay_per_10k: int = Form(100),
        status: str = Form("active"),
        cover: Optional[UploadFile] = File(None), hero_video: Optional[UploadFile] = File(None),
        _admin: dict = Depends(admin_required),
    ):
        slug = (slug or "").strip().lower()
        if not _SLUG.match(slug) or slug in RESERVED_SLUGS:
            raise HTTPException(422, "The page address can use lowercase letters, numbers and dashes, up to 40 characters.")
        if status not in {"active", "paused"}:
            raise HTTPException(422, "A new campaign starts active or paused.")
        if not _has_file(cover):
            raise HTTPException(422, "Add a cover image — it's what the home page shows.")
        values = dict(
            slug=slug,
            name=_text(name, label="campaign name", required=True, max_len=80),
            artist=_text(artist, label="artist name", required=True, max_len=80),
            artist_handle=_handle(artist_handle, required=False, label="artist's TikTok"),
            description=_text(description, label="description", required=False, max_len=400) or "",
            sound=_text(sound, label="sound name", required=False, max_len=80),
            pay_per_10k=_pay(pay_per_10k), status=status,
        )
        conn = await db.get_db()
        try:
            s = conn.session
            if (await s.execute(select(Campaign.id).where(Campaign.slug == slug))).scalar_one_or_none():
                raise HTTPException(409, "A campaign already uses that page address. Pick another.")
            values["cover_url"] = await _save_cover(slug, cover)
            if _has_file(hero_video):
                values["hero_video_url"] = await _save_video(slug, hero_video)
            c = Campaign(**values)
            s.add(c)
            try:
                await s.commit()
            except IntegrityError:
                await s.rollback()
                raise HTTPException(409, "A campaign already uses that page address. Pick another.")
            await s.refresh(c)
        finally:
            await conn.close()
        return _campaign_row(c)

    @r.put("/api/admin/creator-campaigns/{slug}")
    async def admin_edit_campaign(
        slug: str, name: str = Form(...), artist: str = Form(...),
        description: str = Form(""), artist_handle: Optional[str] = Form(None),
        sound: Optional[str] = Form(None), pay_per_10k: int = Form(100),
        remove_video: bool = Form(False),
        cover: Optional[UploadFile] = File(None), hero_video: Optional[UploadFile] = File(None),
        _admin: dict = Depends(admin_required),
    ):
        """Everything but the address and the status. A new cover or video
        replaces the old one; the replaced upload is deleted."""
        conn = await db.get_db()
        try:
            s = conn.session
            c = await _get_campaign(s, slug)
            c.name = _text(name, label="campaign name", required=True, max_len=80)
            c.artist = _text(artist, label="artist name", required=True, max_len=80)
            c.artist_handle = _handle(artist_handle, required=False, label="artist's TikTok")
            c.description = _text(description, label="description", required=False, max_len=400) or ""
            c.sound = _text(sound, label="sound name", required=False, max_len=80)
            c.pay_per_10k = _pay(pay_per_10k)
            if _has_file(cover):
                old = c.cover_url
                c.cover_url = await _save_cover(slug, cover)
                _drop_upload(old)
            if _has_file(hero_video) or remove_video:
                old = [c.hero_video_url, c.hero_video_hd_url]
                c.hero_video_url = await _save_video(slug, hero_video) if _has_file(hero_video) else None
                c.hero_video_hd_url = None
                c.hero_poster_url = None
                for u in old:
                    _drop_upload(u)
            c.updated_at = _now()
            await s.commit()
            await s.refresh(c)
        finally:
            await conn.close()
        return _campaign_row(c)

    @r.post("/api/admin/creator-campaigns/{slug}/status")
    async def admin_campaign_status(slug: str, body: StatusIn, _admin: dict = Depends(admin_required)):
        if body.status not in CAMPAIGN_STATUSES:
            raise HTTPException(422, "Unknown status.")
        conn = await db.get_db()
        try:
            s = conn.session
            c = await _get_campaign(s, slug)
            c.status = body.status
            c.ended_at = _now() if body.status == "ended" else None
            c.updated_at = _now()
            await s.commit()
            await s.refresh(c)
        finally:
            await conn.close()
        return _campaign_row(c)

    @r.get("/api/admin/creator-campaigns/{slug}")
    async def admin_campaign(slug: str, _admin: dict = Depends(admin_required)):
        conn = await db.get_db()
        try:
            s = conn.session
            c = await _get_campaign(s, slug)
            members = (await s.execute(
                select(Member).where(Member.campaign_slug == slug).order_by(Member.created_at.desc())
            )).scalars().all()
            vids = (await s.execute(
                select(Video).where(Video.campaign_slug == slug).order_by(Video.created_at.desc())
            )).scalars().all()
        finally:
            await conn.close()
        by_id = {m.id: m for m in members}
        counts: dict[int, int] = defaultdict(int)
        for v in vids:
            counts[v.member_id] += 1
        return {
            **_campaign_row(c),
            "members": [_member_row(m, counts[m.id]) for m in members],
            "videos": [_video_row(v, by_id.get(v.member_id)) for v in vids],
        }

    # ------------------------------------------------ admin: members & videos
    @r.patch("/api/admin/creator-campaigns/videos/{video_id}")
    async def admin_update_video(video_id: int, body: VideoPatch, _admin: dict = Depends(admin_required)):
        values: dict = {}
        if body.status is not None:
            if body.status not in VIDEO_STATUSES:
                raise HTTPException(422, "Unknown status.")
            values["status"] = body.status
            values["reviewed_at"] = _now()
        if body.views is not None:
            if body.views < 0:
                raise HTTPException(422, "Views can't be negative.")
            values["views"] = body.views
        if body.note is not None:
            values["note"] = body.note.strip()[:500] or None
        if not values:
            raise HTTPException(422, "Nothing to change.")
        conn = await db.get_db()
        try:
            s = conn.session
            res = await s.execute(update(Video).where(Video.id == video_id).values(**values))
            if res.rowcount == 0:
                raise HTTPException(404, "That video is gone.")
            await s.commit()
            v = (await s.execute(select(Video).where(Video.id == video_id))).scalar_one()
            m = (await s.execute(select(Member).where(Member.id == v.member_id))).scalar_one_or_none()
        finally:
            await conn.close()
        return _video_row(v, m)

    @r.delete("/api/admin/creator-campaigns/videos/{video_id}")
    async def admin_delete_video(video_id: int, _admin: dict = Depends(admin_required)):
        conn = await db.get_db()
        try:
            s = conn.session
            await s.execute(delete(Video).where(Video.id == video_id))
            await s.commit()
        finally:
            await conn.close()
        return {"ok": True}

    @r.delete("/api/admin/creator-campaigns/members/{member_id}")
    async def admin_delete_member(member_id: int, _admin: dict = Depends(admin_required)):
        """Removes the creator and every video they submitted."""
        conn = await db.get_db()
        try:
            s = conn.session
            await s.execute(delete(Video).where(Video.member_id == member_id))
            await s.execute(delete(Member).where(Member.id == member_id))
            await s.commit()
        finally:
            await conn.close()
        return {"ok": True}

    return r
