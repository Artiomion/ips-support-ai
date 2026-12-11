import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { components } from "../../../../../packages/api-client/src/generated";
import { Suggestions } from "../knowledge-suggestions/Suggestions";
import { Assistant } from "./Assistant";

type Schema = components["schemas"];
afterEach(cleanup);

it("shows a private draft without changing the customer reply form", async () => {
  const ask = vi.fn().mockResolvedValue({
    text: "Внутренний черновик ответа",
    sources: [{ article_id: "article", revision: 1, title: "Внутренняя статья" }],
  });
  const reply = vi.fn();
  const ticket = { id: "ticket", status: "resolved" } as Schema["TicketSummary"];
  render(<>
    <form onSubmit={reply}><label>Ответ клиенту <textarea defaultValue="Мой ответ" /></label></form>
    <Assistant ticket={ticket} ask={ask} onSuggested={vi.fn()} />
  </>);
  fireEvent.change(screen.getByLabelText("Вопрос помощнику"), { target: { value: "Проверка" } });
  fireEvent.click(screen.getByRole("button", { name: "Подготовить черновик" }));
  expect(await screen.findByText("Внутренний черновик ответа")).toBeTruthy();
  expect(screen.getByText("Внутренняя статья, версия 1")).toBeTruthy();
  expect(ask).toHaveBeenCalledWith("ticket", "Проверка");
  expect((screen.getByLabelText("Ответ клиенту") as HTMLTextAreaElement).value).toBe("Мой ответ");
  expect(reply).not.toHaveBeenCalled();
});

it("requires confirmation before approving a flagged suggestion", async () => {
  const suggestion: Schema["Suggestion"] = {
    id: "suggestion", ticket_id: "ticket", state: "pending", target_article_id: null,
    text: "Материал для проверки", pii_flags: ["instruction"],
  };
  const approve = vi.fn().mockResolvedValue({ ...suggestion, state: "approved" });
  render(<Suggestions api={{ suggestions: vi.fn().mockResolvedValue([suggestion]), decideSuggestion: approve }}
    revision={0} onApproved={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: /ожидает проверки/i }));
  expect(screen.getByText("Материал для проверки")).toBeTruthy();
  const button = screen.getByRole<HTMLButtonElement>("button", { name: "Одобрить и создать черновик" });
  expect(button.disabled).toBe(true);
  expect(approve).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(button);
  await waitFor(() => expect(approve).toHaveBeenCalledWith("suggestion", "approve"));
  expect(await screen.findByRole("button", { name: /одобрено/i })).toBeTruthy();
});
