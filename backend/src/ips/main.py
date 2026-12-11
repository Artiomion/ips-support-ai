from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import create_engine, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import sessionmaker
from starlette.concurrency import run_in_threadpool

from ips.ai.assistant import router as assistant_router
from ips.conversations.attachments import router as attachments_router
from ips.conversations.complaints import router as complaints_router
from ips.conversations.outcomes import router as outcomes_router
from ips.conversations.router import public_router as conversations_public_router
from ips.conversations.router import staff_router as conversations_staff_router
from ips.core.composition import configured_embeddings, default_ports, demo_ai_runner
from ips.core.config import Settings
from ips.core.errors import install_error_handlers
from ips.core.rate_limit import PostgresRateLimiter, request_category
from ips.core.usage import PostgresUsageBudget
from ips.knowledge.parsers import KnowledgeJobRunner
from ips.knowledge.router import router as knowledge_router
from ips.knowledge.suggestions import router as suggestions_router
from ips.platform.audit import router as audit_router
from ips.platform.email_links import router as email_links_router
from ips.platform.members import router as members_router
from ips.platform.router import router as auth_router
from ips.platform.settings import router as settings_router
from ips.platform.superadmin import router as superadmin_router
from ips.platform.widget_api import public_router, staff_router
from ips.platform.widget_cors import widget_cors
from ips.tickets.analytics import router as analytics_router
from ips.tickets.incidents import router as incidents_router
from ips.tickets.ratings import router as ratings_router
from ips.tickets.router import router as tickets_router
from ips.tickets.router import staff_router as tickets_staff_router
from ips.tickets.sla import router as sla_router


def create_app(settings: Settings | None = None, ports: object = None) -> FastAPI:
    settings = settings or Settings()
    app = FastAPI(title="IPS Support API")
    install_error_handlers(app)
    app.state.ports = ports if ports is not None else default_ports()
    app.state.settings = settings
    app.include_router(audit_router)
    app.include_router(settings_router)
    app.include_router(auth_router)
    app.include_router(superadmin_router)
    app.include_router(members_router)
    app.include_router(staff_router)
    app.include_router(public_router)
    app.include_router(email_links_router)
    app.include_router(tickets_router)
    app.include_router(tickets_staff_router)
    app.include_router(ratings_router)
    app.include_router(analytics_router)
    app.include_router(incidents_router)
    app.include_router(sla_router)
    app.include_router(conversations_public_router)
    app.include_router(conversations_staff_router)
    app.include_router(outcomes_router)
    app.include_router(attachments_router)
    app.include_router(knowledge_router)
    app.include_router(assistant_router)
    app.include_router(suggestions_router)
    app.include_router(complaints_router)
    engine = create_engine(
        settings.database_url, pool_pre_ping=True, connect_args={"connect_timeout": 2}
    )
    app.state.engine = engine
    sessions = sessionmaker(bind=engine)
    app.state.rate_limiter = PostgresRateLimiter(sessions, secret=settings.session_secret)
    app.state.usage_budget = PostgresUsageBudget(sessions)
    if ports is None:
        app.state.ports.usage_budget = app.state.usage_budget

    @app.middleware("http")
    async def limit_public_requests(request: Request, call_next):
        category = request_category(request.method, request.url.path)
        if category:
            try:
                allowed = await run_in_threadpool(
                    app.state.rate_limiter.allow,
                    category,
                    request.client.host if request.client else "unknown",
                )
            except SQLAlchemyError:
                return JSONResponse(
                    status_code=503,
                    content={
                        "error": {
                            "code": "http_503",
                            "message": "Request failed",
                            "request_id": str(uuid4()),
                        }
                    },
                )
            if not allowed:
                return JSONResponse(
                    status_code=429,
                    content={
                        "error": {
                            "code": "http_429",
                            "message": "Request failed",
                            "request_id": str(uuid4()),
                        }
                    },
                )
        return await call_next(request)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=[settings.web_origin],
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "X-CSRF-Token"],
    )
    app.middleware("http")(widget_cors)

    @app.get("/health/live")
    def live() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/health/ready")
    def ready() -> JSONResponse:
        try:
            with engine.connect() as connection:
                connection.execute(text("SELECT 1"))
        except SQLAlchemyError:
            return JSONResponse(status_code=503, content={"status": "unavailable"})
        return JSONResponse(content={"status": "ok"})

    configure_ai_lifespan(app, settings)
    return app


def configure_ai_lifespan(app, settings):
    from contextlib import asynccontextmanager

    @asynccontextmanager
    async def lifespan(app):
        knowledge_runner = KnowledgeJobRunner(app.state.engine, configured_embeddings(settings))
        knowledge_runner.start()
        ai_runner = None
        try:
            if settings.ai_runner_enabled:
                ai_runner = demo_ai_runner(app.state.engine, app.state.ports, settings)
                app.state.ai_runner = ai_runner
                ai_runner.start()
            yield
        finally:
            await run_in_threadpool(knowledge_runner.stop)
            if ai_runner is not None:
                await run_in_threadpool(ai_runner.stop)
            app.state.engine.dispose()

    app.router.lifespan_context = lifespan


app = create_app()
