"""Tenant-scoped overview of conversations and ticket response times."""

from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import Field, WithJsonSchema
from sqlalchemy import text
from sqlalchemy.orm import Session

from ips.core.db import get_session
from ips.core.ports import TenantContext
from ips.platform.auth import require_role
from ips.platform.widget_api import Strict, errors
from ips.tickets.sla import get_policy, sla_breaches

router = APIRouter(prefix="/api/v1/analytics", tags=["B"], responses=errors)
admin = require_role("admin")


class Overview(Strict):
    conversations: int = Field(ge=0)
    tickets: int = Field(ge=0)
    ai_confirmed: int = Field(ge=0)
    unconfirmed: int = Field(ge=0)
    handoffs: int = Field(ge=0)
    first_response_seconds_avg: float | None
    resolution_seconds_avg: float | None


@router.get("/overview", operation_id="getOverview")
def get_overview(
    request: Request,
    ctx: Annotated[TenantContext, Depends(admin)],
    db: Annotated[Session, Depends(get_session)],
    widget_id: Annotated[UUID | None, WithJsonSchema({"type": "string", "format": "uuid"})] = None,
) -> Overview:
    params = {"tenant": ctx.tenant_id, "widget": widget_id}
    if (
        widget_id is not None
        and db.execute(
            text("SELECT id FROM widgets WHERE id=:widget AND tenant_id=:tenant"), params
        ).first()
        is None
    ):
        raise HTTPException(404, "Widget unavailable")
    service = getattr(request.app.state.ports, "conversations", None)
    if service is None:
        raise HTTPException(503, "Conversation service unavailable")
    counts = service.metrics(db, ctx, widget_id)
    tickets = (
        db.execute(
            text("""SELECT count(*) AS tickets,
            avg(extract(epoch FROM t.first_staff_reply_at - t.created_at)) AS first_response_seconds_avg,
            avg(extract(epoch FROM t.resolved_at - t.created_at)) AS resolution_seconds_avg
        FROM tickets t
        JOIN conversations c ON c.tenant_id=t.tenant_id AND c.id=t.conversation_id
        WHERE t.tenant_id=:tenant AND (CAST(:widget AS uuid) IS NULL OR c.widget_id=:widget)"""),
            params,
        )
        .mappings()
        .one()
    )
    return Overview(**counts.model_dump(), **tickets)


class SLAOverview(Strict):
    breached: int = Field(ge=0)
    compliant: int = Field(ge=0)
    open: int = Field(ge=0)


@router.get("/sla", operation_id="getSLAOverview")
def get_sla_overview(
    ctx: Annotated[TenantContext, Depends(admin)],
    db: Annotated[Session, Depends(get_session)],
) -> SLAOverview:
    policy = get_policy(db, ctx.tenant_id)
    now = datetime.now(UTC)
    rows = db.execute(
        text("""SELECT status, priority, created_at, first_staff_reply_at, resolved_at, closed_at
            FROM tickets WHERE tenant_id=:tenant"""),
        {"tenant": ctx.tenant_id},
        execution_options={"yield_per": 500},
    )
    opened = breached = compliant = 0
    for row in rows:
        is_open = row.status not in {"resolved", "closed"}
        finished_at = row.resolved_at or row.closed_at
        missed = any(
            sla_breaches(
                policy,
                created_at=row.created_at,
                first_response_at=row.first_staff_reply_at or finished_at,
                resolved_at=finished_at,
                urgent=row.priority == "urgent",
                now=now,
            )
        )
        opened += is_open
        breached += missed
        compliant += not is_open and not missed
    return SLAOverview(open=opened, breached=breached, compliant=compliant)
