"""Creator campaigns — the public artist campaign page and its admin view.

Mounted from main.py:

    from routers import creator_campaigns as creator_campaigns_router
    app.include_router(creator_campaigns_router.build_router(admin_required))

Two halves, with different trust:

* **Public** (`/api/public/campaigns/{slug}/…`): anyone on the campaign page
  can join and submit TikTok links. Nobody signs in, so the server re-checks
  every field the page checks, throttles per address, and never lets a
  second join with the same email replace the first — otherwise anyone who
  knew a creator's email could redirect their payouts.
* **Admin** (`/api/admin/creator-campaigns/…`): the full rows, payout
  details included, for the admin page. Nothing else returns payout details.

Campaigns are named by slug and listed in CAMPAIGNS; an unknown slug is a
404 rather than a new campaign appearing because someone typed a URL.
"""
from __future__ import annotations

import re
import time
from collections import defaultdict, deque
from datetime import datetime, timezone
from typing import Callable, Optional
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError

import database as db
from database import CreatorCampaignMember as Member, CreatorCampaignVideo as Video

CAMPAIGNS = {"lancastarmoon": "Vibe to the Moon"}

FOLLOWER_RANGES = {"1K–10K", "10K–50K", "50K–150K"}
VIDEO_STATUSES = {"in_review", "approved", "rejected", "paid"}
MAX_LINKS = 5

_HANDLE = re.compile(r"^[A-Za-z0-9._]{2,30}$")
_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_TRC20 = re.compile(r"^T[1-9A-HJ-NP-Za-km-z]{33}$")
_NUBAN = re.compile(r"^\d{10}$")
_TIKTOK_HOSTS = {"tiktok.com", "www.tiktok.com", "m.tiktok.com", "vm.tiktok.com", "vt.tiktok.com"}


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

def _campaign(slug: str) -> str:
    if slug not in CAMPAIGNS:
        raise HTTPException(404, "There is no campaign at this address.")
    return slug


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


# --------------------------------------------------------------------------
# router
# --------------------------------------------------------------------------

def build_router(admin_required: Callable) -> APIRouter:
    r = APIRouter()

    # ---------------------------------------------------------------- public
    @r.get("/api/public/campaigns/{slug}")
    async def campaign_info(slug: str):
        _campaign(slug)
        return {"slug": slug, "name": CAMPAIGNS[slug]}

    @r.post("/api/public/campaigns/{slug}/join")
    async def join(slug: str, body: JoinIn, request: Request):
        _campaign(slug)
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
        _campaign(slug)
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

    # ----------------------------------------------------------------- admin
    @r.get("/api/admin/creator-campaigns")
    async def admin_campaigns(_admin: dict = Depends(admin_required)):
        conn = await db.get_db()
        try:
            s = conn.session
            members = dict((await s.execute(
                select(Member.campaign_slug, func.count()).group_by(Member.campaign_slug)
            )).all())
            videos = dict((await s.execute(
                select(Video.campaign_slug, func.count()).group_by(Video.campaign_slug)
            )).all())
        finally:
            await conn.close()
        return [
            {"slug": k, "name": v, "members": members.get(k, 0), "videos": videos.get(k, 0)}
            for k, v in CAMPAIGNS.items()
        ]

    @r.get("/api/admin/creator-campaigns/{slug}")
    async def admin_campaign(slug: str, _admin: dict = Depends(admin_required)):
        _campaign(slug)
        conn = await db.get_db()
        try:
            s = conn.session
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
            "slug": slug, "name": CAMPAIGNS[slug],
            "members": [_member_row(m, counts[m.id]) for m in members],
            "videos": [_video_row(v, by_id.get(v.member_id)) for v in vids],
        }

    @r.patch("/api/admin/creator-campaigns/videos/{video_id}")
    async def admin_update_video(video_id: int, body: VideoPatch, _admin: dict = Depends(admin_required)):
        values: dict = {}
        if body.status is not None:
            if body.status not in VIDEO_STATUSES:
                raise HTTPException(422, "Unknown status.")
            values["status"] = body.status
            values["reviewed_at"] = datetime.now(timezone.utc).replace(tzinfo=None)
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
