"""Creator campaign page: joining, submitting videos, and the admin view.

The router is mounted on a bare app with a stub admin dependency, so these
tests exercise the real endpoints and the real tables without main.py's
startup. The rule that matters most: a second join with the same email is
refused, never merged — otherwise anyone who knew a creator's email could
swap in their own payout details.
"""
from __future__ import annotations

import httpx
import pytest
from fastapi import FastAPI, HTTPException, Request
from sqlalchemy import text

from routers import creator_campaigns as cc

WALLET = "T" + "9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb"[:33]
JOIN = {
    "tiktok_handle": "@Moonlit.Edits",
    "email": "Creator@Example.com",
    "follower_range": "10K–50K",
    "payout_method": "usdt",
    "usdt_wallet": WALLET,
    "agreed": True,
}
VIDEO = "https://www.tiktok.com/@moonlit.edits/video/7441000000000000001"


def _admin_gate(request: Request):
    if request.headers.get("x-test-admin") != "yes":
        raise HTTPException(403, "Admin access required")
    return {"id": 1, "role": "admin"}


@pytest.fixture
async def client(schema):
    import database as db

    conn = await db.get_db()
    await conn.session.execute(
        text("TRUNCATE creator_campaign_videos, creator_campaign_members, creator_campaigns RESTART IDENTITY CASCADE")
    )
    await conn.session.commit()
    await conn.close()
    await cc.ensure_seed()
    cc._hits.clear()

    app = FastAPI()
    app.include_router(cc.build_router(_admin_gate))
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t") as c:
        yield c
    await db.engine.dispose()


ADMIN = {"x-test-admin": "yes"}


async def test_join_then_submit_then_admin_sees_it(client):
    r = await client.post("/api/public/campaigns/lancastarmoon/join", json=JOIN)
    assert r.status_code == 200, r.text
    assert r.json()["tiktok_handle"] == "moonlit.edits"

    r = await client.post("/api/public/campaigns/lancastarmoon/videos", json={
        "tiktok_handle": "moonlit.edits", "email": "creator@example.com",
        "urls": [VIDEO + "?is_from_webapp=1&sender_device=pc", "vm.tiktok.com/ZMabc123/"],
    })
    assert r.status_code == 200, r.text
    assert r.json() == {"ok": True, "added": 2, "already_submitted": 0}

    r = await client.get("/api/admin/creator-campaigns/lancastarmoon", headers=ADMIN)
    data = r.json()
    assert len(data["members"]) == 1
    m = data["members"][0]
    assert m["email"] == "creator@example.com" and m["usdt_wallet"] == WALLET and m["videos"] == 2
    urls = {v["url"] for v in data["videos"]}
    assert VIDEO in urls  # tracking query string stripped
    assert "https://vm.tiktok.com/ZMabc123" in urls
    assert all(v["status"] == "in_review" and v["tiktok_handle"] == "moonlit.edits" for v in data["videos"])


async def test_second_join_with_same_email_is_refused_and_changes_nothing(client):
    assert (await client.post("/api/public/campaigns/lancastarmoon/join", json=JOIN)).status_code == 200
    hijack = {**JOIN, "email": "creator@example.com", "payout_method": "bank", "bank_name": "OPay",
              "bank_account_number": "0123456789", "bank_account_name": "Someone Else"}
    r = await client.post("/api/public/campaigns/lancastarmoon/join", json=hijack)
    assert r.status_code == 409
    m = (await client.get("/api/admin/creator-campaigns/lancastarmoon", headers=ADMIN)).json()["members"][0]
    assert m["payout_method"] == "usdt" and m["bank_account_number"] is None


@pytest.mark.parametrize("patch, msg", [
    ({"usdt_wallet": "0xabc"}, "TRC20"),
    ({"payout_method": "bank", "bank_name": "GTBank", "bank_account_number": "12345", "bank_account_name": "Ada Obi"}, "10-digit"),
    ({"payout_method": "paypal"}, "how you want to be paid"),
    ({"agreed": False}, "rules"),
    ({"tiktok_handle": "no spaces allowed"}, "TikTok handle"),
])
async def test_join_rejects_bad_fields(client, patch, msg):
    r = await client.post("/api/public/campaigns/lancastarmoon/join", json={**JOIN, **patch})
    assert r.status_code == 422
    assert msg in r.json()["detail"]


