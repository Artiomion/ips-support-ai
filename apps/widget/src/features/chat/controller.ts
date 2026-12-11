export function createPoller(update: () => Promise<void>) {
  let timer: ReturnType<typeof setTimeout> | undefined; let active = false;
  async function tick() { try { await update(); } finally { if (active) timer = setTimeout(() => { void tick(); }, 3000); } }
  return { start() { if (!active) { active = true; void tick(); } }, stop() { active = false; if (timer) clearTimeout(timer); timer = undefined; } };
}

export function createSender(send: (text: string, messageId: string, attachments: string[]) => Promise<void>) {
  let busy = false;
  let retry: { text: string; id: string; attachments: string[] } | undefined;

  return {
    async submit(text: string, attachments: string[] = []) {
      if (busy || !text.trim()) return;
      busy = true;
      const sameAttachments = retry?.attachments.length === attachments.length
        && attachments.every((id, index) => retry?.attachments[index] === id);
      const item = retry?.text === text && sameAttachments
        ? retry : { text, id: crypto.randomUUID(), attachments };
      try {
        await send(item.text, item.id, item.attachments);
        retry = undefined;
      } catch (error) {
        retry = item;
        throw error;
      } finally { busy = false; }
    },
  };
}
