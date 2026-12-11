import { useEffect, useState } from "react";
import type { components } from "../../../../../packages/api-client/src/generated";

type Metrics = components["schemas"]["Overview"];

export function Overview({ load }: { load: () => Promise<Metrics> }) {
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    setMetrics(null);
    setError(false);
    void load().then((data) => { if (current) setMetrics(data); }, () => { if (current) setError(true); });
    return () => { current = false; };
  }, [load, attempt]);

  const time = (seconds: number | null) => seconds === null ? "Нет данных" : `${Math.round(seconds)} с`;
  return <section className="ips-overview" aria-label="Обзор показателей">
    <header className="ips-page-heading"><h2>Обзор показателей</h2><p>Диалоги, результаты ответов ИИ и скорость работы команды.</p></header>
    {!metrics && !error && <p role="status">Загружаем показатели…</p>}
    {error && <div role="alert">Не удалось загрузить показатели. <button type="button" onClick={() => setAttempt((value) => value + 1)}>Повторить</button></div>}
    {metrics && <>
      <dl className="ips-metric-grid">
        <div><dt>Диалоги</dt><dd>{metrics.conversations}</dd></div>
        <div><dt>Заявки</dt><dd>{metrics.tickets}</dd></div>
        <div><dt>Решено с ИИ и подтверждено клиентом</dt><dd>{metrics.ai_confirmed}</dd></div>
        <div><dt>Передано специалисту</dt><dd>{metrics.handoffs}</dd></div>
      </dl>
      <dl className="ips-metric-grid ips-metric-grid-secondary">
        <div><dt>Результат не подтверждён</dt><dd>{metrics.unconfirmed}</dd></div>
        <div><dt>Среднее время первого ответа</dt><dd>{time(metrics.first_response_seconds_avg)}</dd></div>
        <div><dt>Среднее время решения</dt><dd>{time(metrics.resolution_seconds_avg)}</dd></div>
      </dl>
    </>}
  </section>;
}
