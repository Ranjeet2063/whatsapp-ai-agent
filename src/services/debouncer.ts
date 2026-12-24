/**
 * Per-contact message debouncer.
 * When a WhatsApp user sends 3 quick messages ("Hi", "Website chahiye", "Price?"),
 * buffers them for `delayMs` and fires a single merged callback.
 */
export class MessageDebouncer {
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly buffers = new Map<string, string[]>();

  constructor(private readonly delayMs: number) {}

  enqueue(
    key: string,
    message: string,
    onFlush: (mergedMessage: string) => Promise<void> | void
  ): void {
    const existing = this.buffers.get(key) ?? [];
    existing.push(message);
    this.buffers.set(key, existing);

    const prevTimer = this.timers.get(key);
    if (prevTimer) {
      clearTimeout(prevTimer);
    }

    if (this.delayMs <= 0) {
      const merged = (this.buffers.get(key) ?? []).join("\n");
      this.buffers.delete(key);
      void onFlush(merged);
      return;
    }

    const timer = setTimeout(() => {
      this.timers.delete(key);
      const merged = (this.buffers.get(key) ?? []).join("\n");
      this.buffers.delete(key);
      void onFlush(merged);
    }, this.delayMs);

    this.timers.set(key, timer);
  }

  clearAll(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
    this.buffers.clear();
  }
}