async def test_bank_payout_is_stored(client):
    body = {**JOIN, "payout_method": "bank", "usdt_wallet": None, "bank_name": "Zenith Bank",
            "bank_account_number": "2012345678", "bank_account_name": "Ada Obi"}
    assert (await client.post("/api/public/campaigns/lancastarmoon/join", json=body)).status_code == 200
    m = (await client.get("/api/admin/creator-campaigns/lancastarmoon", headers=ADMIN)).json()["members"][0]
    assert (m["bank_name"], m["bank_account_number"], m["bank_account_name"]) == ("Zenith Bank", "2012345678", "Ada Obi")
    assert m["usdt_wallet"] is None


async def test_videos_need_a_joined_email_and_matching_handle(client):
    r = await client.post("/api/public/campaigns/lancastarmoon/videos",
                          json={"tiktok_handle": "x_y", "email": "nobody@example.com", "urls": [VIDEO]})
    assert r.status_code == 404
    await client.post("/api/public/campaigns/lancastarmoon/join", json=JOIN)
    r = await client.post("/api/public/campaigns/lancastarmoon/videos",
                          json={"tiktok_handle": "someone.else", "email": "creator@example.com", "urls": [VIDEO]})
    assert r.status_code == 422


async def test_non_tiktok_and_duplicate_links(client):
    await client.post("/api/public/campaigns/lancastarmoon/join", json=JOIN)
    base = {"tiktok_handle": "moonlit.edits", "email": "creator@example.com"}
    r = await client.post("/api/public/campaigns/lancastarmoon/videos",
                          json={**base, "urls": ["https://youtube.com/watch?v=x"]})
    assert r.status_code == 422
    r = await client.post("/api/public/campaigns/lancastarmoon/videos", json={**base, "urls": [VIDEO]})
    assert r.json()["added"] == 1
    r = await client.post("/api/public/campaigns/lancastarmoon/videos", json={**base, "urls": [VIDEO]})
    assert r.json() == {"ok": True, "added": 0, "already_submitted": 1}


async def test_unknown_campaign_is_404(client):
    assert (await client.post("/api/public/campaigns/nope/join", json=JOIN)).status_code == 404


async def test_admin_routes_need_admin(client):
    assert (await client.get("/api/admin/creator-campaigns/lancastarmoon")).status_code == 403
    assert (await client.get("/api/admin/creator-campaigns")).status_code == 403


async def test_admin_updates_and_deletes(client):
    await client.post("/api/public/campaigns/lancastarmoon/join", json=JOIN)
    await client.post("/api/public/campaigns/lancastarmoon/videos",
                      json={"tiktok_handle": "moonlit.edits", "email": "creator@example.com", "urls": [VIDEO]})
    data = (await client.get("/api/admin/creator-campaigns/lancastarmoon", headers=ADMIN)).json()
    vid = data["videos"][0]["id"]
    r = await client.patch(f"/api/admin/creator-campaigns/videos/{vid}", headers=ADMIN,
                           json={"status": "approved", "views": 48200})
    assert r.status_code == 200 and r.json()["status"] == "approved" and r.json()["views"] == 48200
    assert (await client.patch(f"/api/admin/creator-campaigns/videos/{vid}", headers=ADMIN,
                               json={"status": "bogus"})).status_code == 422
    summary = (await client.get("/api/admin/creator-campaigns", headers=ADMIN)).json()
    assert [(c["slug"], c["name"], c["members"], c["videos"]) for c in summary] == [("lancastarmoon", "Vibe to the Moon", 1, 1)]
    mid = data["members"][0]["id"]
    assert (await client.delete(f"/api/admin/creator-campaigns/members/{mid}", headers=ADMIN)).status_code == 200
    data = (await client.get("/api/admin/creator-campaigns/lancastarmoon", headers=ADMIN)).json()
    assert data["members"] == [] and data["videos"] == []


async def test_join_is_throttled_per_address(client):
    for i in range(12):
        await client.post("/api/public/campaigns/lancastarmoon/join",
                          json={**JOIN, "email": f"c{i}@example.com"})
    r = await client.post("/api/public/campaigns/lancastarmoon/join", json={**JOIN, "email": "late@example.com"})
    assert r.status_code == 429


# ---------------------------------------------------------------- campaigns

def _png() -> bytes:
    from io import BytesIO
    from PIL import Image
    b = BytesIO()
    Image.new("RGB", (40, 60), (200, 180, 20)).save(b, "PNG")
    return b.getvalue()


