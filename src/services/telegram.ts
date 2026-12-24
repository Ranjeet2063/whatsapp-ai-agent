import type { AppConfig } from "../config.js";
import type { LeadRecord } from "./store.js";

export class TelegramAlertService {
  constructor(private readonly config: AppConfig) {}

  get isConfigured(): boolean {
    return Boolean(
      this.config.TELEGRAM_BOT_TOKEN && this.config.TELEGRAM_CHAT_ID
    );
  }

  async notifyHotLead(lead: LeadRecord, reason: string): Promise<boolean> {
    if (!this.isConfigured) return false;
    const text = [
      `🔥 *WhatsApp Lead Alert (${lead.score})*`,
      `• *Name:* ${lead.name ?? "Unknown"}`,
      `• *Phone:* \`${lead.phone}\``,
      `• *Service:* ${lead.serviceType ?? "General Inquiry"}`,
      `• *Budget:* ${lead.budget ?? "Not shared yet"}`,
      `• *Timeline:* ${lead.timeline ?? "Not shared yet"}`,
      `• *Note:* ${reason}`,
    ].join("\n");

    const url = `https://api.telegram.org/bot${this.config.TELEGRAM_BOT_TOKEN}/sendMessage`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: this.config.TELEGRAM_CHAT_ID,
        text,
        parse_mode: "Markdown",
      }),
    });
    return res.ok;
  }
}
