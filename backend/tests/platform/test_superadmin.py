from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import UUID, uuid4

from fastapi.testclient import TestClient
from sqlalchemy import text

from ips.core.config import Settings
from ips.main import create_app
from ips.platform.auth import COOKIE, create_session, csrf_for
from ips.platform.notifications import invitation_token

ORIGIN = {"Origin": "http://localhost:5173"}
ORGANIZATIONS = "/api/v1/platform/organizations"
INCIDENTS = "/api/v1/incidents"
LIMITS = {"max_staff": 2, "max_widgets": 1, "max_knowledge_bytes": 1000, "ai_daily_limit": 0}


def register(client):
    response = client.post(
        "/api/v1/auth/register",
        headers=ORIGIN,
        json={
            "organization_name": "Test organization",
            "email": f"{uuid4()}@example.org",
            "password": "test-password-for-platform",
        },
    )
    assert response.status_code == 201, response.text
    data = response.json()
    return UUID(data["tenant_id"]), {**ORIGIN, "X-CSRF-Token": data["csrf_token"]}


def sign_in_platform(app, client):
    user = uuid4()
    with app.state.engine.begin() as conn:
        conn.execute(
            text("""INSERT INTO users (id, normalized_email, password_hash, is_superadmin)
            VALUES (:id, :email, 'unused', true)"""),
            {"id": user, "email": f"{user}@example.org"},
        )
        token = create_session(conn, user, None)
    client.cookies.set(COOKIE, token)
    return {**ORIGIN, "X-CSRF-Token": csrf_for(token, app.state.settings.session_secret)}


def seed_tickets(app, tenant):
    widget, customer, category = uuid4(), uuid4(), uuid4()
    params = {"tenant": tenant, "widget": widget, "customer": customer, "category": category}
    with app.state.engine.begin() as conn:
        conn.execute(
            text("""INSERT INTO widgets (id, tenant_id, name, public_key, color, greeting, allowed_origins)
            VALUES (:widget, :tenant, 'Test', :key, '#000000', 'Hello', '{}')"""),
            {**params, "key": str(widget)},
        )
        conn.execute(
            text("INSERT INTO customers (id, tenant_id) VALUES (:customer, :tenant)"), params
        )
        conn.execute(
            text(
                "INSERT INTO categories (id, tenant_id, name) VALUES (:category, :tenant, 'Test')"
            ),
            params,
        )
        for status in ("new", "resolved", "resolved"):
            conversation = uuid4()
            ticket = {**params, "conversation": conversation, "id": uuid4(), "status": status}
            conn.execute(
                text("""INSERT INTO conversations (id, tenant_id, widget_id, customer_id)
                VALUES (:conversation, :tenant, :widget, :customer)"""),
                ticket,
            )
            conn.execute(
                text("""INSERT INTO tickets (id, tenant_id, conversation_id, category_id, status,
                    priority, created_at, first_staff_reply_at, resolved_at)
                SELECT :id, :tenant, :conversation, :category, CAST(:status AS text), 'urgent', window_start,
                    CASE WHEN :status='resolved' THEN window_start + interval '1 minute' END,
                    CASE WHEN :status='resolved' THEN window_start + interval '2 minutes' END
                FROM (SELECT date_trunc('day', now(), 'UTC') AS window_start) AS bounds"""),
                ticket,
            )
        conn.execute(
            text("""INSERT INTO messages (id, tenant_id, conversation_id, seq, kind, text)
            VALUES (:message, :tenant, :conversation, 1, 'customer', 'Private test message')"""),
            {**ticket, "message": uuid4()},
        )


def test_platform_aggregates_and_plan_limits_are_platform_only():
    app = create_app(Settings())
    with TestClient(app) as platform, TestClient(app) as admin:
        tenant, _ = register(admin)
        seed_tickets(app, tenant)
        platform_headers = sign_in_platform(app, platform)
        limits_url = f"{ORGANIZATIONS}/{tenant}/limits"
        with app.state.engine.begin() as conn:
            conn.execute(
                text("""INSERT INTO usage_reservations
                    (id, tenant_id, run_id, usage_day, state, expires_at)
                VALUES (:id, :tenant, :run, (now() AT TIME ZONE 'UTC')::date,
                    'succeeded', now())"""),
                {"id": uuid4(), "tenant": tenant, "run": uuid4()},
            )

        page = platform.get(
            ORGANIZATIONS, params={"cursor": str(UUID(int=tenant.int - 1)), "limit": 1}
        )
        assert page.status_code == 200, page.text
        assert page.json()["items"] == [
            {
                "id": str(tenant),
                "name": "Test organization",
                "member_count": 1,
                "widget_count": 1,
                "ai_requests_today": 1,
            }
        ]
        assert "Private test message" not in page.text
        assert platform.get("/api/v1/tickets").status_code == 403
        assert platform.get(ORGANIZATIONS, params={"cursor": "invalid"}).status_code == 422
        assert admin.get(ORGANIZATIONS).status_code == 403
        assert admin.get(limits_url).status_code == 403
        other, admin_headers = register(admin)
        assert other != tenant
        assert admin.put(limits_url, headers=admin_headers, json=LIMITS).status_code == 403
        assert platform.get(limits_url).json()["max_knowledge_bytes"] == 10 * 1024 * 1024
        wrong = {**platform_headers, "X-CSRF-Token": "invalid"}
        assert platform.put(limits_url, headers=wrong, json=LIMITS).status_code == 403
        for invalid in (False, 0, "1"):
            assert (
                platform.put(
                    limits_url, headers=platform_headers, json={**LIMITS, "max_widgets": invalid}
                ).status_code
                == 422
            )
        assert platform.put(limits_url, headers=platform_headers, json=LIMITS).json() == LIMITS
        assert platform.get(limits_url).json() == LIMITS
        assert platform.get(f"{ORGANIZATIONS}/{uuid4()}/limits").status_code == 404


