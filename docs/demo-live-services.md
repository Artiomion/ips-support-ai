# Живая приёмка M4

Код панели, виджета, ИИ и почты уже в `main`. Для закрытия A08 и C08
нужно прогнать учебный сценарий с настоящим ответом ИИ и письмами через
внешний SMTP. До настройки доступов работает обычный стенд с Mailpit и fake ИИ.

## Что подготовить

Создайте файл `.env.live` в корне локальной копии репозитория и перенесите
в него поля из примера. На macOS и Linux можно создать файл командой
`(umask 077; touch .env.live)`. Git игнорирует этот файл. Храни доступы
локально. В отчёт приёмки достаточно записать результат и дату.

```dotenv
AI_PROVIDER=http
AI_RUNNER_ENABLED=true
AI_HTTP_PROVIDER=openai
AI_API_KEY=''
AI_MODEL='gpt-5.4-mini'

SMTP_HOST=''
SMTP_PORT=587
SMTP_TLS=starttls
SMTP_FROM=''
SMTP_USERNAME=''
SMTP_PASSWORD=''

IPS_TEST_RECIPIENT=''

IPS_POSTGRES_PORT=15488
IPS_API_PORT=18032
IPS_WEB_PORT=15177
IPS_WIDGET_PORT=15178
IPS_MAIL_SMTP_PORT=11028
IPS_MAIL_UI_PORT=18027
```

- Создай ключ отдельного тестового проекта и вставь его в `AI_API_KEY`.
  Если проект использует другую модель, укажи её ID в `AI_MODEL`.
  Модель должна поддерживать Responses API и Structured Outputs.
  [Ключи OpenAI](https://platform.openai.com/api-keys),
  [документация модели](https://developers.openai.com/api/docs/models/gpt-5.4-mini).
- Если ключ выдан OpenRouter, укажи `AI_HTTP_PROVIDER=openrouter` и
  `AI_MODEL=openai/gpt-5.4-mini`. Ключ OpenRouter укажи в том же поле
  `AI_API_KEY`. Для C08 достаточно полнотекстового поиска, поэтому
  `AI_EMBEDDING_MODEL` можно оставить пустым.
  [Ключи OpenRouter](https://openrouter.ai/settings/keys),
  [модель в OpenRouter](https://openrouter.ai/openai/gpt-5.4-mini).
- Возьми SMTP-сервер, порт и тип TLS из кабинета почтового провайдера.
  `SMTP_FROM` — разрешённый адрес отправителя. `SMTP_USERNAME` и
  `SMTP_PASSWORD` — учётные данные SMTP или пароль приложения.
- В `IPS_TEST_RECIPIENT` укажи согласованный тестовый адрес. Для проверки
  доставки нужен доступ к входящим письмам этого ящика.

| Почта | Сервер | Порт | `SMTP_TLS` | Где создать пароль |
|---|---|---:|---|---|
| Gmail | `smtp.gmail.com` | 587 | `starttls` | [Пароли приложений Google](https://myaccount.google.com/apppasswords), [двухэтапная проверка](https://support.google.com/accounts/answer/185833), [SMTP](https://developers.google.com/workspace/gmail/imap/imap-smtp) |
| Яндекс Почта | `smtp.yandex.ru` | 465 | `implicit` | [Пароли приложений](https://id.yandex.ru/security/app-passwords), [SMTP](https://yandex.ru/support/yandex-360/customers/mail/ru/mail-clients/mail-clients-troubleshooting) |
| Mail.ru | `smtp.mail.ru` | 465 | `implicit` | [Пароль приложения и SMTP](https://help.mail.ru/mail/login/mailer/) |

## Запуск проверки

Сначала проверьте настройки. Команда сообщает имена незаполненных полей
и завершает работу до обращения к провайдерам.

```sh
python3 scripts/check_live_config.py
```

Используйте отдельный Compose-проект с новой базой, чтобы внешний SMTP
обрабатывал только письма этого теста. Проверьте, что выбранные порты свободны.

```sh
docker compose --env-file .env.live -p ips-live -f infra/compose.yaml up -d --build --wait
curl -fsS http://localhost:18032/health/ready

export IPS_DEMO_PASSWORD="$(python3 -c 'import secrets; print(secrets.token_urlsafe(24))')"
docker compose --env-file .env.live -p ips-live -f infra/compose.yaml exec -T \
  -e IPS_DEMO_PASSWORD api python tests/integration/demo_seed.py
```

Панель доступна на [localhost:15177](http://localhost:15177), виджет на
[localhost:15178](http://localhost:15178). Seed создаёт компании «Альфа» и
«Бета» с публичными и внутренними статьями. Откройте виджет Альфы и выполните
[сценарий A08](demo.md). Для отчёта C08 задайте 3–5 вопросов по демо-базе и
запишите результаты в [отчёт C08](ai-evaluation.md).

## Когда закрывать задачи

- [ ] Выбранный провайдер отвечает по публичной статье, а виджет показывает источник.
- [ ] Когда источников недостаточно, клиент может передать диалог специалисту.
- [ ] Письмо подтверждения фактически получено на согласованный адрес.
- [ ] Письмо о публичном ответе специалиста доставлено. В отдельном
      браузерном контексте ссылка открывает тот же диалог и срабатывает один раз.
- [ ] В отчёте указаны дата, коммит, модель, факты доставки и открытия ссылки.
      Адрес получателя, токены и содержимое писем в отчёт не включаются.
- [ ] Автоматические проверки проходят в CI с fake ИИ и Mailpit.
