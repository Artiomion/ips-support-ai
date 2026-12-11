import { useEffect, useState } from "react";
import { ApiError } from "../../../../../packages/api-client/src/client";
import type { components } from "../../../../../packages/api-client/src/generated";
import type { ExtensionApi } from "../platform/api";

type Suggestion = components["schemas"]["Suggestion"];
const states = { pending: "Ожидает проверки", approved: "Одобрено", rejected: "Отклонено" };

export function Suggestions({ api, revision, onApproved }: {
  api: Pick<ExtensionApi, "suggestions" | "decideSuggestion">;
  revision: number;
  onApproved: () => void;
}) {
  const [items, setItems] = useState<Suggestion[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const selectedItem = items?.find((item) => item.id === selected);

  useEffect(() => {
    let current = true;
    setError("");
    void api.suggestions().then((result) => {
      if (current) setItems(result);
    }).catch(() => {
      if (current) setError("Не удалось загрузить предложения.");
    });
    return () => { current = false; };
  }, [api, revision]);

  async function decide(decision: "approve" | "reject") {
    if (!selectedItem || selectedItem.state !== "pending" || busy || (decision === "approve" && !confirmed)) return;
    setBusy(true);
    setError("");
    try {
      const updated = await api.decideSuggestion(selectedItem.id, decision);
      setItems((previous) => previous?.map((item) => item.id === updated.id ? updated : item) ?? [updated]);
      setConfirmed(false);
      if (decision === "approve") onApproved();
    } catch (issue) {
      if (issue instanceof ApiError && issue.status === 409) {
        try {
          setItems(await api.suggestions());
          setError("Проверьте статус предложения. Для нового черновика нужен раздел базы знаний.");
        } catch { setError("Не удалось обновить список предложений."); }
      } else {
        setError("Не удалось сохранить решение по предложению.");
      }
    } finally {
      setBusy(false);
    }
  }

  return <section className="extension-panel" aria-label="Предложения для базы знаний">
    <h3>Предложения для базы знаний</h3>
    {error && <p role="alert">{error}</p>}
    {!items && !error && <p role="status">Загружаем предложения…</p>}
    {items?.length === 0 && <p>Предложений пока нет.</p>}
    {items && items.length > 0 && <ul className="extension-list">{items.map((item) => <li key={item.id}>
      <button type="button" disabled={busy} aria-pressed={selected === item.id} onClick={() => { setSelected(item.id); setConfirmed(false); setError(""); }}>
        Заявка {item.ticket_id} · {states[item.state]}
      </button>
    </li>)}</ul>}
    {selectedItem && <>
      <h4>Предпросмотр материала</h4>
      <p className="extension-text">{selectedItem.text}</p>
      {selectedItem.pii_flags.length > 0 && <p>Метки проверки: {selectedItem.pii_flags.join(", ")}</p>}
      {selectedItem.state === "pending" && <>
        <p><label><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /> Я проверил текст и подтверждаю создание черновика</label></p>
        <button type="button" disabled={busy || !confirmed} onClick={() => { void decide("approve"); }}>Одобрить и создать черновик</button>{" "}
        <button type="button" disabled={busy} onClick={() => { void decide("reject"); }}>Отклонить</button>
      </>}
    </>}
  </section>;
}
