"""Organization aggregates and plan administration for platform sessions."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import Field
from sqlalchemy import text
from sqlalchemy.orm import Session

from ips.core.db import get_session
from ips.platform.audit import record
from ips.platform.auth import get_staff_session, require_csrf
from ips.platform.members import Cursor, cursor_value
from ips.platform.plans import PlanLimits, get_plan, update_plan
from ips.platform.schemas import PlatformSession, TenantStaffSession
from ips.platform.settings import errors
from ips.platform.widget_api import Strict

router = APIRouter(prefix="/api/v1/platform/organizations", tags=["B"], responses=errors)


def require_platform(
    session: Annotated[PlatformSession | TenantStaffSession, Depends(get_staff_session)],
) -> PlatformSession:
    if not isinstance(session, PlatformSession):
        raise HTTPException(403, "Platform session required")
    return session


class PlatformOrganization(Strict):
    id: UUID
    name: str
    member_count: int = Field(ge=0)
    widget_count: int = Field(ge=0)
    ai_requests_today: int = Field(ge=0)


class PlatformOrganizationPage(Strict):
    items: list[PlatformOrganization]
    next_cursor: str | None


@router.get("", operation_id="listPlatformOrganizations")
def list_organizations(
    session: Annotated[PlatformSession, Depends(require_platform)],
    db: Annotated[Session, Depends(get_session)],
    limit: Annotated[int, Query(ge=1, le=100)] = 30,
    cursor: Cursor = None,
) -> PlatformOrganizationPage:
    rows = (
        db.execute(
            text("""SELECT o.id, o.name,
            (SELECT count(*) FROM memberships m WHERE m.tenant_id=o.id) AS member_count,
            (SELECT count(*) FROM widgets w WHERE w.tenant_id=o.id) AS widget_count,
            (SELECT count(*) FROM usage_reservations u WHERE u.tenant_id=o.id
                AND u.usage_day=(now() AT TIME ZONE 'UTC')::date
                AND u.state='succeeded') AS ai_requests_today
        FROM organizations o WHERE o.id>:after ORDER BY o.id LIMIT :limit"""),
            {"after": cursor_value(cursor), "limit": limit + 1},
        )
        .mappings()
        .all()
    )
    return PlatformOrganizationPage(
        items=[PlatformOrganization.model_validate(row) for row in rows[:limit]],
        next_cursor=str(rows[limit - 1]["id"]) if len(rows) > limit else None,
    )


@router.get("/{organization_id}/limits", operation_id="getPlanLimits")
def get_plan_limits(
    organization_id: UUID,
    session: Annotated[PlatformSession, Depends(require_platform)],
    db: Annotated[Session, Depends(get_session)],
) -> PlanLimits:
    return get_plan(db, organization_id)


@router.put(
    "/{organization_id}/limits",
    operation_id="updatePlanLimits",
    dependencies=[Depends(require_csrf)],
)
def update_plan_limits(
    organization_id: UUID,
    body: PlanLimits,
    session: Annotated[PlatformSession, Depends(require_platform)],
    db: Annotated[Session, Depends(get_session)],
) -> PlanLimits:
    update_plan(db, organization_id, body)
    record(db, organization_id, session.user_id, "platform.limits.update", organization_id)
    db.commit()
    return body