def test_platform_limits_are_enforced_for_simultaneous_creates():
    app = create_app(Settings())
    with TestClient(app) as platform, TestClient(app) as admin:
        tenant, admin_headers = register(admin)
        platform_headers = sign_in_platform(app, platform)
        assert (
            platform.put(
                f"{ORGANIZATIONS}/{tenant}/limits", headers=platform_headers, json=LIMITS
            ).status_code
            == 200
        )

        def concurrent_requests(operation, bodies):
            start = Barrier(2, timeout=5)

            def send(body):
                start.wait()
                return operation(body).status_code

            with ThreadPoolExecutor(max_workers=2) as pool:
                return sorted(pool.map(send, bodies))

        widget = {
            "name": "Test",
            "color": "#000000",
            "greeting": "Hello",
            "allowed_origins": [],
            "section_ids": [],
        }
        assert concurrent_requests(
            lambda body: admin.post("/api/v1/widgets", headers=admin_headers, json=body),
            [widget, widget],
        ) == [201, 429]

        invites = []
        for _ in range(2):
            invite = admin.post(
                "/api/v1/members/invitations",
                headers=admin_headers,
                json={"email": f"{uuid4()}@example.org", "role": "specialist"},
            )
            assert invite.status_code == 201, invite.text
            token = invitation_token(
                app.state.settings.session_secret, UUID(invite.json()["invitation_id"])
            )
            invites.append({"token": token, "password": "test-password-for-platform"})

        def accept(body):
            with TestClient(app) as invited:
                return invited.post("/api/v1/auth/invitations/accept", headers=ORIGIN, json=body)

        assert concurrent_requests(accept, invites) == [200, 429]
        with app.state.engine.begin() as conn:
            conn.execute(text("DELETE FROM jobs WHERE tenant_id=:tenant"), {"tenant": tenant})


def test_sla_and_incident_decisions_are_tenant_scoped():
    app = create_app(Settings())
    with TestClient(app) as alpha, TestClient(app) as beta, TestClient(app) as platform:
        tenant, headers = register(alpha)
        other, other_headers = register(beta)
        sign_in_platform(app, platform)
        assert beta.get("/api/v1/analytics/sla").json() == {
            "open": 0,
            "compliant": 0,
            "breached": 0,
        }
        seed_tickets(app, tenant)
        seed_tickets(app, other)
        with app.state.engine.begin() as conn:
            conn.execute(
                text("""UPDATE tickets SET created_at=now()-interval '36 hours'
                WHERE tenant_id=:tenant AND status='new'"""),
                {"tenant": tenant},
            )
        assert alpha.get("/api/v1/analytics/sla").json() == {
            "open": 1,
            "compliant": 2,
            "breached": 1,
        }
        assert alpha.get(INCIDENTS).json() == {"items": [], "next_cursor": None}
        assert platform.get(INCIDENTS).status_code == 403

        (candidate,) = beta.get(INCIDENTS).json()["items"]
        assert candidate["state"] == "candidate" and candidate["ticket_count"] == 3
        url = f"{INCIDENTS}/{candidate['id']}"
        assert alpha.put(url, headers=headers, json={"state": "dismissed"}).status_code == 404
        assert beta.put(url, headers=other_headers, json={"state": "confirmed"}).json() == {
            **candidate,
            "state": "confirmed",
        }
        with app.state.engine.begin() as conn:
            conn.execute(
                text(
                    "UPDATE tickets SET created_at=created_at-interval '2 days' WHERE tenant_id=:tenant"
                ),
                {"tenant": other},
            )
        assert beta.get(INCIDENTS).json()["items"] == [{**candidate, "state": "confirmed"}]
