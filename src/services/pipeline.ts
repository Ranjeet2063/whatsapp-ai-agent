import { PerContactRateLimiter } from "../security/rate-limit.js";
import { sanitizeUserMessage } from "../security/webhook.js";
import type { AiAgentService, AiDecision } from "./ai.js";
import type { MessageDebouncer } from "./debouncer.js";
import type { PostgresSyncService } from "./pg-store.js";
import type { StoreService } from "./store.js";
import type { TelegramAlertService } from "./telegram.js";
import type { OutgoingWhatsAppResult, WhatsAppService } from "./whatsapp.js";

export interface IncomingMessageEvent {
  phone: string;
  contactName?: string;
  waMessageId?: string;
  text: string;
}

export interface PipelineOutcome {
  skipped: boolean;
  reason?: string;
  decision?: AiDecision;
  delivery?: OutgoingWhatsAppResult;
}

export class MessagePipeline {
  private readonly rateLimiter: PerContactRateLimiter;

  constructor(
    private readonly store: StoreService,
    private readonly debouncer: MessageDebouncer,
    private readonly ai: AiAgentService,
    private readonly whatsapp: WhatsAppService,
    private readonly telegram: TelegramAlertService,
    private readonly pgSync?: PostgresSyncService,
    rateLimiter?: PerContactRateLimiter
  ) {
    this.rateLimiter = rateLimiter ?? new PerContactRateLimiter(15, 60_000);
  }

  /**
   * Entry point from Meta Webhook: deduplicates, rate-limits, marks read, logs, and enqueues debounced AI processing.
   */
  ingestWebhookMessage(
    event: IncomingMessageEvent,
    onDone?: (outcome: PipelineOutcome) => void
  ): { accepted: boolean; duplicate: boolean; rateLimited?: boolean } {
    if (event.waMessageId && this.store.isDuplicateWaMessage(event.waMessageId)) {
      return { accepted: false, duplicate: true };
    }

    if (!this.rateLimiter.allow(event.phone)) {
      onDone?.({ skipped: true, reason: "rate_limited" });
      return { accepted: false, duplicate: false, rateLimited: true };
    }

    const { text } = sanitizeUserMessage(event.text);
    if (!text) {
      return { accepted: false, duplicate: false };
    }

    const contact = this.store.upsertContact(event.phone, event.contactName);
    const userMsg = this.store.addMessage(
      event.phone,
      "user",
      text,
      event.waMessageId
    );
    void this.pgSync?.syncContact(contact).catch(() => {});
    void this.pgSync?.syncMessage(userMsg).catch(() => {});

    if (event.waMessageId) {
      void this.whatsapp.markAsRead(event.waMessageId).catch(() => {});
    }

    if (!contact.aiEnabled) {
      onDone?.({ skipped: true, reason: "human_takeover_active" });
      return { accepted: true, duplicate: false };
    }

    this.debouncer.enqueue(event.phone, text, async (mergedText) => {
      try {
        const outcome = await this.processMergedMessage(
          event.phone,
          contact.name,
          mergedText
        );
        console.log(
          "[Pipeline] Replied to",
          event.phone,
          "| delivered:",
          outcome.delivery?.delivered,
          "| provider:",
          outcome.decision?.providerUsed
        );
        onDone?.(outcome);
      } catch (err) {
        console.error("[Pipeline] Error replying to", event.phone, err);
      }
    });

    return { accepted: true, duplicate: false };
  }

  /**
   * Immediate synchronous execution (used by Admin Simulator UI and automated tests).
   */
  async processImmediate(event: IncomingMessageEvent): Promise<PipelineOutcome> {
    if (event.waMessageId && this.store.isDuplicateWaMessage(event.waMessageId)) {
      return { skipped: true, reason: "duplicate" };
    }
    if (!this.rateLimiter.allow(event.phone)) {
      return { skipped: true, reason: "rate_limited" };
    }
    const { text } = sanitizeUserMessage(event.text);
    if (!text) {
      return { skipped: true, reason: "empty" };
    }

    const contact = this.store.upsertContact(event.phone, event.contactName);
    const userMsg = this.store.addMessage(
      event.phone,
      "user",
      text,
      event.waMessageId
    );
    void this.pgSync?.syncContact(contact).catch(() => {});
    void this.pgSync?.syncMessage(userMsg).catch(() => {});

    if (!contact.aiEnabled) {
      return { skipped: true, reason: "human_takeover_active" };
    }

    return this.processMergedMessage(event.phone, contact.name, text);
  }

  private async processMergedMessage(
    phone: string,
    contactName: string,
    mergedText: string
  ): Promise<PipelineOutcome> {
    const contact = this.store.getContact(phone);
    if (contact && !contact.aiEnabled) {
      return { skipped: true, reason: "human_takeover_active" };
    }

    const { text, flaggedInjection } = sanitizeUserMessage(mergedText);
    const history = this.store.getRecentMessages(phone, 10);

    const decision = await this.ai.generateReply({
      userMessage: text,
      contactName,
      history,
      flaggedInjection,
    });

    if (decision.leadPatch) {
      const lead = this.store.upsertLead(phone, {
        ...decision.leadPatch,
        status: decision.handoffToHuman ? "QUALIFIED" : "NEW",
      });
      void this.pgSync?.syncLead(lead).catch(() => {});
      if (lead.score === "HOT" || decision.handoffToHuman) {
        void this.telegram
          .notifyHotLead(lead, decision.handoffReason ?? "Qualified WhatsApp lead")
          .catch(() => {});
      }
    }

    if (decision.handoffToHuman) {
      const paused = this.store.setAiEnabled(phone, false);
      void this.pgSync?.syncContact(paused).catch(() => {});
    }

    const delivery = decision.buttons
      ? await this.whatsapp.sendInteractiveButtons(
          phone,
          decision.replyText,
          decision.buttons
        )
      : await this.whatsapp.sendText(phone, decision.replyText);

    const assistantMsg = this.store.addMessage(
      phone,
      "assistant",
      decision.replyText
    );
    void this.pgSync?.syncMessage(assistantMsg).catch(() => {});

    return { skipped: false, decision, delivery };
  }
}
