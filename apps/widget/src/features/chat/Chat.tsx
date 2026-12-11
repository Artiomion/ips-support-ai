import { Suspense, lazy, useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { Button } from "@astryxdesign/core/Button";
import { ChatLayout, ChatMessageList } from "@astryxdesign/core/Chat";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Heading, Text } from "@astryxdesign/core/Text";
import { createApiClient } from "../../../../../packages/api-client/src/client";
import type { components } from "../../../../../packages/api-client/src/generated";
import { AttachmentPicker, DownloadAttachment, uploadAttachment, type Attachment } from "../attachments/Attachments";
import { ComplaintForm } from "../complaints/ComplaintForm";
import { createPoller, createSender } from "./controller";
import { listConversations } from "../history/api";
import { SupportActions } from "../handoff/SupportActions";
import { createSupportApi } from "../handoff/api";
import { ticketStore } from "../handoff/ticketStore";

type Conversation = components["schemas"]["Conversation"];
type Message = components["schemas"]["PublicMessage"];
type Capabilities = components["schemas"]["Capabilities"];
type Session = components["schemas"]["CurrentPublicSession"];
const speaker = { customer: "Вы", specialist: "Специалист", assistant: "Помощник" };
const historyDate = new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium", timeStyle: "short" });
const AnswerMarkdown = lazy(() => import("./AnswerMarkdown"));

