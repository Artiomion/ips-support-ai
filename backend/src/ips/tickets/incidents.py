"""Detect repeated categories and retain a snapshot when an admin reviews them."""

from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import Field
from sqlalchemy import text
from sqlalchemy.orm import Session

from ips.core.db import get_session
from ips.core.ports import TenantContext
from ips.platform.audit import record
from ips.platform.auth import require_csrf
from ips.platform.members import Cursor, cursor_value
from ips.platform.settings import admin, errors
from ips.platform.widget_api import Strict

router = APIRouter(prefix="/api/v1/incidents", tags=["B"], responses=errors)
Decision = Literal["confirmed", "dismissed"]

# A candidate has at least three tickets in the same category on the current UTC day.
# Its ID is stable throughout that window even as the number of tickets changes.
CANDIDATES = """
    SELECT md5(concat_ws('/', t.tenant_id, t.category_id,
               (now() AT TIME ZONE 'UTC')::date))::uuid AS id,
           t.category_id, count(*) AS ticket_count
    FROM tickets t
    WHERE t.tenant_id=:tenant AND t.category_id IS NOT NULL
      AND t.created_at>=date_trunc('day', now(), 'UTC') AND t.created_at<=now()
    GROUP BY t.tenant_id, t.category_id
    HAVING count(*)>=3
"""


class Incident(Strict):
    id: UUID
    category_id: UUID | None
    ticket_count: int = Field(ge=0)
    state: Literal["candidate", "confirmed", "dismissed"]


class IncidentPage(Strict):
    items: list[Incident]
    next_cursor: str | None


class IncidentDecision(Strict):
    state: Decision


@router.get("", operation_id="listIncidentCandidates")
def list_incidents(
    ctx: Annotated[TenantContext, Depends(admin)],
    db: Annotated[Session, Depends(get_session)],
    limit: Annotated[int, Query(ge=1, le=100)] = 30,
    cursor: Cursor = None,
) -> IncidentPage:
    rows = (
        db.execute(
            text(f"""WITH candidates AS ({CANDIDATES})
        SELECT * FROM (
            SELECT id, category_id, ticket_count, state FROM incident_decisions WHERE tenant_id=:tenant
            UNION ALL
            SELECT c.id, c.category_id, c.ticket_count, 'candidate' AS state FROM candidates c
            WHERE NOT EXISTS (
                SELECT 1 FROM incident_decisions d WHERE d.tenant_id=:tenant AND d.id=c.id
            )
        ) AS incidents
        WHERE id>:after ORDER BY id LIMIT :limit"""),
            {"tenant": ctx.tenant_id, "after": cursor_value(cursor), "limit": limit + 1},
        )
        .mappings()
        .all()
    )
    return IncidentPage(
        items=[Incident.model_validate(row) for row in rows[:limit]],
        next_cursor=str(rows[limit - 1]["id"]) if len(rows) > limit else None,
    )


@router.put("/{incident_id}", operation_id="decideIncident", dependencies=[Depends(require_csrf)])
def decide_incident(
    incident_id: UUID,
    body: IncidentDecision,
    ctx: Annotated[TenantContext, Depends(admin)],
    db: Annotated[Session, Depends(get_session)],
) -> Incident:
    row = (
        db.execute(
            text(f"""WITH candidates AS ({CANDIDATES}), reviewable AS (
            SELECT category_id, ticket_count FROM incident_decisions
                WHERE tenant_id=:tenant AND id=:id
            UNION ALL
            SELECT category_id, ticket_count FROM candidates WHERE id=:id
        )
        INSERT INTO incident_decisions (tenant_id, id, category_id, ticket_count, state)
        SELECT :tenant, :id, category_id, ticket_count, :state FROM reviewable LIMIT 1
        ON CONFLICT (tenant_id, id) DO UPDATE SET state=EXCLUDED.state
        RETURNING id, category_id, ticket_count, state"""),
            {"tenant": ctx.tenant_id, "id": incident_id, "state": body.state},
        )
        .mappings()
        .first()
    )
    if row is None:
        raise HTTPException(404, "Incident unavailable")
    result = Incident.model_validate(row)
    record(db, ctx.tenant_id, ctx.user_id, "incident.decide", incident_id)
    db.commit()
    return result
