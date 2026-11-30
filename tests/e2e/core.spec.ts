import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import type { components } from "../../packages/api-client/src/generated";

const panelOrigin = "http://127.0.0.1:5173";
const widgetOrigin = "http://127.0.0.1:5174";
const apiOrigin = "http://127.0.0.1:8000";

test("@browser customer receives a sourced answer and confirms a specialist's resolution", async ({ playwright, browser, page }) => {
  const credentials = { email: `core-${randomUUID()}@example.org`, password: randomUUID() };
  const staff = await playwright.request.newContext({ baseURL: apiOrigin, extraHTTPHeaders: { Origin: panelOrigin } });
  try {
    const registered = await staff.post("/api/v1/auth/register", { data: { organization_name: "Core E2E", ...credentials } });
    expect(registered.status()).toBe(201);
    const session: components["schemas"]["TenantStaffSession"] = await registered.json();
    const headers = { "X-CSRF-Token": session.csrf_token };
    const section = await staff.post("/api/v1/knowledge/sections", { headers, data: { name: "Core knowledge" } });
    expect(section.status()).toBe(201);
    const { id: sectionId } = await section.json() as components["schemas"]["Section"];
    const article = await staff.post("/api/v1/knowledge/articles", { headers, data: {
      section_id: sectionId, title: "Delivery information", body: "Delivery takes three business days.", visibility: "public", status: "published",
    } });
    expect(article.status()).toBe(201);
    const widget = await staff.post("/api/v1/widgets", { headers, data: {
      name: "Core chat", color: "#123456", greeting: "Welcome", allowed_origins: [panelOrigin], section_ids: [sectionId],
    } });
    expect(widget.status()).toBe(201);
    const { public_key: publicKey } = await widget.json() as components["schemas"]["Widget"];

    await page.goto(panelOrigin);
    await page.evaluate(({ publicKey, apiOrigin, widgetOrigin }) => {
      document.body.replaceChildren();
      const script = document.createElement("script");
      script.src = `${widgetOrigin}/src/loader.ts`;
      script.dataset.widgetKey = publicKey;
      script.dataset.apiOrigin = apiOrigin;
      void import(/* @vite-ignore */ script.src).then(({ mountWidget }) => mountWidget(script));
    }, { publicKey, apiOrigin, widgetOrigin });
    await page.getByRole("button", { name: "Открыть чат" }).click();
    const chat = page.frameLocator('iframe[title="Чат поддержки"]');
    await chat.getByRole("button", { name: "Новая проблема" }).click();
    await chat.getByLabel("Сообщение", { exact: true }).fill("Delivery");
    await chat.getByRole("button", { name: "Отправить", exact: true }).click();
    await expect(chat.getByText("Источник: Delivery information", { exact: false })).toBeVisible({ timeout: 15_000 });
    await expect(chat.getByText(/Delivery takes three business days/)).toBeVisible();
    await chat.getByRole("button", { name: "Позвать специалиста" }).click();
    await expect(chat.getByText("Ожидаем специалиста")).toBeVisible();

    const staffContext = await browser.newContext();
    try {
      const staffPage = await staffContext.newPage();
      await staffPage.goto(panelOrigin);
      await staffPage.getByLabel("Электронная почта", { exact: true }).fill(credentials.email);
      await staffPage.getByLabel("Пароль", { exact: true }).fill(credentials.password);
      await staffPage.getByRole("button", { name: "Войти", exact: true }).click();
      const queue = staffPage.getByRole("region", { name: "Рабочее место специалиста" });
      await queue.getByRole("button", { name: /^Заявка / }).click();
      await queue.getByRole("button", { name: "Взять заявку" }).click();
      await expect(queue.getByText(/Статус: В работе\./)).toBeVisible();
      await queue.getByLabel("Текст сообщения").fill("Your delivery is on its way.");
      await queue.getByRole("button", { name: "Отправить ответ" }).click();
      await expect(chat.getByText(/Your delivery is on its way/)).toBeVisible({ timeout: 15_000 });
      await queue.getByRole("button", { name: "Решена", exact: true }).click();
      await expect(queue.getByText(/Статус: Решена\./)).toBeVisible();
      await chat.getByRole("button", { name: "Подтвердить решение" }).click({ timeout: 15_000 });
      await expect(chat.getByText("Обращение закрыто")).toBeVisible();
    } finally {
      await staffContext.close();
    }
  } finally {
    await staff.dispose();
  }
});
