from typing import Literal

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore", hide_input_in_errors=True)
    database_url: str = "postgresql+psycopg://ips:ips@localhost:5432/ips"

    app_env: str = "development"
    web_origin: str = "http://localhost:5173"
    widget_origin: str = "http://localhost:5174"
    smtp_host: str = "localhost"
    smtp_port: int = Field(default=1025, ge=1, le=65535)
    smtp_from: str = "support@example.invalid"
    smtp_tls: Literal["none", "starttls", "implicit"] = "none"
    smtp_username: str = ""
    smtp_password: SecretStr = SecretStr("")
    smtp_timeout_seconds: float = Field(default=10, gt=0, le=60)
    cookie_secure: bool = False
    session_secret: str = "development-only-change-me-before-production"
    ai_runner_enabled: bool = False
    ai_provider: Literal["fake", "http"] = "fake"
    ai_http_provider: Literal["openai", "openrouter"] = "openai"
    ai_api_key: SecretStr = SecretStr("")
    ai_model: str = ""
    ai_max_output_tokens: int = Field(default=700, ge=128, le=8192)
    ai_reasoning_effort: Literal["", "none", "low", "medium", "high"] = ""
    ai_vision_supported: bool = False
    ai_embedding_model: str = Field(default="", max_length=100)
    ai_embedding_dimension: int = Field(default=1536, ge=1, le=2000)

    @model_validator(mode="after")
    def validate_ai(self):
        if self.ai_runner_enabled and self.ai_provider == "http":
            key = self.ai_api_key.get_secret_value()
            if not key or not self.ai_model.strip():
                raise ValueError("HTTP AI requires AI_API_KEY and AI_MODEL")
            if key.startswith("sk-or-") and self.ai_http_provider != "openrouter":
                raise ValueError("An OpenRouter key requires AI_HTTP_PROVIDER=openrouter")
            if self.ai_http_provider == "openrouter":
                if not key.startswith("sk-or-"):
                    raise ValueError("AI_HTTP_PROVIDER=openrouter requires an OpenRouter API key")
                if "/" not in self.ai_model:
                    raise ValueError("OpenRouter AI_MODEL must use provider/model syntax")
                if self.ai_embedding_model and "/" not in self.ai_embedding_model:
                    raise ValueError("OpenRouter AI_EMBEDDING_MODEL must use provider/model syntax")
        if self.ai_embedding_model and (self.ai_provider != "http" or not self.ai_runner_enabled):
            raise ValueError("Embeddings require the enabled HTTP AI provider")
        return self

    @model_validator(mode="after")
    def validate_production(self):
        if self.app_env == "production" and (
            not self.cookie_secure
            or len(self.session_secret) < 32
            or self.session_secret.startswith("development-only")
        ):
            raise ValueError("Production requires a strong session secret and secure cookies")
        return self

    @model_validator(mode="after")
    def validate_smtp(self):
        if bool(self.smtp_username) != bool(self.smtp_password.get_secret_value()):
            raise ValueError("SMTP credentials must be configured together")
        if self.smtp_username and self.smtp_tls == "none":
            raise ValueError("SMTP credentials require TLS")
        return self
