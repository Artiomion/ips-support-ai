import { useEffect, useState, type FormEvent } from "react";
import type { components } from "../../../../../packages/api-client/src/generated";
import type { ExtensionApi } from "./api";

type Schema = components["schemas"];
type PlanLimits = Schema["PlanLimits"];

const limitFields: { key: keyof PlanLimits; label: string; min: number }[] = [
  { key: "max_staff", label: "Сотрудники", min: 1 },
  { key: "max_widgets", label: "Виджеты", min: 1 },
  { key: "max_knowledge_bytes", label: "База знаний, байт", min: 1 },
  { key: "ai_daily_limit", label: "Запросы к ИИ в сутки", min: 0 },
];

function LimitsForm({ api, organization }: {
  api: Pick<ExtensionApi, "limits" | "saveLimits">;
  organization: Schema["PlatformOrganization"];
}) {
  const [limits, setLimits] = useState<PlanLimits | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    void api.limits(organization.id).then((value) => {
      if (current) setLimits(value);
    }).catch(() => {
      if (current) setError("Не удалось загрузить лимиты компании.");
    });
    return () => { current = false; };
  }, [api, organization.id]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!limits || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      setLimits(await api.saveLimits(organization.id, limits));
      setNotice("Лимиты сохранены.");
    } catch {
      setError("Не удалось сохранить лимиты. Проверьте значения и повторите.");
    } finally { setBusy(false); }
  }

  return <section className="extension-panel" aria-label="Лимиты компании">
    <h3>Лимиты компании «{organization.name}»</h3>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {!limits && !error && <p role="status">Загружаем лимиты…</p>}
    {limits && <form onSubmit={(event) => { void save(event); }}>
      <div className="extension-fields">{limitFields.map(({ key, label, min }) => <label key={key}>
        {label} <input type="number" min={min} max={Number.MAX_SAFE_INTEGER} step={1} required disabled={busy}
          value={Number.isNaN(limits[key]) ? "" : limits[key]}
          onChange={(event) => setLimits({ ...limits, [key]: event.target.valueAsNumber })} />
      </label>)}</div>
      <button disabled={busy}>Сохранить лимиты</button>
    </form>}
  </section>;
}

export function Platform({ api }: { api: Pick<ExtensionApi, "organizations" | "limits" | "saveLimits"> }) {
  const [organizations, setOrganizations] = useState<Schema["PlatformOrganization"][] | null>(null);
  const [selected, setSelected] = useState<Schema["PlatformOrganization"] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let current = true;
    void api.organizations().then((items) => {
      if (current) setOrganizations(items);
    }).catch(() => {
      if (current) setError(true);
    });
    return () => { current = false; };
  }, [api]);

  return <section className="extension-panel" aria-label="Компании платформы">
    <h2>Компании платформы</h2>
    {!organizations && !error && <p role="status">Загружаем компании…</p>}
    {error && <p role="alert">Не удалось загрузить компании.</p>}
    {organizations?.length === 0 && <p>Компаний пока нет.</p>}
    {organizations && organizations.length > 0 && <div className="extension-table">
      <table>
        <thead><tr><th scope="col">Компания</th><th scope="col">Сотрудники</th><th scope="col">Виджеты</th><th scope="col">Запросы к ИИ сегодня</th><th scope="col">Лимиты</th></tr></thead>
        <tbody>{organizations.map((organization) => <tr key={organization.id}>
          <th scope="row">{organization.name}</th><td>{organization.member_count}</td><td>{organization.widget_count}</td><td>{organization.ai_requests_today}</td>
          <td><button type="button" aria-label={`Настроить лимиты компании ${organization.name}`} onClick={() => setSelected(organization)}>Настроить</button></td>
        </tr>)}</tbody>
      </table>
    </div>}
    {selected && <LimitsForm key={selected.id} api={api} organization={selected} />}
  </section>;
}
