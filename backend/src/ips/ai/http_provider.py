"""Opt-in OpenAI-compatible adapters with fixed provider endpoints."""

import base64
import json
import math
import os
from itertools import batched
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener

from pydantic import ValidationError

from ips.ai.prompts import INSTRUCTIONS, SECRET_PATTERN, prepare_customer_prompt
from ips.ai.provider import AnswerInput, AnswerResult, Citation, ProviderFailure
from ips.conversations.attachments import AttachmentFailure, validate_image
from ips.knowledge.embeddings import EmbeddingFailure, vector_literal

_BASE_URLS = {"openai": "https://api.openai.com/v1", "openrouter": "https://openrouter.ai/api/v1"}
_ROUTER_POLICY = {"require_parameters": True, "data_collection": "deny"}
_MAX_RESPONSE_BYTES = 1_048_576


def _base_url(upstream, api_key):
    url = _BASE_URLS.get(upstream)
    if not url or not api_key or api_key.startswith("sk-or-") != (upstream == "openrouter"):
        raise ProviderFailure("not_configured")
    return url


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _transport(url, headers, payload, timeout):
    request = Request(url, data=json.dumps(payload).encode("utf-8"), headers=headers, method="POST")
    try:
        with build_opener(_NoRedirect()).open(request, timeout=timeout) as result:
            data = result.read(_MAX_RESPONSE_BYTES + 1)
            if len(data) > _MAX_RESPONSE_BYTES:
                raise ProviderFailure("invalid_response")
            return json.loads(data)
    except HTTPError as exc:
        return exc.code, None
    except (URLError, TimeoutError, OSError):
        raise ProviderFailure("provider_unavailable") from None
    except (UnicodeError, ValueError):
        raise ProviderFailure("invalid_response") from None


