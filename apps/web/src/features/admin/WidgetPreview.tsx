import { AppShell } from "@astryxdesign/core/AppShell";
import { Banner } from "@astryxdesign/core/Banner";
import { Heading } from "@astryxdesign/core/Heading";
import { Link } from "@astryxdesign/core/Link";
import { Spinner } from "@astryxdesign/core/Spinner";
import { VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { TopNav, TopNavHeading } from "@astryxdesign/core/TopNav";
import { useEffect, useState } from "react";
import { ApiError } from "../../../../../packages/api-client/src/client";
import type { components } from "../../../../../packages/api-client/src/generated";
import { createAdminApis } from "./api";

type Widget = components["schemas"]["Widget"];
type PreviewState =
  | { status: "loading" }
  | { status: "unavailable"; message: string }
  | { status: "ready"; name: string };

export function isWidgetPreviewAvailable(widget: Widget, origin: string) {
  return widget.enabled && widget.allowed_origins.includes(origin);
}

export function WidgetPreview({ apiOrigin, widgetOrigin }: { apiOrigin: string; widgetOrigin: string }) {
  const key = new URLSearchParams(window.location.search).get("key");
  const siteOrigin = window.location.origin;
  const [preview, setPreview] = useState<PreviewState>({ status: "loading" });

  useEffect(() => {
    let active = true;
    let script: HTMLScriptElement | undefined;

    async function loadPreview() {
      if (!key) {
        setPreview({ status: "unavailable", message: "Откройте виджет из настроек компании." });
        return;
      }

      try {
        const widgets = await createAdminApis(apiOrigin, "").admin.widgets();
        if (!active) return;
        const widget = widgets.find((item) => item.public_key === key);
        if (!widget?.enabled) {
          setPreview({ status: "unavailable", message: "Этот виджет выключен или недоступен в вашей компании." });
          return;
        }
        if (!isWidgetPreviewAvailable(widget, siteOrigin)) {
          setPreview({
            status: "unavailable",
            message: `Добавьте ${siteOrigin} в разрешённые адреса сайтов для этого виджета.`,
          });
          return;
        }

        script = document.createElement("script");
        script.src = new URL("/loader.js", widgetOrigin).href;
        script.dataset.widgetKey = widget.public_key;
        script.dataset.apiOrigin = apiOrigin;
        script.onload = () => setPreview({ status: "ready", name: widget.name });
        script.onerror = () => setPreview({
          status: "unavailable",
          message: "Не удалось загрузить виджет. Проверьте адрес сервиса виджета и обновите страницу.",
        });
        document.body.append(script);
      } catch (error) {
        if (!active) return;
        const requiresAdmin = error instanceof ApiError && [401, 403].includes(error.status);
        setPreview({
          status: "unavailable",
          message: requiresAdmin
            ? "Войдите в панель как администратор компании и откройте предпросмотр из настроек."
            : "Не удалось загрузить настройки виджета. Обновите страницу.",
        });
      }
    }

    void loadPreview();
    return () => {
      active = false;
      if (script) {
        script.onload = null;
        script.onerror = null;
        script.remove();
      }
    };
  }, [apiOrigin, key, siteOrigin, widgetOrigin]);

  return (
    <AppShell
      variant="surface"
      contentPadding={6}
      topNav={(
        <TopNav
          label="Предпросмотр виджета"
          heading={<TopNavHeading heading="ИПС Поддержка" />}
          endContent={<Link href="/" hasUnderline>Вернуться в панель</Link>}
        />
      )}
    >
      <VStack gap={10}>
        <VStack gap={2}>
          <Heading level={1}>Предпросмотр виджета</Heading>
          {preview.status === "ready" && (
            <VStack gap={1}>
              <Heading level={2}>{preview.name}</Heading>
              <Text as="p" color="secondary">
                Нажмите «Открыть чат» в правом нижнем углу. Заявки из предпросмотра появятся в очереди вашей компании.
              </Text>
            </VStack>
          )}
        </VStack>
        {preview.status === "loading" && <Spinner label="Проверяем настройки виджета" aria-label="Загрузка виджета" />}
        {preview.status === "unavailable" && (
          <Banner status="warning" title="Предпросмотр недоступен" description={preview.message} />
        )}
      </VStack>
    </AppShell>
  );
}
