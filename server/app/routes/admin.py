import math
from typing import Annotated

from fastapi import APIRouter, Body, Depends, Query, Request
from starlette.responses import Response

from ..cache import RateLimit
from ..config import settings
from ..errors import forbidden, unauthorized
from ..http import client_ip, limited, ok
from ..moderation import automatic
from ..schemas import (
    Ad,
    AdminFakesQuery,
    AdminMessagesQuery,
    AdminReportsQuery,
    AdSettings,
    AnalyticsQuery,
    AuditQuery,
    FakeDecision,
    FakeReportsQuery,
    Id,
    Login,
    MessageStatusChange,
    ModerationSettings,
    Password,
    ReportUpdate,
    TwoStepDisable,
    TwoStepEnable,
)
from ..security import keyed_hash
from ..services import admin as service
from ..services import admin_auth, ads, two_step
from ..services.audit import audit, list_audit
from ..services.messages import recheck_waiting

router = APIRouter(prefix="/api/admin")

COOKIE = "relief_admin"
_COOKIE_OPTIONS = {"path": "/api/admin", "httponly": True, "samesite": "strict"}
# Per address, and per account so that a distributed guess at one account is slowed as well.
_per_login_address = Depends(limited("login", 10, 900))
_per_account = RateLimit("login:account", 15, 900)
_per_admin_address = limited("admin", 300, 60)


async def _signed_in(request: Request) -> admin_auth.Admin:
    await _per_admin_address(request)
    found = await admin_auth.resolve_session(request.cookies.get(COOKIE))
    if not found:
        raise unauthorized()
    return found


Admin = Annotated[admin_auth.Admin, Depends(_signed_in)]


async def _full(admin: Admin) -> admin_auth.Admin:
    if not admin.is_full:
        raise forbidden()
    return admin


# Advertising and the audit trail are for full administrators, not moderators.
FullAdmin = Annotated[admin_auth.Admin, Depends(_full)]


def _paged(items: list, total: int, page: int, limit: int):
    return ok(items, meta={"page": page, "limit": limit, "total": total, "pages": max(1, math.ceil(total / limit))})


@router.post("/auth/login", dependencies=[_per_login_address])
async def login(body: Login):
    await _per_account.consume(keyed_hash("login", body.email))
    token, admin = await admin_auth.login(body.email, body.password, body.code)
    await audit(admin, "auth.login")
    response = ok(admin.public())
    max_age = settings.admin_session_hours * 3600
    response.set_cookie(COOKIE, token, max_age=max_age, secure=settings.secure_cookies, **_COOKIE_OPTIONS)
    return response


@router.post("/auth/logout")
async def logout(request: Request, admin: Admin):
    await admin_auth.logout(request.cookies[COOKIE])
    await audit(admin, "auth.logout")
    response = Response(status_code=204)
    response.delete_cookie(COOKIE, secure=settings.secure_cookies, **_COOKIE_OPTIONS)
    return response


@router.get("/auth/me")
async def me(admin: Admin):
    return ok(admin.public())


@router.post("/auth/two-step/setup")
async def begin_two_step(admin: Admin, body: Password):
    return ok(await two_step.begin(admin.id, body.password))


@router.post("/auth/two-step/enable")
async def enable_two_step(request: Request, admin: Admin, body: TwoStepEnable):
    codes = await two_step.enable(admin.id, body.code, admin_auth.session_hash(request.cookies[COOKIE]))
    await audit(admin, "auth.two_step_on")
    return ok({"recoveryCodes": codes})


@router.post("/auth/two-step/disable")
async def disable_two_step(admin: Admin, body: TwoStepDisable):
    await two_step.disable(admin.id, body.password, body.code)
    await audit(admin, "auth.two_step_off")
    return Response(status_code=204)


@router.get("/network")
async def network(request: Request, _: FullAdmin):
    """For choosing TRUST_PROXY: `address` must be your own public IP. See docs/DEPLOYMENT.md."""
    forwarded = request.headers.get("x-forwarded-for")
    return ok({"address": client_ip(request), "forwardedFor": forwarded, "trustProxy": settings.trust_proxy})


@router.get("/dashboard")
async def dashboard(_: Admin):
    return ok(await service.get_dashboard())


@router.get("/analytics")
async def analytics(_: Admin, query: Annotated[AnalyticsQuery, Query()]):
    return ok(await service.get_analytics(query.days))


