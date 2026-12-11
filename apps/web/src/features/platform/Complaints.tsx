import { useEffect, useRef, useState, type FormEvent } from "react";
import type { components } from "../../../../../packages/api-client/src/generated";
import type { ExtensionApi } from "./api";

type Complaint = components["schemas"]["Complaint"];

export function Complaints({ api }: { api: Pick<ExtensionApi, "complaints" | "complaint" | "reviewComplaint"> }) {
  const [items, setItems] = useState<Complaint[] | null>(null);
  const [chosen, setChosen] = useState<Complaint | null>(null);
  const [loading, setLoading] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const selection = useRef(0);

  useEffect(() => {
    let current = true;
    void api.complaints().then((values) => {
      if (current) setItems(values);
    }).catch(() => {
      if (current) setError("Не удалось загрузить жалобы.");
    });
    return () => { current = false; selection.current++; };
  }, [api]);

  async function choose(id: string) {
    const request = ++selection.current;
    setChosen(null);
    setNote("");
    setError("");
    setLoading(true);
    try {
      const value = await api.complaint(id);
      if (selection.current === request) setChosen(value);
    } catch {
      if (selection.current === request) setError("Не удалось открыть жалобу.");
    } finally {
      if (selection.current === request) setLoading(false);
    }
  }

  async function review(event: FormEvent) {
    event.preventDefault();
    if (!chosen || busy || !note.trim()) return;
    setBusy(true);
    setError("");
    try {
      const updated = await api.reviewComplaint(chosen.id, note.trim());
      setChosen(updated);
      setItems((previous) => previous?.map((item) => item.id === updated.id ? updated : item) ?? [updated]);
    } catch {
      setError("Не удалось сохранить результат проверки.");
    } finally { setBusy(false); }
  }

  return <section className="extension-panel" aria-label="Жалобы на ответы ИИ">
    <h3>Жалобы на ответы ИИ</h3>
    {(!items || loading) && !error && <p role="status">Загружаем жалобы…</p>}
    {error && <p role="alert">{error}</p>}
    {items?.length === 0 && <p>Жалоб пока нет.</p>}
    {items && items.length > 0 && <ul className="extension-list">{items.map((item) => <li key={item.id}>
      <button type="button" disabled={busy} aria-pressed={chosen?.id === item.id} onClick={() => { void choose(item.id); }}>
        {item.status === "pending" ? "На проверке" : "Рассмотрена"} · {item.reason.slice(0, 100)}
      </button>
    </li>)}</ul>}
    {chosen && <article>
      <h4>Детали жалобы</h4>
      <p className="extension-text">{chosen.reason}</p>
      <h5>Источники на момент ответа</h5>
      {chosen.source_snapshot.length > 0 ? <ul>{chosen.source_snapshot.map((source) =>
        <li key={`${source.article_id}-${source.revision}`}>{source.title}, версия {source.revision}</li>
      )}</ul> : <p>Ответ без источников.</p>}
      {chosen.status === "reviewed" ? <p role="status">Рассмотрена. {chosen.admin_note}</p> : <form onSubmit={(event) => { void review(event); }}>
        <label>Результат проверки <textarea value={note} onChange={(event) => setNote(event.target.value)} required maxLength={4000} /></label>{" "}
        <button disabled={busy}>Отметить рассмотренной</button>
      </form>}
    </article>}
  </section>;
}
