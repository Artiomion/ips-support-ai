export function createPoller(update: () => Promise<void>) {
  let timer: ReturnType<typeof setTimeout> | undefined; let active = false;
  async function tick() { try { await update(); } finally { if (active) timer = setTimeout(() => { void tick(); }, 3000); } }
  return { start() { if (!active) { active = true; void tick(); } }, stop() { active = false; if (timer) clearTimeout(timer); timer = undefined; } };
}

export function createSender(send: (text: string, messageId: string) => Promise<void>) {
  let busy = false;
  let retry: { text: string; id: string } | undefined;
  return { async submit(text: string) {
    if (busy || !text.trim()) return;
    busy = true;
    const item = retry?.text === text ? retry : { text, id: crypto.randomUUID() };
    try { await send(item.text, item.id); retry = undefined; }
    catch (error) { retry = item; throw error; }
    finally { busy = false; }
  } };
}