export function Chat({ token, apiOrigin, session, open, initialConversationId }: { token: string; apiOrigin: string; session: Session; open: boolean; initialConversationId?: string }) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selected, setSelected] = useState<string | null>(initialConversationId || null);
  const [historyOpen, setHistoryOpen] = useState(true);
  const historyId = useId();
  const messageId = useId();
  const store = useMemo(() => ticketStore({ apiOrigin, siteOrigin: session.site_origin, widgetId: session.widget_id, customerId: session.customer_id }), [apiOrigin, session.site_origin, session.widget_id, session.customer_id]);
  const [ticketIds, setTicketIds] = useState<Record<string, string>>(() => store.read());
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const client = useMemo(() => createApiClient({ baseUrl: apiOrigin, customerToken: token }), [apiOrigin, token]);
  const supportApi = useMemo(() => createSupportApi(client), [client]);
  const selectedRef = useRef(selected); selectedRef.current = selected;
  const selectionVersion = useRef(0); const reloadVersion = useRef(0);
  const reload = useCallback(async () => {
    const id = selectedRef.current; if (!id) return;
    const selection = selectionVersion.current; const request = ++reloadVersion.current;
    const current = () => selectedRef.current === id && selectionVersion.current === selection && reloadVersion.current === request;
    try {
      const all: Message[] = []; const seen = new Set<string>(); let cursor: string | undefined;
      do {
        const result = await client.get("/api/v1/public/conversations/{conversation_id}/messages", { params: { path: { conversation_id: id }, query: { limit: 100, ...(cursor ? { cursor } : {}) } } });
        if (!result.data) throw new Error("Пустой ответ");
        if (!current()) return;
        all.push(...result.data.items); cursor = result.data.next_cursor || undefined;
        if (cursor && seen.has(cursor)) throw new Error("Повтор курсора");
        if (cursor) seen.add(cursor);
      } while (cursor);
      if (current()) { setMessages(all); setError(""); }
    } catch { if (current()) setError("Не удалось загрузить сообщения."); }
  }, [client]);
  const sender = useMemo(() => createSender(async (content, messageId, attachmentIds) => {
    const id = selected; if (!id) return;
    await client.post("/api/v1/public/conversations/{conversation_id}/messages", { params: { path: { conversation_id: id } }, body: { client_message_id: messageId, text: content, ...(attachmentIds.length ? { attachment_ids: attachmentIds } : {}) } });
    if (selectedRef.current === id) await reload();
  }), [client, reload, selected]);
  useEffect(() => { if (!open || initialConversationId) return; let active = true; listConversations(client).then((items) => { if (active) setConversations((old) => [...old.filter((entry) => !items.some((item) => item.id === entry.id)), ...items]); }).catch(() => { if (active) setError("Не удалось загрузить историю."); }); return () => { active = false; }; }, [client, open, initialConversationId]);
  useEffect(() => {
    if (!open || !selected) return;
    const poller = createPoller(reload); poller.start();
    return () => { selectionVersion.current++; reloadVersion.current++; poller.stop(); };
  }, [open, selected, reload]);
  useEffect(() => {
    if (!open) return;
    let active = true;
    void client.get("/api/v1/public/capabilities").then(({ data }) => {
      if (active && data) setCapabilities(data);
    }).catch(() => {
      if (active) setCapabilities(null);
    });
    return () => { active = false; };
  }, [client, open]);

  async function addAttachment(file: File) {
    if (!selected || uploading || busy) return;
    const selection = selectionVersion.current;
    setUploading(true);
    try {
      const item = await uploadAttachment(client, selected, file);
      if (selection === selectionVersion.current) setAttachments((items) => [...items, item]);
    } finally { setUploading(false); }
  }

  async function newConversation() {
    if (busy || uploading) return; setBusy(true); setError("");
    try {
      const result = await client.post("/api/v1/public/conversations", { body: {} });
      if (!result.data) throw new Error("Пустой ответ");
      setConversations((old) => [result.data!, ...old]);
      setHistoryOpen(false);
      selectConversation(result.data.id);
    } catch { setError("Не удалось создать диалог."); } finally { setBusy(false); }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy || !text.trim()) return;
    const selection = selectionVersion.current; const content = text;
    setBusy(true); setError("");
    try {
      await sender.submit(content, attachments.map((item) => item.id));
      if (selection === selectionVersion.current) {
        setText((current) => current === content ? "" : current);
        setAttachments([]);
      }
    }
    catch { if (selection === selectionVersion.current) setError("Сообщение не отправлено. Повторите попытку."); }
    finally { setBusy(false); }
  }
  function selectConversation(id: string) {
    if (selectedRef.current === id) return;
    selectionVersion.current++;
    setMessages([]);
    setText("");
    setAttachments([]);
    setError("");
    setSelected(id);
  }

  const brandColor = /^#[\da-f]{6}$/i.test(session.color) ? session.color : undefined;
  const brandStyle = { "--ips-widget-site-accent": brandColor } as CSSProperties;
  const composer = selected ? (
    <form className="widget-composer" onSubmit={(event) => { void submit(event); }}>
      <label htmlFor={messageId} className="widget-label">Сообщение</label>
      <HStack gap={2} className="widget-composer-row">
        <input id={messageId} className="widget-input" value={text} onChange={(event) => setText(event.target.value)}
          placeholder="Что произошло?" maxLength={8000} autoComplete="off" required />
        <Button type="submit" variant="primary" className="widget-primary" label="Отправить" isDisabled={busy || uploading} />
      </HStack>
      {capabilities?.vision_supported && capabilities.features.includes("vision") &&
        <AttachmentPicker key={selected} attachments={attachments} busy={busy || uploading}
          upload={addAttachment} onRemove={(id) => setAttachments((items) => items.filter((item) => item.id !== id))} />}
    </form>
  ) : null;

  return (
    <main className="widget" data-continuation={initialConversationId ? "true" : undefined} style={brandStyle}>
      <HStack as="header" gap={3} align="center" className="widget-header">
        <Text as="span" color="inherit" className="widget-monogram" aria-hidden="true">
          {Array.from(session.name.trim())[0]?.toLocaleUpperCase("ru") || "П"}
        </Text>
        <VStack gap={0} className="widget-header-copy">
          <Heading level={1} color="inherit">{session.name}</Heading>
          <Text as="p" type="supporting" color="inherit">{initialConversationId ? "Продолжение диалога" : "Чат поддержки"}</Text>
        </VStack>
      </HStack>
      <ChatLayout density="compact" className="widget-chat-layout" scrollButton={null} composer={composer}>
        <VStack gap={3} className="widget-content">
          {!selected && <Text as="p" color="inherit" className="widget-greeting">{session.greeting}</Text>}
          {!initialConversationId && <VStack as="nav" gap={2} aria-label="Диалоги">
            <HStack gap={2} className="widget-chat-actions">
              <Button className="widget-primary" variant="primary" label="Новая проблема" isDisabled={busy || uploading}
                onClick={() => { void newConversation(); }} />
              {conversations.length > 0 && <Button variant="secondary" label="История диалогов"
                aria-controls={historyId} aria-expanded={historyOpen} onClick={() => setHistoryOpen((value) => !value)} />}
            </HStack>
            {conversations.length > 0 && <ul id={historyId} className="widget-history" role="list" hidden={!historyOpen}>
              {conversations.map((item) => <li key={item.id}>
                <Button variant="ghost" size="sm" className="widget-history-button" isDisabled={uploading}
                  label={`Диалог от ${historyDate.format(new Date(item.created_at))}`}
                  aria-current={selected === item.id ? "true" : undefined} onClick={() => selectConversation(item.id)} />
              </li>)}
            </ul>}
          </VStack>}
          {error && <p className="widget-alert" role="alert">{error}</p>}
          {selected && <>
            <SupportActions key={selected} api={supportApi} conversationId={selected} open={open} restore={!!initialConversationId}
              ticketId={ticketIds[selected] || null}
              botMode={!initialConversationId && conversations.some((item) => item.id === selected && item.mode === "bot" && item.outcome === "unconfirmed") && messages.some((message) => message.kind === "assistant")}
              onAiConfirmed={() => setConversations((items) => items.map((item) => item.id === selected ? { ...item, outcome: "ai_confirmed" } : item))}
              onTicket={(id) => setTicketIds((previous) => {
                const next = { ...previous };
                if (id) next[selected] = id; else delete next[selected];
                store.write(next);
                return next;
              })} />
            <ChatMessageList align="top" density="compact" aria-label="Сообщения" className="widget-message-log">
              <ul className="widget-messages" role="list">
                {messages.map((message) => <li key={message.id} className="widget-message" data-kind={message.kind}>
                  <strong className="widget-speaker">{speaker[message.kind]}</strong>
                  {message.kind === "assistant" ? (
                    <Suspense fallback={message.text}>
                      <AnswerMarkdown>{message.text}</AnswerMarkdown>
                    </Suspense>
                  ) : message.text}
                  {message.sources.map((source) => <small className="widget-source" key={`${source.article_id}-${source.revision}`}>Источник: {source.title}</small>)}
                  {message.attachment_ids?.map((id, index) => <DownloadAttachment key={id} id={id} index={index} client={client} />)}
                  {message.kind === "assistant" && capabilities?.features.includes("complaints") &&
                    <ComplaintForm client={client} conversationId={selected} messageId={message.id} />}
                </li>)}
              </ul>
            </ChatMessageList>
          </>}
        </VStack>
      </ChatLayout>
    </main>
  );
}
