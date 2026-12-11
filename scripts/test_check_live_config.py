import contextlib
import io
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from check_live_config import configuration_errors, main


COMPLETE = {
    "AI_PROVIDER": "http",
    "AI_RUNNER_ENABLED": "true",
    "AI_API_KEY": "synthetic-api-key",
    "AI_MODEL": "synthetic-model",
    "SMTP_HOST": "smtp.provider.example.net",
    "SMTP_PORT": "587",
    "SMTP_TLS": "starttls",
    "SMTP_FROM": "sender@provider.example.net",
    "SMTP_USERNAME": "sender@provider.example.net",
    "SMTP_PASSWORD": "synthetic-mail-password",
    "IPS_TEST_RECIPIENT": "recipient@provider.example.net",
}


class LiveConfigTests(unittest.TestCase):
    def test_external_configuration(self):
        self.assertEqual(configuration_errors(COMPLETE), [])

    def test_openrouter_key_and_model_must_match_the_selected_upstream(self):
        router = {**COMPLETE, "AI_HTTP_PROVIDER": "openrouter", "AI_API_KEY": "sk-or-v1-synthetic"}
        self.assertEqual(len(configuration_errors(router)), 1)
        self.assertEqual(configuration_errors({**router, "AI_MODEL": "openai/test"}), [])
        self.assertEqual(len(configuration_errors({**COMPLETE, "AI_API_KEY": "sk-or-v1-synthetic"})), 1)

    def test_demo_settings_do_not_pass_live_preflight(self):
        errors = configuration_errors(
            {**COMPLETE, "AI_PROVIDER": "fake", "SMTP_HOST": "mailpit",
             "SMTP_TLS": "none", "IPS_TEST_RECIPIENT": "test@example.org"}
        )
        self.assertEqual(len(errors), 4)

    def test_compose_failure_does_not_display_credentials(self):
        with tempfile.TemporaryDirectory() as directory:
            env_file = Path(directory) / ".env.live"
            env_file.touch()
            response = subprocess.CompletedProcess([], 1, "synthetic-key", "synthetic-password")
            output = io.StringIO()
            with patch("sys.argv", ["check_live_config.py", "--env-file", str(env_file)]):
                with patch("check_live_config.subprocess.run", return_value=response):
                    with contextlib.redirect_stdout(output):
                        self.assertEqual(main(), 2)
            self.assertNotIn("synthetic-key", output.getvalue())
            self.assertNotIn("synthetic-password", output.getvalue())
