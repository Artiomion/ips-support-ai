"""Check the settings for live acceptance without sending requests or printing values."""

import argparse
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REQUIRED = (
    "AI_API_KEY",
    "AI_MODEL",
    "SMTP_HOST",
    "SMTP_PORT",
    "SMTP_TLS",
    "SMTP_FROM",
    "SMTP_USERNAME",
    "SMTP_PASSWORD",
    "IPS_TEST_RECIPIENT",
)
ADDRESS = re.compile(r"[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+")
EXAMPLE_DOMAINS = {"example.com", "example.net", "example.org"}


def configuration_errors(environment):
    values = {key: value.strip() for key, value in environment.items()}
    errors = [f"Заполните {key}." for key in REQUIRED if not values.get(key)]
    if values.get("AI_PROVIDER") != "http":
        errors.append("Укажите AI_PROVIDER=http.")
    if values.get("AI_RUNNER_ENABLED") != "true":
        errors.append("Укажите AI_RUNNER_ENABLED=true.")
    upstream = values.get("AI_HTTP_PROVIDER", "openai")
    key = values.get("AI_API_KEY", "")
    if upstream not in {"openai", "openrouter"}:
        errors.append("Укажите AI_HTTP_PROVIDER=openai или AI_HTTP_PROVIDER=openrouter.")
    elif key and key.startswith("sk-or-") != (upstream == "openrouter"):
        errors.append("AI_API_KEY должен соответствовать AI_HTTP_PROVIDER.")
    if upstream == "openrouter" and values.get("AI_MODEL") and "/" not in values["AI_MODEL"]:
        errors.append("Укажите AI_MODEL для OpenRouter в формате поставщик/модель.")

    host = values.get("SMTP_HOST", "").casefold().rstrip(".")
    if host in {"mailpit", "localhost", "127.0.0.1", "::1", "0.0.0.0"} or host.endswith(
        (".localhost", ".local", ".invalid", ".example", ".test")
    ):
        errors.append("Укажите SMTP_HOST внешнего почтового провайдера.")
    port = values.get("SMTP_PORT", "")
    if port:
        try:
            if not 1 <= int(port) <= 65535:
                raise ValueError
        except ValueError:
            errors.append("SMTP_PORT должен быть целым числом от 1 до 65535.")
    tls = values.get("SMTP_TLS")
    if tls and tls not in {"starttls", "implicit"}:
        errors.append("Укажите SMTP_TLS=starttls или SMTP_TLS=implicit по инструкции провайдера.")

    for key in ("SMTP_FROM", "IPS_TEST_RECIPIENT"):
        address = values.get(key, "")
        if address:
            domain = address.rpartition("@")[2].casefold()
            if not ADDRESS.fullmatch(address) or domain in EXAMPLE_DOMAINS or domain.endswith(
                (".invalid", ".test", ".example", ".localhost")
            ):
                errors.append(f"Укажите действующий почтовый адрес в {key}.")
    return errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--env-file", type=Path, default=ROOT / ".env.live")
    args = parser.parse_args()
    env_file = args.env_file.resolve()
    if not env_file.is_file():
        print("Создайте файл .env.live по инструкции в docs/demo-live-services.md.")
        return 2

    try:
        result = subprocess.run(
            [
                "docker", "compose", "--env-file", str(env_file), "-p", "ips-live",
                "-f", str(ROOT / "infra" / "compose.yaml"), "config", "--environment",
            ],
            cwd=ROOT,
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        print("Не удалось запустить Docker Compose.")
        return 2
    if result.returncode:
        # Docker diagnostics and the rendered environment can contain credentials.
        print("Docker Compose не смог прочитать настройки. Проверьте формат .env.live.")
        return 2

    environment = dict(line.split("=", 1) for line in result.stdout.splitlines() if "=" in line)
    errors = configuration_errors(environment)
    if errors:
        print("\n".join(errors))
        return 1
    print("Настройки заполнены. Можно запускать живую проверку.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
