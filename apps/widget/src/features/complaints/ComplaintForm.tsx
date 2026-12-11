import { useId, useState, type FormEvent } from "react";
import { Button } from "@astryxdesign/core/Button";
import { VStack } from "@astryxdesign/core/Layout";
import type { createApiClient } from "../../../../../packages/api-client/src/client";

type Client = ReturnType<typeof createApiClient>;

export function ComplaintForm({ client, conversationId, messageId }: {
  client: Client;
  conversationId: string;
  messageId: string;
}) {
  const [reason, setReason] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const reasonId = useId();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!reason.trim() || state === "sending" || state === "sent") return;
    setState("sending");
    try {
      await client.post("/api/v1/public/conversations/{conversation_id}/complaints", {
        params: { path: { conversation_id: conversationId } },
        body: { message_id: messageId, reason: reason.trim() },
      });
      setState("sent");
    } catch { setState("error"); }
  }

  if (state === "sent") return <p className="widget-notice" role="status">Жалоба отправлена.</p>;
  return <details className="widget-complaint">
    <summary>Пожаловаться на ответ</summary>
    <form onSubmit={(event) => { void submit(event); }}>
      <VStack gap={2}>
        <label htmlFor={reasonId} className="widget-label">Причина жалобы</label>
        <textarea id={reasonId} className="widget-input" value={reason} onChange={(event) => setReason(event.target.value)}
          required maxLength={2000} rows={2} />
        <Button type="submit" size="sm" label="Отправить жалобу" isDisabled={state === "sending"} />
        {state === "error" && <p className="widget-alert" role="alert">Не удалось отправить жалобу. Повторите попытку.</p>}
      </VStack>
    </form>
  </details>;
}
