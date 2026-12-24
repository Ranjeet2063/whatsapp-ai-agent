import type { AppConfig } from "../config.js";

export interface InteractiveButton {
  id: string;
  title: string;
}

export interface OutgoingWhatsAppResult {
  delivered: boolean;
  dryRun: boolean;
  providerMessageId?: string;
  payload: Record<string, unknown>;
}

export class WhatsAppService {
  constructor(private readonly config: AppConfig) {}

  get isConfigured(): boolean {
    return Boolean(
      this.config.WHATSAPP_ACCESS_TOKEN && this.config.WHATSAPP_PHONE_NUMBER_ID
    );
  }

  private get endpoint(): string {
    return `https://graph.facebook.com/${this.config.WHATSAPP_API_VERSION}/${this.config.WHATSAPP_PHONE_NUMBER_ID}/messages`;
  }

  /**
   * Meta 2026 BSUID (e.g. "NP.2180872409455230") requires `"recipient"` instead of `"to"`.
   */
  private recipientField(target: string): Record<string, string> {
    if (/^[A-Z]{2}\./.test(target)) {
      return { recipient: target };
    }
    return { to: target };
  }

  async sendText(to: string, body: string): Promise<OutgoingWhatsAppResult> {
    const payload = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      ...this.recipientField(to),
      type: "text",
      text: { preview_url: true, body },
    };
    return this.dispatch(payload);
  }

  async sendInteractiveButtons(
    to: string,
    bodyText: string,
    buttons: InteractiveButton[]
  ): Promise<OutgoingWhatsAppResult> {
    // Meta Cloud API allows max 3 reply buttons per message, max 20 chars per title
    const safeButtons = buttons.slice(0, 3).map((b) => ({
      type: "reply",
      reply: {
        id: b.id.slice(0, 64),
        title: b.title.slice(0, 20),
      },
    }));

    const payload = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      ...this.recipientField(to),
      type: "interactive",
      interactive: {
        type: "button",
        body: { text: bodyText },
        action: { buttons: safeButtons },
      },
    };
    return this.dispatch(payload);
  }

  async markAsRead(messageId: string): Promise<void> {
    if (!this.isConfigured || !messageId) return;
    await this.dispatch({
      messaging_product: "whatsapp",
      status: "read",
      message_id: messageId,
    });
  }

  private async dispatch(
    payload: Record<string, unknown>
  ): Promise<OutgoingWhatsAppResult> {
    if (!this.isConfigured) {
      return { delivered: false, dryRun: true, payload };
    }

    const res = await fetch(this.endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.config.WHATSAPP_ACCESS_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`WhatsApp Graph API error (${res.status}): ${errText}`);
    }

    const data = (await res.json()) as { messages?: Array<{ id?: string }> };
    return {
      delivered: true,
      dryRun: false,
      providerMessageId: data.messages?.[0]?.id,
      payload,
    };
  }
}
