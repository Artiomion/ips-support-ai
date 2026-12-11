import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import type { components } from "../../packages/api-client/src/generated";
import { apiOrigin, panelOrigin } from "./origins";

type Schema = components["schemas"];

async function signIn(page: Page, email: string, password: string) {
  await page.goto(panelOrigin);
  await page.getByLabel("Электронная почта").fill(email);
  await page.getByLabel("Пароль").fill(password);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
}

test("@browser extension reports read the live API and platform limits persist", async ({ page, browser, playwright, viewport, isMobile, hasTouch }) => {
  const tenantEmail = `extension-${randomUUID()}@example.org`;
  const password = randomUUID();
  const name = `Extension ${randomUUID()}`;
  const tenant = await playwright.request.newContext({ baseURL: apiOrigin, extraHTTPHeaders: { Origin: panelOrigin } });
  try {
    const registered = await tenant.post("/api/v1/auth/register", {
      data: { organization_name: name, email: tenantEmail, password },
    });
    expect(registered.status()).toBe(201);
    const session: Schema["TenantStaffSession"] = await registered.json();
    const response = page.waitForResponse((result) => result.url() === `${apiOrigin}/api/v1/analytics/sla` && result.ok());
    await signIn(page, tenantEmail, password);
    expect(await (await response).json()).toEqual({ open: 0, breached: 0, compliant: 0 });
    await page.getByRole("navigation", { name: "Основное меню" }).getByRole("button", { name: "Обзор", exact: true }).click();
    await expect(page.getByText("Нет данных по SLA.")).toBeVisible();
    await expect(page.getByText("Инцидентов пока нет.")).toBeVisible();
    await expect(page.getByText("Жалоб пока нет.")).toBeVisible();
    await page.getByRole("navigation", { name: "Основное меню" }).getByRole("button", { name: "База знаний", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Импорт документов" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Компании платформы" })).toHaveCount(0);

    await expect(page.getByRole("region", { name: "Обзор показателей" })).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
    await page.getByRole("button", { name: "Выйти", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Вход", exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Вход", exact: true })).toBeVisible();

    const email = `platform-${randomUUID()}@example.org`;
    execFileSync("uv", ["run", "--frozen", "python", "-c", `
import json
import sys
from uuid import uuid4

from sqlalchemy import create_engine, text
from ips.core.config import Settings
from ips.platform.auth import hasher

email, password = json.load(sys.stdin)
with create_engine(Settings().database_url).begin() as conn:
    conn.execute(
        text("INSERT INTO users (id, normalized_email, password_hash, is_superadmin) VALUES (:id,:email,:hash,true)"),
        {"id": uuid4(), "email": email, "hash": hasher.hash(password)},
    )
`], { cwd: "backend", input: JSON.stringify([email, password]) });
    const platform = await browser.newPage({ viewport, isMobile, hasTouch });
    try {
      const aggregates = platform.waitForResponse((result) =>
        new URL(result.url()).pathname === "/api/v1/platform/organizations" && result.ok()
      );
      await signIn(platform, email, password);
      const pageData: Schema["PlatformOrganizationPage"] = await (await aggregates).json();
      const organization = pageData.items.find((item) => item.id === session.tenant_id);
      expect(organization).toBeDefined();
      const row = platform.getByRole("row").filter({ hasText: name });
      await expect(row.getByRole("cell")).toHaveText([
        String(organization?.member_count), String(organization?.widget_count), String(organization?.ai_requests_today), "Настроить",
      ]);
      await expect(platform.getByRole("heading", { name: "Очередь обращений" })).toHaveCount(0);
      await expect(platform.getByRole("heading", { name: "Жалобы на ответы ИИ" })).toHaveCount(0);
      await row.getByRole("button", { name: `Настроить лимиты компании ${name}` }).click();
      const form = platform.getByRole("region", { name: "Лимиты компании" });
      await form.getByLabel("Виджеты").fill("3");
      await form.getByRole("button", { name: "Сохранить лимиты" }).click();
      await expect(form.getByText("Лимиты сохранены.")).toBeVisible();
      await platform.reload();
      await platform.getByRole("button", { name: `Настроить лимиты компании ${name}` }).click();
      await expect(form.getByLabel("Виджеты")).toHaveValue("3");
    } finally { await platform.close(); }
  } finally { await tenant.dispose(); }
});