class OpenAIProvider:
    def __init__(
        self,
        *,
        api_key: str,
        model: str,
        transport=None,
        vision_supported=False,
        upstream="openai",
        max_output_tokens: int = 700,
        reasoning_effort: str = "",
    ):
        if not api_key or not model:
            raise ProviderFailure("not_configured")
        self._api_key = api_key
        self._model = model
        self._max_output_tokens = max_output_tokens
        self._reasoning_effort = reasoning_effort
        self._upstream = upstream
        self._base_url = _base_url(upstream, api_key)
        self._transport = transport or _transport
        self.supports_vision = vision_supported

    @classmethod
    def from_env(cls):
        if os.environ.get("AI_PROVIDER", "fake") not in {"http", "openai"}:
            raise ProviderFailure("not_configured")
        return cls(
            api_key=os.environ.get("AI_API_KEY", ""),
            model=os.environ.get("AI_MODEL", ""),
            upstream=os.environ.get("AI_HTTP_PROVIDER", "openai"),
        )

    def answer(self, data: AnswerInput, timeout_seconds: float) -> AnswerResult:
        if data.images and not self.supports_vision:
            raise ProviderFailure("vision_not_supported")
        if len(data.images) > 4:
            raise ProviderFailure("invalid_image")
        image_parts = []
        for image in data.images:
            try:
                info = validate_image(image.data)
                if info.mime != image.mime:
                    raise AttachmentFailure("invalid_image")
            except AttachmentFailure:
                raise ProviderFailure("invalid_image") from None
            encoded = base64.b64encode(image.data).decode("ascii")
            image_parts.append(
                {"type": "input_image", "image_url": f"data:{info.mime};base64,{encoded}"}
            )
        prompt, sources = prepare_customer_prompt(data)
        if not sources:
            return AnswerResult(
                text="Не удалось найти ответ. Обратитесь к специалисту.",
                citations=[],
                needs_human=True,
                category=None,
                priority="normal",
                reason="no_public_evidence",
            )
        if not math.isfinite(timeout_seconds) or timeout_seconds <= 0:
            raise ProviderFailure("invalid_timeout")
        body = {
            "model": self._model,
            "store": False,
            "instructions": INSTRUCTIONS,
            "input": (
                [
                    {
                        "role": "user",
                        "content": [{"type": "input_text", "text": prompt}, *image_parts],
                    }
                ]
                if image_parts
                else prompt
            ),
            "max_output_tokens": self._max_output_tokens,
            "text": {
                "format": {
                    "type": "json_schema",
                    "name": "support_answer",
                    "strict": True,
                    "schema": AnswerResult.model_json_schema(),
                }
            },
        }
        if self._reasoning_effort:
            body["reasoning"] = {"effort": self._reasoning_effort}
        if self._upstream == "openrouter":
            body["provider"] = _ROUTER_POLICY.copy()
        headers = {"Content-Type": "application/json", "Authorization": f"Bearer {self._api_key}"}
        try:
            result = self._transport(
                f"{self._base_url}/responses", headers, body, min(timeout_seconds, 20.0)
            )
        except ProviderFailure as exc:
            code = (
                exc.code
                if exc.code in {"provider_unavailable", "invalid_response"}
                else "provider_unavailable"
            )
            raise ProviderFailure(code) from None
        except Exception:  # noqa: BLE001 - redact arbitrary transport errors at the provider boundary.
            raise ProviderFailure("provider_unavailable") from None
        if isinstance(result, tuple):
            raise ProviderFailure("rate_limited" if result[0] == 429 else "provider_unavailable")
        try:
            if result.get("status") != "completed":
                raise ValueError
            contents = [
                part["text"]
                for item in result["output"]
                if item.get("type") == "message"
                for part in item["content"]
                if part.get("type") == "output_text"
            ]
            if len(contents) != 1 or len(contents[0]) > _MAX_RESPONSE_BYTES:
                raise ValueError
            answer = AnswerResult.model_validate_json(contents[0], strict=True)
        except (AttributeError, KeyError, TypeError, ValueError, ValidationError):
            raise ProviderFailure("invalid_response") from None
        allowed = {(str(item["article_id"]), item["revision"]): item for item in sources}
        citations = []
        for citation in answer.citations:
            item = allowed.get((str(citation.article_id), citation.revision))
            if item is not None:
                canonical = Citation.model_validate(
                    {key: item[key] for key in ("article_id", "revision", "title")}
                )
                if canonical not in citations:
                    citations.append(canonical)
        if not citations and not answer.needs_human:
            return AnswerResult(
                text="Не удалось подтвердить источник. Обратитесь к специалисту.",
                citations=[],
                needs_human=True,
                category=None,
                priority="normal",
                reason="no_verified_citations",
            )
        return answer.model_copy(update={"citations": citations})


class OpenAIEmbeddingProvider:
    """Optional bounded remote embeddings for public knowledge and retrieval queries."""

    def __init__(
        self, *, api_key: str, model: str, dimension: int, transport=None, upstream="openai"
    ):
        self._api_key = api_key
        self.model = model
        self.dimension = dimension
        self._upstream = upstream
        self._base_url = _base_url(upstream, api_key)
        self._transport = transport or _transport

    def embed(self, value: str) -> list[float]:
        return self.embed_many([value])[0]

    def embed_many(self, values: list[str]) -> list[list[float]]:
        if any(not value.strip() or SECRET_PATTERN.search(value) for value in values):
            raise EmbeddingFailure("invalid_input")
        headers = {"Content-Type": "application/json", "Authorization": f"Bearer {self._api_key}"}
        vectors = []
        for batch in batched(values, 8):
            try:
                body = {"model": self.model, "input": list(batch), "dimensions": self.dimension}
                if self._upstream == "openrouter":
                    body["provider"] = _ROUTER_POLICY.copy()
                result = self._transport(f"{self._base_url}/embeddings", headers, body, 8.0)
                rows = sorted(result["data"], key=lambda item: item["index"])
                if [row["index"] for row in rows] != list(range(len(batch))):
                    raise ValueError
                for row in rows:
                    vector = row["embedding"]
                    vector_literal(vector, self.dimension)
                    vectors.append(vector)
            except Exception:  # noqa: BLE001 - never include private text or provider data in errors.
                raise EmbeddingFailure("embedding_unavailable") from None
        return vectors
