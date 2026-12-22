"""Boot data for the UI (/meta), business settings and pick lists.

/meta returns typed settings, active lookups by type, active bricks/blocks/pavers, mortar types and the price book
in one call; the Settings screen edits brisk.app_settings and brisk.lookups.
"""
from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.api.deps import SettingsWriter, User
from app.core import db
from app.core.errors import BadRequest, NotFound
from app.services import audit, catalog

router = APIRouter(tags=["meta"])


@router.get("/meta")
def meta(_: User) -> dict:
    """Settings, pick lists, catalog, mortar types and price book for the whole UI."""
    context = catalog.load_context()
    return {"settings": context.settings, "lookups": context.lookups, "unit_types": list(context.unit_types.values()),
            "mortar_types": list(context.mortar_types.values()), "concrete_grades": list(context.concrete_grades.values()),
            "materials": list(context.materials.values())}


# ---------------------------------------------------------------- settings
class SettingsIn(BaseModel):
    """Settings to change: key -> new value as text."""
    values: dict[str, str | None]


@router.get("/settings")
def list_settings(_: SettingsWriter) -> list[dict]:
    """Every business setting with its label, type and options, in screen order."""
    return db.query("SELECT setting_key, setting_value, category, label, data_type, options, description, sort_order "
                    "FROM brisk.app_settings ORDER BY category, sort_order, label")


@router.put("/settings")
def update_settings(body: SettingsIn, user: SettingsWriter) -> dict:
    """Change setting values (only existing keys; numbers are validated)."""
    known = {row["setting_key"]: row for row in db.query("SELECT setting_key, data_type, options FROM brisk.app_settings")}
    updated = 0
    with db.connection() as conn:
        for key, value in body.values.items():
            setting = known.get(key)
            if not setting:
                raise BadRequest(f"Unknown setting {key}")
            if setting["data_type"] == "number" and value not in (None, ""):
                try:
                    float(value)
                except ValueError:
                    raise BadRequest(f"{key} must be a number")
            allowed = [option.split("|")[0].strip() for option in (setting["options"] or "").split(",") if option.strip()]
            if setting["data_type"] == "select" and allowed and value not in allowed:
                raise BadRequest(f"{key} must be one of {', '.join(allowed)}")
            updated += db.execute("UPDATE brisk.app_settings SET setting_value = ?, updated_at = SYSUTCDATETIME() WHERE setting_key = ?",
                                  (value, key), conn)
        audit.log_action("settings_updated", user_id=user.id, entity="settings", detail={"keys": list(body.values)}, conn=conn)
    catalog.invalidate()
    return {"updated": updated}


# ---------------------------------------------------------------- lookups
class LookupIn(BaseModel):
    """Create/update pick-list entry body."""
    lookup_type: str = Field(min_length=1, max_length=60)
    code: str = Field(min_length=1, max_length=100)
    name: str = Field(min_length=1, max_length=200)
    value_number: float | None = None
    color: str | None = None
    sort_order: int = 0
    is_active: bool = True


LOOKUP_COLUMNS = "id, lookup_type, code, name, value_number, color, sort_order, is_active"


@router.get("/lookups")
def list_lookups(_: User) -> list[dict]:
    """Every pick-list entry, active or not."""
    return db.query(f"SELECT {LOOKUP_COLUMNS} FROM brisk.lookups ORDER BY lookup_type, sort_order, name")


@router.post("/lookups")
def create_lookup(body: LookupIn, user: SettingsWriter) -> dict:
    """Add a pick-list entry (code unique within its type)."""
    if db.scalar("SELECT 1 FROM brisk.lookups WHERE lookup_type = ? AND code = ?", (body.lookup_type, body.code)):
        raise BadRequest("That code already exists in this list")
    new_id = db.insert(f"INSERT INTO brisk.lookups (lookup_type, code, name, value_number, color, sort_order, is_active) "
                       "VALUES (?,?,?,?,?,?,?) RETURNING id", (body.lookup_type, body.code, body.name, body.value_number, body.color, body.sort_order, body.is_active))
    audit.log_action("lookup_created", user_id=user.id, entity="lookup", entity_id=new_id)
    catalog.invalidate()
    return db.query_one(f"SELECT {LOOKUP_COLUMNS} FROM brisk.lookups WHERE id = ?", (new_id,))


@router.put("/lookups/{lookup_id}")
def update_lookup(lookup_id: int, body: LookupIn, user: SettingsWriter) -> dict:
    """Edit a pick-list entry; the type and code stay fixed because saved records refer to them."""
    if not db.execute("UPDATE brisk.lookups SET name = ?, value_number = ?, color = ?, sort_order = ?, is_active = ? WHERE id = ?",
                      (body.name, body.value_number, body.color, body.sort_order, body.is_active, lookup_id)):
        raise NotFound("Pick-list entry")
    audit.log_action("lookup_updated", user_id=user.id, entity="lookup", entity_id=lookup_id)
    catalog.invalidate()
    return db.query_one(f"SELECT {LOOKUP_COLUMNS} FROM brisk.lookups WHERE id = ?", (lookup_id,))
