import { useEffect, useState } from "react";
import type { components } from "../../../../../packages/api-client/src/generated";
import type { ExtensionApi } from "../platform/api";

type Schema = components["schemas"];
type Incident = Schema["Incident"];
const incidentStates = { candidate: "На проверке", confirmed: "Подтверждён", dismissed: "Отклонён" };

export function SlaReport({ load }: { load: ExtensionApi["sla"] }) {
  const [data, setData] = useState<Schema["SLAOverview"] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let current = true;
    void load().then((value) => {
      if (current) setData(value);
    }).catch(() => {
      if (current) setError(true);
    });
    return () => { current = false; };
  }, [load]);

  return <section className="extension-panel" aria-label="Сроки обслуживания">
    <h3>Сроки обслуживания (SLA)</h3>
    {!data && !error && <p role="status">Загружаем данные SLA…</p>}
    {error && <p role="alert">Не удалось загрузить данные SLA.</p>}
    {data && (data.open + data.compliant + data.breached === 0
      ? <p>Нет данных по SLA.</p>
      : <dl className="extension-metrics">
        <dt>Открытые заявки</dt><dd>{data.open}</dd>
        <dt>Завершены в срок</dt><dd>{data.compliant}</dd>
        <dt>С нарушенным сроком</dt><dd>{data.breached}</dd>
      </dl>)}
  </section>;
}

export function Incidents({ api, categories }: {
  api: Pick<ExtensionApi, "incidents" | "decideIncident">;
  categories: () => Promise<Schema["Category"][]>;
}) {
  const [items, setItems] = useState<Incident[] | null>(null);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    void api.incidents().then((values) => {
      if (current) setItems(values);
    }).catch(() => {
      if (current) setError("Не удалось загрузить инциденты.");
    });
    void categories().then((values) => {
      if (current) setNames(new Map(values.map((item) => [item.id, item.name])));
    }).catch(() => {
      if (current) setError((message) => message || "Не удалось загрузить названия категорий.");
    });
    return () => { current = false; };
  }, [api, categories]);

  async function decide(id: string, state: Schema["IncidentDecision"]["state"]) {
    if (busy) return;
    setBusy(id);
    setError("");
    try {
      const updated = await api.decideIncident(id, state);
      setItems((previous) => previous?.map((item) => item.id === id ? updated : item) ?? [updated]);
    } catch {
      setError("Не удалось сохранить решение по инциденту.");
    } finally { setBusy(null); }
  }

  return <section className="extension-panel" aria-label="Инциденты">
    <h3>Инциденты</h3>
    {!items && !error && <p role="status">Загружаем инциденты…</p>}
    {error && <p role="alert">{error}</p>}
    {items?.length === 0 && <p>Инцидентов пока нет.</p>}
    {items && items.length > 0 && <ul className="extension-list">{items.map((item) => <li key={item.id}>
      <strong>{item.category_id ? names.get(item.category_id) ?? item.category_id : "Без категории"}</strong>
      <div>Заявок: {item.ticket_count} · {incidentStates[item.state]}</div>
      {item.state === "candidate" && <div>
        <button type="button" disabled={busy !== null} onClick={() => { void decide(item.id, "confirmed"); }}>Подтвердить инцидент</button>{" "}
        <button type="button" disabled={busy !== null} onClick={() => { void decide(item.id, "dismissed"); }}>Отклонить инцидент</button>
      </div>}
    </li>)}</ul>}
  </section>;
}
