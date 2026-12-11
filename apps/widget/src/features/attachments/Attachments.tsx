import { useId, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { VStack } from "@astryxdesign/core/VStack";
import type { createApiClient } from "../../../../../packages/api-client/src/client";
import type { components } from "../../../../../packages/api-client/src/generated";

type Client = ReturnType<typeof createApiClient>;
export type Attachment = components["schemas"]["Attachment"];
const imageTypes = ["image/jpeg", "image/png", "image/webp"];

export function AttachmentPicker({ attachments, busy, onRemove, upload }: {
  attachments: Attachment[];
  busy: boolean;
  onRemove: (id: string) => void;
  upload: (file: File) => Promise<void>;
}) {
  const [error, setError] = useState("");
  const inputId = useId();

  async function select(file: File) {
    setError("");
    if (!imageTypes.includes(file.type) || file.size === 0 || file.size > 5 * 1024 * 1024) {
      setError("Выберите изображение JPEG, PNG или WebP размером до 5 МиБ.");
      return;
    }
    try {
      await upload(file);
    } catch {
      setError("Не удалось загрузить изображение. Проверьте файл и попробуйте ещё раз.");
    }
  }

  return <VStack gap={1} className="widget-attachments">
    <label htmlFor={inputId} className="widget-file-label" data-disabled={busy || attachments.length >= 4}>
      Прикрепить изображение
      <input id={inputId} className="widget-file-input" type="file" accept={imageTypes.join(",")}
      disabled={busy || attachments.length >= 4}
      onChange={(event) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) void select(file);
      }} />
    </label>
    {error && <p className="widget-alert" role="alert">{error}</p>}
    {attachments.length > 0 && <ul className="widget-upload-list" aria-label="Прикреплённые изображения">{attachments.map((item) =>
      <li key={item.id}>{item.filename} <Button size="sm" variant="ghost" label={`Убрать ${item.filename}`}
        isDisabled={busy} onClick={() => onRemove(item.id)} /></li>
    )}</ul>}
  </VStack>;
}

export async function uploadAttachment(client: Client, conversation_id: string, file: File) {
  const form = new FormData();
  form.set("file", file);
  const { data } = await client.post("/api/v1/public/conversations/{conversation_id}/attachments", {
    params: { path: { conversation_id } }, body: { file: file.name }, bodySerializer: () => form,
  });
  if (!data || data.state !== "ready") throw new Error("Изображение недоступно");
  return data;
}

export function DownloadAttachment({ id, client, index }: { id: string; client: Client; index: number }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function download() {
    if (busy) return;
    setBusy(true);
    setError(false);
    try {
      const { data } = await client.get("/api/v1/public/attachments/{attachment_id}", {
        params: { path: { attachment_id: id } }, parseAs: "blob",
      });
      if (!data) throw new Error("Изображение недоступно");
      const url = URL.createObjectURL(data);
      const link = document.createElement("a");
      link.href = url;
      const extension = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[data.type];
      link.download = `attachment-${index + 1}${extension ? `.${extension}` : ""}`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError(true);
    } finally { setBusy(false); }
  }

  return <VStack gap={1} className="widget-download">
    <Button size="sm" variant="ghost" label={`Скачать изображение ${index + 1}`}
      isDisabled={busy} onClick={() => { void download(); }} />
    {error && <p className="widget-alert" role="alert">Не удалось скачать изображение.</p>}
  </VStack>;
}
