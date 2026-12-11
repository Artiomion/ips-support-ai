"""Wire the currently implemented domain ports without simulating missing features."""

from types import SimpleNamespace
from uuid import uuid4

from ips.conversations.events import QueuedStaffReplyNotifications
from ips.conversations.outcomes import OutcomeConversationService
from ips.conversations.repository import ConversationRepository
from ips.core.config import Settings
from ips.tickets.service import TicketService


def default_ports():
    conversations = OutcomeConversationService(ConversationRepository())
    tickets = TicketService(conversations)
    conversations.tickets = tickets
    return SimpleNamespace(
        conversations=conversations, tickets=tickets, notifications=QueuedStaffReplyNotifications()
    )


def configured_embeddings(settings: Settings):
    if not settings.ai_embedding_model:
        return None
    from ips.ai.http_provider import OpenAIEmbeddingProvider

    return OpenAIEmbeddingProvider(
        api_key=settings.ai_api_key.get_secret_value(),
        model=settings.ai_embedding_model,
        dimension=settings.ai_embedding_dimension,
        upstream=settings.ai_http_provider,
    )


def demo_ai_runner(engine, ports, settings: Settings | None = None):
    """Compose the configured AI worker and use B06 quota enforcement."""
    from sqlalchemy.orm import sessionmaker

    from ips.ai.fake import FakeLLMProvider
    from ips.ai.http_provider import OpenAIProvider
    from ips.ai.orchestrator import Orchestrator
    from ips.ai.runner import AIRunner
    from ips.core.ports import Reservation
    from ips.knowledge.retrieval import PostgresKnowledgeSearch
    from ips.tickets.locks import lock_handoff_memberships

    class DemoBudget:
        def reserve(self, tenant_id, run_id):
            return Reservation(id=uuid4(), tenant_id=tenant_id, run_id=run_id)

        def settle(self, reservation, usage, failed):
            pass

    settings = settings or Settings()
    provider = (
        OpenAIProvider(
            api_key=settings.ai_api_key.get_secret_value(),
            model=settings.ai_model,
            vision_supported=settings.ai_vision_supported,
            upstream=settings.ai_http_provider,
            max_output_tokens=settings.ai_max_output_tokens,
            reasoning_effort=settings.ai_reasoning_effort,
        )
        if settings.ai_provider == "http"
        else FakeLLMProvider()
    )
    sessions = sessionmaker(engine)
    worker = Orchestrator(
        sessions,
        getattr(ports, "usage_budget", None) or DemoBudget(),
        PostgresKnowledgeSearch(sessions, embedding_provider=configured_embeddings(settings)),
        provider,
        tickets=ports.tickets,
        handoff_guard=lock_handoff_memberships,
        demo=settings.ai_provider == "fake",
    )
    return AIRunner(worker, engine)
