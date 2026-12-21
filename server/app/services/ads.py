from bson import ObjectId
from pydantic import ValidationError
from pymongo import ReturnDocument

from ..cache import store
from ..clock import now
from ..constants import AD_PLACEMENTS
from ..database import db
from ..errors import bad_request, describe_errors, not_found
from ..schemas import Ad, AdSettings

_KEY = "ads:public"
_CACHE_SECONDS = 60
_DEFAULTS = {"feedEnabled": True, "bannerEnabled": True, "sidebarEnabled": True, "feedFrequency": 6}
_EDITABLE = [field.alias for field in Ad.model_fields.values()]
_MISSING = "That advertisement no longer exists."


def _public(ad: dict) -> dict:
    keys = ("type", "title", "description", "imageUrl", "destinationUrl", "adsenseSlot")
    return {"id": str(ad["_id"]), **{key: ad.get(key) for key in keys}}


def _admin(ad: dict) -> dict:
    keys = ("placement", "active", "startDate", "endDate", "createdAt")
    return {**_public(ad), **{key: ad.get(key) for key in keys}}


async def get_settings() -> dict:
    saved = await db.ad_settings.find_one({"_id": "settings"}) or {}
    return {key: saved.get(key, default) for key, default in _DEFAULTS.items()}


async def _load_public() -> dict:
    current = now()
    options = await get_settings()
    query = {
        "active": True,
        "$and": [
            {"$or": [{"startDate": None}, {"startDate": {"$lte": current}}]},
            {"$or": [{"endDate": None}, {"endDate": {"$gt": current}}]},
        ],
    }
    ads = await db.ads.find(query).sort("createdAt", -1).limit(60).to_list()
    return {
        "feedFrequency": options["feedFrequency"],
        "placements": {
            place: [_public(ad) for ad in ads if ad["placement"] == place] if options[f"{place}Enabled"] else []
            for place in AD_PLACEMENTS
        },
    }


async def get_public_ads() -> dict:
    """Ads are chosen by placement and date only. Nothing about the visitor or about any message
    is used, or is available here to be used."""
    return await store.get_or_set(_KEY, _CACHE_SECONDS, _load_public)


async def list_ads() -> tuple[list[dict], dict]:
    ads = await db.ads.find().sort("createdAt", -1).limit(500).to_list()
    return [_admin(ad) for ad in ads], await get_settings()


async def create_ad(body: Ad) -> dict:
    ad = {**body.model_dump(by_alias=True), "createdAt": now(), "updatedAt": now()}
    ad["_id"] = (await db.ads.insert_one(ad)).inserted_id
    await store.delete(_KEY)
    return _admin(ad)


async def update_ad(ad_id: ObjectId, changes: dict) -> dict:
    current = await db.ads.find_one({"_id": ad_id})
    if not current:
        raise not_found(_MISSING)
    # Rules span several fields (an end date after a start date), so check the combined result.
    merged = {**{key: current[key] for key in _EDITABLE if key in current}, **changes}
    try:
        checked = Ad.model_validate(merged)
    except ValidationError as error:
        details = describe_errors(error.errors())
        raise bad_request("VALIDATION_ERROR", details[0]["message"], details) from None
    ad = await db.ads.find_one_and_update(
        {"_id": ad_id},
        {"$set": {**checked.model_dump(by_alias=True), "updatedAt": now()}},
        return_document=ReturnDocument.AFTER,
    )
    if not ad:
        raise not_found(_MISSING)
    await store.delete(_KEY)
    return _admin(ad)


async def delete_ad(ad_id: ObjectId) -> dict:
    ad = await db.ads.find_one_and_delete({"_id": ad_id})
    if not ad:
        raise not_found(_MISSING)
    await store.delete(_KEY)
    return _admin(ad)


async def update_settings(body: AdSettings) -> dict:
    values = body.model_dump(by_alias=True)
    await db.ad_settings.update_one({"_id": "settings"}, {"$set": values}, upsert=True)
    await store.delete(_KEY)
    return values