@router.get("/moderation")
async def moderation_settings(_: Admin):
    return ok({"unclear": await automatic.get_unclear(), "provider": settings.moderation_provider})


@router.patch("/moderation")
async def update_moderation_settings(admin: FullAdmin, body: ModerationSettings):
    await automatic.set_unclear(body.unclear)
    await audit(admin, "moderation.settings", None, body.model_dump())
    # What already waits is settled the same way, within a minute or so.
    rechecking = 0 if body.unclear == automatic.WAIT else await recheck_waiting()
    return ok({"unclear": body.unclear, "provider": settings.moderation_provider, "rechecking": rechecking})


@router.get("/messages")
async def list_messages(_: Admin, query: Annotated[AdminMessagesQuery, Query()]):
    return _paged(*await service.list_messages(query), query.page, query.limit)


@router.get("/messages/{message_id}/photo")
async def message_photo(_: Admin, message_id: Id):
    return Response(await service.get_photo(message_id), media_type="image/webp")


@router.patch("/messages/{message_id}/status")
async def update_message_status(admin: Admin, message_id: Id, body: MessageStatusChange):
    message = await service.set_message_status(message_id, body.status, admin, body.note)
    await audit(admin, "message.status", ("message", message_id), body.model_dump(exclude_none=True))
    return ok(message)


@router.get("/reports")
async def list_reports(_: Admin, query: Annotated[AdminReportsQuery, Query()]):
    return _paged(*await service.list_reports(query), query.page, query.limit)


@router.patch("/reports/{report_id}")
async def update_report(admin: Admin, report_id: Id, body: ReportUpdate):
    result = await service.update_report(report_id, body.status, body.message_status, admin)
    details = body.model_dump(by_alias=True, exclude_none=True)
    await audit(admin, "report.update", ("report", report_id), details)
    return ok(result)


@router.get("/fakes")
async def list_fakes(_: Admin, query: Annotated[AdminFakesQuery, Query()]):
    return _paged(*await service.list_fakes(query), query.page, query.limit)


@router.patch("/fakes/{profile_id}")
async def set_fake_banned(admin: Admin, profile_id: Id, body: FakeDecision):
    result = await service.set_fake_banned(profile_id, body.ban, admin)
    await audit(admin, "fake.ban" if body.ban else "fake.allow", ("fake", profile_id))
    return ok(result)


@router.get("/fakes/reports")
async def list_fake_reports(_: Admin, query: Annotated[FakeReportsQuery, Query()]):
    return _paged(*await service.list_fake_reports(query), query.page, query.limit)


@router.patch("/fakes/reports/{report_id}")
async def decide_fake(admin: Admin, report_id: Id, body: FakeDecision):
    result = await service.decide_fake(report_id, body.ban, admin)
    await audit(admin, "fake.ban" if body.ban else "fake.keep", ("report", report_id))
    return ok(result)


@router.get("/ads")
async def list_ads(_: FullAdmin):
    items, options = await ads.list_ads()
    return ok(items, meta={"settings": options})


@router.post("/ads")
async def create_ad(admin: FullAdmin, body: Ad):
    ad = await ads.create_ad(body)
    await audit(admin, "ad.create", ("ad", ad["id"]), {"title": ad["title"]})
    return ok(ad, 201)


@router.patch("/ads/settings")
async def update_ad_settings(admin: FullAdmin, body: AdSettings):
    saved = await ads.update_settings(body)
    await audit(admin, "ad.settings", ("settings", "ads"), saved)
    return ok(saved)


@router.patch("/ads/{ad_id}")
async def update_ad(admin: FullAdmin, ad_id: Id, changes: Annotated[dict, Body()]):
    """Only the fields sent are changed. update_ad() checks the result against the Ad rules."""
    ad = await ads.update_ad(ad_id, changes)
    await audit(admin, "ad.update", ("ad", ad_id), {"fields": list(changes)})
    return ok(ad)


@router.delete("/ads/{ad_id}")
async def delete_ad(admin: FullAdmin, ad_id: Id):
    ad = await ads.delete_ad(ad_id)
    await audit(admin, "ad.delete", ("ad", ad_id), {"title": ad["title"]})
    return Response(status_code=204)


@router.get("/audit-logs")
async def audit_logs(_: FullAdmin, query: Annotated[AuditQuery, Query()]):
    return _paged(*await list_audit(query.page, query.limit), query.page, query.limit)
