"""Platform limits share the organization settings read by quota enforcement."""

from uuid import UUID

from fastapi import HTTPException
from pydantic import Field
from sqlalchemy import text
from sqlalchemy.orm import Session

from ips.platform.settings import DEFAULTS
from ips.platform.widget_api import Strict

DEFAULT_MAX_KNOWLEDGE_BYTES = 10 * 1024 * 1024


class PlanLimits(Strict):
    max_staff: int = Field(ge=1, strict=True)
    max_widgets: int = Field(ge=1, strict=True)
    max_knowledge_bytes: int = Field(ge=1, strict=True)
    ai_daily_limit: int = Field(ge=0, strict=True)


def get_plan(db: Session, tenant_id: UUID) -> PlanLimits:
    settings = db.execute(
        text("SELECT settings FROM organizations WHERE id=:tenant"), {"tenant": tenant_id}
    ).scalar_one_or_none()
    if settings is None:
        raise HTTPException(404, "Organization unavailable")
    defaults = {**DEFAULTS, "max_knowledge_bytes": DEFAULT_MAX_KNOWLEDGE_BYTES}
    return PlanLimits.model_validate(
        {key: settings.get(key, defaults[key]) for key in PlanLimits.model_fields}
    )


def update_plan(db: Session, tenant_id: UUID, limits: PlanLimits) -> None:
    # UPDATE acquires the same organization row lock as staff/widget/AI quota checks.
    updated = db.execute(
        text("""UPDATE organizations SET settings=settings || CAST(:limits AS jsonb)
            WHERE id=:tenant RETURNING id"""),
        {"tenant": tenant_id, "limits": limits.model_dump_json()},
    ).scalar_one_or_none()
    if updated is None:
        raise HTTPException(404, "Organization unavailable")