NEW = {"slug": "test-artist", "name": "Test Drop", "artist": "Test Artist", "description": "A test.",
       "artist_handle": "@testartist", "sound": "Track One", "pay_per_10k": "150"}


async def _create(client, **over):
    return await client.post("/api/admin/creator-campaigns", headers=ADMIN,
                             data={**NEW, **over}, files={"cover": ("c.png", _png(), "image/png")})


async def test_the_seed_campaign_is_listed_publicly(client):
    r = await client.get("/api/public/campaigns")
    assert [c["slug"] for c in r.json()] == ["lancastarmoon"]
    c = (await client.get("/api/public/campaigns/lancastarmoon")).json()
    assert c["status"] == "active" and c["cover_url"].endswith("cover.jpg") and "members" not in c


async def test_admin_creates_a_campaign_with_a_cover(client):
    import shutil
    try:
        r = await _create(client)
        assert r.status_code == 200, r.text
        c = r.json()
        assert c["artist_handle"] == "testartist" and c["pay_per_10k"] == 150 and c["status"] == "active"
        assert c["cover_url"].startswith("/api/files/uploads/creator-campaigns/test-artist/cover-")
        assert (cc.MEDIA_DIR / "test-artist").is_dir()
        listed = [x["slug"] for x in (await client.get("/api/public/campaigns")).json()]
        assert set(listed) == {"lancastarmoon", "test-artist"}
        # the same address twice is refused
        assert (await _create(client)).status_code == 409
    finally:
        shutil.rmtree(cc.MEDIA_DIR / "test-artist", ignore_errors=True)


@pytest.mark.parametrize("over, code", [
    ({"slug": "Bad Slug"}, 422), ({"slug": "videos"}, 422), ({"name": ""}, 422), ({"pay_per_10k": "0"}, 422),
])
async def test_create_rejects_bad_fields(client, over, code):
    assert (await _create(client, **over)).status_code == code


async def test_create_needs_a_cover_and_an_admin(client):
    r = await client.post("/api/admin/creator-campaigns", headers=ADMIN, data=NEW)
    assert r.status_code == 422
    r = await client.post("/api/admin/creator-campaigns", data=NEW, files={"cover": ("c.png", _png(), "image/png")})
    assert r.status_code == 403
    r = await client.post("/api/admin/creator-campaigns", headers=ADMIN, data=NEW,
                          files={"cover": ("c.png", b"not an image", "image/png")})
    assert r.status_code == 422


async def test_paused_and_ended_campaigns_take_nothing(client):
    await client.post("/api/public/campaigns/lancastarmoon/join", json=JOIN)
    sub = {"tiktok_handle": "moonlit.edits", "email": "creator@example.com", "urls": [VIDEO]}

    r = await client.post("/api/admin/creator-campaigns/lancastarmoon/status", headers=ADMIN, json={"status": "paused"})
    assert r.json()["status"] == "paused"
    assert (await client.post("/api/public/campaigns/lancastarmoon/join", json={**JOIN, "email": "b@example.com"})).status_code == 423
    assert (await client.post("/api/public/campaigns/lancastarmoon/videos", json=sub)).status_code == 423

    r = await client.post("/api/admin/creator-campaigns/lancastarmoon/status", headers=ADMIN, json={"status": "ended"})
    assert r.json()["status"] == "ended" and r.json()["ended_at"]
    assert (await client.post("/api/public/campaigns/lancastarmoon/videos", json=sub)).status_code == 410

    r = await client.post("/api/admin/creator-campaigns/lancastarmoon/status", headers=ADMIN, json={"status": "active"})
    assert r.json()["ended_at"] is None
    assert (await client.post("/api/public/campaigns/lancastarmoon/videos", json=sub)).json()["added"] == 1
    assert (await client.post("/api/admin/creator-campaigns/lancastarmoon/status", headers=ADMIN,
                              json={"status": "gone"})).status_code == 422


async def test_admin_edits_a_campaign(client):
    r = await client.put("/api/admin/creator-campaigns/lancastarmoon", headers=ADMIN,
                         data={"name": "Vibe to the Moon II", "artist": "Lancastarmoon", "pay_per_10k": "120"})
    assert r.status_code == 200, r.text
    c = r.json()
    assert c["name"] == "Vibe to the Moon II" and c["pay_per_10k"] == 120
    # the shipped media is untouched when no new file is sent
    assert c["cover_url"] == "/campaigns/lancastarmoon/cover.jpg"
    assert c["hero_video_url"] == "/campaigns/lancastarmoon/hero-720.mp4"
