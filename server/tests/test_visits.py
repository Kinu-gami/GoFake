"""Counting visitors, without keeping anything about them."""

from datetime import timedelta

from app.clock import now
from app.database import db

from .conftest import sign_in


async def test_counts_visitors_per_day_and_shows_them_to_admins(visitor):
    for _ in range(3):
        assert (await visitor().post("/api/visit")).status_code == 204
    yesterday = f"{now() - timedelta(days=1):%Y-%m-%d}"
    long_ago = f"{now() - timedelta(days=90):%Y-%m-%d}"
    await db.visits.insert_many([{"_id": yesterday, "visitors": 5}, {"_id": long_ago, "visitors": 100}])
    stored = await db.visits.find_one({"_id": f"{now():%Y-%m-%d}"})
    assert stored == {"_id": f"{now():%Y-%m-%d}", "visitors": 3}  # a number, and nothing about anyone

    admin = await sign_in(visitor())
    data = (await admin.get("/api/admin/dashboard")).json()["data"]
    assert data["visitors"] == {"today": 3, "week": 8, "month": 8, "total": 108}
    assert [row["visitors"] for row in data["daily"][-2:]] == [5, 3]
