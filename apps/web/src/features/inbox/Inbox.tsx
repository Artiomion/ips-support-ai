import { Icon } from "@astryxdesign/core/Icon";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ApiError } from "../../../../../packages/api-client/src/client";
import type { components } from "../../../../../packages/api-client/src/generated";

type Ticket = components["schemas"]["TicketSummary"];
type Message = components["schemas"]["StaffMessage"];
type Page<T> = { items: T[]; next_cursor: string | null };
type Filters = { status?: string; q?: string; cursor?: string };
export type InboxApi = {
  list: (filters: Filters) => Promise<Page<Ticket>>; get: (id: string) => Promise<Ticket>;
  messages: (conversationId: string, cursor?: string) => Promise<Page<Message>>;
  claim: (id: string, version: number) => Promise<Ticket>;
  update: (id: string, body: components["schemas"]["TicketUpdate"]) => Promise<Ticket>;
  send: (conversationId: string, body: components["schemas"]["StaffMessageInput"]) => Promise<Message>;
};
const labels: Record<Ticket["status"], string> = { new: "Новая", waiting_specialist: "Ожидает специалиста", in_progress: "В работе", waiting_customer: "Ожидает клиента", resolved: "Решена", closed: "Закрыта" };
const priority: Record<Ticket["priority"], string> = { low: "Низкий", normal: "Обычный", high: "Высокий", urgent: "Срочный" };
const messageAuthor: Record<Message["kind"], string> = {
  internal_note: "Внутренняя заметка", customer: "Клиент", specialist: "Специалист", assistant: "Помощник",
};
const timestamp = new Intl.DateTimeFormat("ru", { dateStyle: "short", timeStyle: "short" });

