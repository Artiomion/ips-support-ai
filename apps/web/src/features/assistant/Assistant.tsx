import { useState, type FormEvent } from "react";
import type { components } from "../../../../../packages/api-client/src/generated";
import type { ExtensionApi } from "../platform/api";

type Ticket = components["schemas"]["TicketSummary"];
type AssistantAnswer = components["schemas"]["AssistantAnswer"];

export function Assistant({ ticket, ask, suggest, onSuggested }: {
  ticket: Ticket;
  ask?: ExtensionApi["askAssistant"];
  suggest?: ExtensionApi["suggestKnowledge"];
  onSuggested: () => void;
}) {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<AssistantAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const canSuggest = suggest && ["resolved", "closed"].includes(ticket.status);

  async function prepare(event: FormEvent) {
    event.preventDefault();
    if (!ask || busy || !question.trim()) return;
    setBusy(true);
    setError("");
    setAnswer(null);
    try {
      setAnswer(await ask(ticket.id, question.trim()));
    } catch {
      setError("Не удалось подготовить черновик ответа.");
    } finally {
      setBusy(false);
    }
  }

  async function requestSuggestion() {
    if (!suggest || busy) return;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const result = await suggest(ticket.id);
      setNotice(result.state === "pending" ? "Предложение ожидает проверки." : "Предложение по заявке уже рассмотрено.");
      onSuggested();
    } catch {
      setError("Не удалось подготовить предложение для базы знаний.");
    } finally {
      setBusy(false);
    }
  }

  if (!ask && !canSuggest) return null;
  return <section className="extension-panel" aria-label="Помощник специалиста">
    <h4>Помощник специалиста</h4>
    {ask && <form onSubmit={(event) => { void prepare(event); }}>
      <label>Вопрос помощнику <input value={question} onChange={(event) => setQuestion(event.target.value)} required maxLength={8000} /></label>{" "}
      <button disabled={busy}>Подготовить черновик</button>
    </form>}
    {answer && <div aria-label="Внутренний черновик">
      <h5>Внутренний черновик</h5>
      <p className="extension-text">{answer.text}</p>
      {answer.sources.length > 0 && <ul aria-label="Источники черновика">{answer.sources.map((source) =>
        <li key={`${source.article_id}-${source.revision}`}>{source.title}, версия {source.revision}</li>
      )}</ul>}
    </div>}
    {canSuggest && <button type="button" disabled={busy} onClick={() => { void requestSuggestion(); }}>Предложить материал в базу знаний</button>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
