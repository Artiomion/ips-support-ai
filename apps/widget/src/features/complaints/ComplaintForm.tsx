import { useState, type FormEvent } from "react";
import type { createApiClient } from "../../../../../packages/api-client/src/client";

type Client = ReturnType<typeof createApiClient>;

export function ComplaintForm({ client, conversationId, messageId }: {
  client: Client;
  conversationId: string;
  messageId: string;
}) {
  const [reason, setReason] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");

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

  if (state === "sent") return <p role="status">Жалоба отправлена.</p>;
  return <details>
    <summary>Пожаловаться на ответ</summary>
    <form onSubmit={(event) => { void submit(event); }}>
      <label>Причина жалобы <textarea value={reason} onChange={(event) => setReason(event.target.value)} required maxLength={2000} /></label>{" "}
      <button disabled={state === "sending"}>Отправить жалобу</button>
      {state === "error" && <p role="alert">Не удалось отправить жалобу. Повторите попытку.</p>}
    </form>
  </details>;
}