export function Inbox({ api, active = true, renderTools }: {
  api: InboxApi; active?: boolean; renderTools?: (ticket: Ticket) => ReactNode;
}) {
  const [tickets, setTickets] = useState<Ticket[]>([]); const [cursor, setCursor] = useState<string | null>(null);
  const [filter, setFilter] = useState(""); const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true); const [queueError, setQueueError] = useState("");
  const [ticket, setTicket] = useState<Ticket | null>(null); const [messages, setMessages] = useState<Message[]>([]);
  const [detailLoading, setDetailLoading] = useState(false); const [error, setError] = useState("");
  const [busy, setBusy] = useState(false); const busyRef = useRef(false);
  const [text, setText] = useState(""); const [internal, setInternal] = useState(false);
  const selectedId = useRef<string | null>(null); const queueGeneration = useRef(0);
  const detailGeneration = useRef(0);
  const conversation = useRef<HTMLElement>(null);
  const messageInputId = useId();
  const retry = useRef<{ id: string; text: string; internal: boolean; conversation: string } | null>(null);
  const filters = useCallback((): Filters => ({ ...(filter ? { status: filter } : {}), ...(query.trim() ? { q: query.trim() } : {}) }), [filter, query]);
  const loadQueue = useCallback(async (next?: string) => {
    const generation = ++queueGeneration.current; setLoading(true); setQueueError("");
    try { const page = await api.list({ ...filters(), ...(next ? { cursor: next } : {}) });
      if (generation === queueGeneration.current) { setTickets((previous) => next ? [...previous, ...page.items] : page.items); setCursor(page.next_cursor); }
    } catch { if (generation === queueGeneration.current) setQueueError("Не удалось загрузить очередь."); }
    finally { if (generation === queueGeneration.current) setLoading(false); }
  }, [api, filters]);
  useEffect(() => {
    if (!active) return;
    void loadQueue();
    return () => { queueGeneration.current++; };
  }, [active, loadQueue]);
  async function loadMessages(conversationId: string) {
    const all: Message[] = []; let next: string | undefined; const seen = new Set<string>();
    do { const page = await api.messages(conversationId, next); all.push(...page.items); next = page.next_cursor || undefined;
      if (next && seen.has(next)) throw new Error("Повтор курсора"); if (next) seen.add(next);
    } while (next);
    return all;
  }
  function openConversation(id: string) {
    void select(id);
    if (window.matchMedia?.("(max-width: 60rem)").matches) {
      conversation.current?.focus({ preventScroll: true });
      conversation.current?.scrollIntoView?.({ block: "start" });
    }
  }
  async function select(id: string) {
    const sameTicket = selectedId.current === id && ticket !== null;
    if (sameTicket && busyRef.current) return;
    const generation = ++detailGeneration.current;
    selectedId.current = id;
    setError("");
    setDetailLoading(true);
    if (!sameTicket) {
      setTicket(null);
      setMessages([]);
      retry.current = null;
      setText("");
      setInternal(false);
    }
    try {
      const detail = await api.get(id);
      const history = await loadMessages(detail.conversation_id);
      if (detailGeneration.current === generation) {
        setTicket(detail);
        setMessages(history);
      }
    } catch {
      if (detailGeneration.current === generation) setError("Не удалось загрузить заявку и сообщения.");
    } finally {
      if (detailGeneration.current === generation) setDetailLoading(false);
    }
  }
  function saveTicket(next: Ticket) {
    if (selectedId.current === next.id) setTicket(next);
    setTickets((items) => items.map((item) => item.id === next.id ? next : item));
  }
  async function mutate(action: (current: Ticket) => Promise<Ticket>) {
    if (!ticket || detailLoading || busyRef.current) return; const original = ticket; busyRef.current = true; setBusy(true); setError("");
    try { saveTicket(await action(original)); }
    catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        try { saveTicket(await api.get(original.id)); if (selectedId.current === original.id) setError("Заявка изменилась. Данные обновлены — проверьте назначение и повторите действие при необходимости."); }
        catch { if (selectedId.current === original.id) setError("Заявка изменилась, но обновить её не удалось."); }
      } else if (selectedId.current === original.id) setError("Не удалось обновить заявку.");
    } finally { busyRef.current = false; setBusy(false); }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!ticket || !text.trim() || detailLoading || busyRef.current) return;
    const original = ticket; const content = text; const note = internal;
    const old = retry.current; const attempt = old && old.conversation === original.conversation_id && old.text === content && old.internal === note ? old : { id: crypto.randomUUID(), text: content, internal: note, conversation: original.conversation_id };
    busyRef.current = true; setBusy(true); setError("");
    try { await api.send(original.conversation_id, { client_message_id: attempt.id, text: content, internal: note }); retry.current = null;
      if (selectedId.current === original.id) { setText(""); try { const history = await loadMessages(original.conversation_id); if (selectedId.current === original.id) setMessages(history); } catch { setError("Сообщение отправлено, но не удалось обновить историю."); } }
    } catch { retry.current = attempt; if (selectedId.current === original.id) setError("Не удалось отправить сообщение. Повторите попытку."); }
    finally { busyRef.current = false; setBusy(false); }
  }
  return <section aria-label="Рабочее место специалиста" className="ips-inbox">
    <header className="ips-page-heading">
      <h2>Очередь обращений</h2>
      <p>Откройте заявку, чтобы просмотреть диалог и ответить клиенту.</p>
    </header>
    <div className="ips-inbox-grid">
      <aside className="ips-panel ips-queue" aria-label="Список заявок">
        <header className="ips-queue-heading">
          <h3>Заявки</h3>
          <button type="button" disabled={loading || detailLoading} onClick={() => {
            void loadQueue();
            if (selectedId.current) void select(selectedId.current);
          }}>Обновить</button>
        </header>
        <div className="ips-queue-fields">
          <label>Поиск <input type="search" placeholder="Поиск по обращениям" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
          <label>Статус <select value={filter} onChange={(event) => setFilter(event.target.value)}><option value="">Все статусы</option>
            {Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
        </div>
        {loading && <p className="ips-inline-state" role="status">Загружаем обращения…</p>}
        {queueError && <p className="ips-inline-state" role="alert">{queueError} <button type="button" onClick={() => { void loadQueue(); }}>Повторить</button></p>}
        {!loading && !queueError && tickets.length === 0 && <p className="ips-inline-state">{filter || query ? "Ничего не найдено." : "Обращений пока нет."}</p>}
        {tickets.length > 0 && <ul className="ips-ticket-list">{tickets.map((item) => <li key={item.id}>
          <button type="button" className="ips-ticket-row" aria-pressed={selectedId.current === item.id}
            aria-label={`Заявка ${item.id} — ${labels[item.status]}`} onClick={() => openConversation(item.id)}>
            <span className="ips-ticket-title"><strong>Заявка {item.id.slice(0, 8)}</strong><Icon icon="chevronRight" size="sm" /></span>
            <span className="ips-ticket-meta"><span className="ips-status" data-status={item.status}>{labels[item.status]}</span>
              <time dateTime={item.updated_at}>{timestamp.format(new Date(item.updated_at))}</time></span>
          </button>
        </li>)}</ul>}
        {cursor && <button className="ips-queue-more" type="button" disabled={loading} onClick={() => { void loadQueue(cursor); }}>Показать ещё</button>}
      </aside>

      <section className="ips-panel ips-conversation" ref={conversation} tabIndex={-1} aria-label="Детали обращения">
        {detailLoading && <p className="ips-inline-state" role="status">Загружаем диалог…</p>}
        {error && <p className="ips-notice" role="alert">{error}{!ticket && selectedId.current &&
          <> <button type="button" onClick={() => { if (selectedId.current) void select(selectedId.current); }}>Повторить</button></>}</p>}
        {!ticket && !detailLoading && !error && <div className="ips-empty">
          <span><Icon icon="viewColumns" size="lg" /></span>
          <h3>Откройте обращение</h3>
          <p>Здесь появятся переписка, история и действия по заявке.</p>
        </div>}
        {ticket && <article>
          <header className="ips-ticket-header">
            <div className="ips-ticket-meta"><span className="ips-status" data-status={ticket.status}>{labels[ticket.status]}</span>
              <span>{priority[ticket.priority]} приоритет</span></div>
            <h3 title={ticket.id}>Заявка <span>{ticket.id}</span></h3>
            <p className="ips-ticket-details">Статус: {labels[ticket.status]}. Версия: {ticket.version}. Назначена: {ticket.assignee_id || "никому"}.</p>
            <div className="ips-actions">
              {ticket.status === "waiting_specialist" && <button className="ips-primary" type="button" disabled={busy || detailLoading}
                onClick={() => { void mutate((current) => api.claim(current.id, current.version)); }}>Взять заявку</button>}
              {(["in_progress", "waiting_customer", "resolved"] as const).filter((status) => ticket.status !== status && ticket.status !== "closed" && ticket.status !== "new" && ticket.status !== "waiting_specialist" && ticket.status !== "resolved").map((status) =>
                <button type="button" key={status} disabled={busy || detailLoading} onClick={() => { void mutate((current) => api.update(current.id, { expected_version: current.version, status })); }}>{labels[status]}</button>)}
            </div>
          </header>
          <section className="ips-thread" aria-labelledby="thread-title">
            <h4 id="thread-title">Переписка</h4>
            {messages.length === 0 && <p>Сообщений пока нет.</p>}
            {messages.length > 0 && <ul>{messages.map((message) => <li key={message.id} data-kind={message.kind}>
              <p><strong>{messageAuthor[message.kind]}</strong>: {message.text}</p>
              <time dateTime={message.created_at}>{timestamp.format(new Date(message.created_at))}</time>
            </li>)}</ul>}
          </section>
          <form className="ips-compose" onSubmit={(event) => { void submit(event); }}>
            <label>Тип сообщения <select value={internal ? "internal" : "reply"} onChange={(event) => setInternal(event.target.value === "internal")}>
              <option value="reply">Ответ клиенту</option><option value="internal">Внутренняя заметка</option>
            </select></label>
            <div className="ips-compose-field">
              <label htmlFor={messageInputId}>Текст сообщения</label>
              <textarea id={messageInputId} required rows={3} maxLength={8000} value={text} onChange={(event) => setText(event.target.value)} />
            </div>
            <button className="ips-primary" disabled={busy || detailLoading} type="submit">{internal ? "Сохранить заметку" : "Отправить ответ"}</button>
          </form>
          {renderTools?.(ticket)}
        </article>}
      </section>
    </div>
  </section>;
}
