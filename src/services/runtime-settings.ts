import fs from "node:fs";
import path from "node:path";
import type { AppConfig } from "../config.js";

export type MutableSettingKey =
  | "COMPANY_NAME"
  | "BOOKING_URL"
  | "PORTFOLIO_URL"
  | "WHATSAPP_VERIFY_TOKEN"
  | "WHATSAPP_ACCESS_TOKEN"
  | "WHATSAPP_PHONE_NUMBER_ID"
  | "WHATSAPP_APP_SECRET"
  | "AI_PROVIDER"
  | "GEMINI_API_KEY"
  | "GEMINI_MODEL"
  | "OPENAI_API_KEY"
  | "OPENAI_MODEL"
  | "TELEGRAM_BOT_TOKEN"
  | "TELEGRAM_CHAT_ID";

export type RuntimeSettingsPatch = Partial<Pick<AppConfig, MutableSettingKey>>;

const SECRET_KEYS: MutableSettingKey[] = [
  "WHATSAPP_ACCESS_TOKEN",
  "WHATSAPP_APP_SECRET",
  "GEMINI_API_KEY",
  "OPENAI_API_KEY",
  "TELEGRAM_BOT_TOKEN",
];

function maskSecret(value: string): string {
  if (!value) return "";
  if (value.length <= 8) return "********";
  return `${value.slice(0, 4)}...${value.slice(-4)}`;
}

/**
 * Allows non-technical users to configure API keys and company info from the browser
 * Setup Wizard and apply changes immediately without editing .env or restarting.
 */
export class RuntimeSettingsService {
  private readonly config: AppConfig;
  private readonly persistPath?: string;

  constructor(baseConfig: AppConfig, persistPath?: string) {
    this.config = { ...baseConfig };
    this.persistPath = persistPath;

    if (persistPath && fs.existsSync(persistPath)) {
      try {
        const saved = JSON.parse(
          fs.readFileSync(persistPath, "utf8")
        ) as RuntimeSettingsPatch;
        Object.assign(this.config, saved);
      } catch {
        // Ignore malformed local override
      }
    }
  }

  get current(): AppConfig {
    return this.config;
  }

  getMaskedSummary(): Record<string, string | boolean> {
    return {
      COMPANY_NAME: this.config.COMPANY_NAME,
      BOOKING_URL: this.config.BOOKING_URL,
      PORTFOLIO_URL: this.config.PORTFOLIO_URL,
      WHATSAPP_VERIFY_TOKEN: this.config.WHATSAPP_VERIFY_TOKEN,
      WHATSAPP_PHONE_NUMBER_ID: this.config.WHATSAPP_PHONE_NUMBER_ID,
      AI_PROVIDER: this.config.AI_PROVIDER,
      GEMINI_MODEL: this.config.GEMINI_MODEL,
      OPENAI_MODEL: this.config.OPENAI_MODEL,
      TELEGRAM_CHAT_ID: this.config.TELEGRAM_CHAT_ID,
      WHATSAPP_ACCESS_TOKEN_SET: Boolean(this.config.WHATSAPP_ACCESS_TOKEN),
      WHATSAPP_ACCESS_TOKEN_MASKED: maskSecret(this.config.WHATSAPP_ACCESS_TOKEN),
      WHATSAPP_APP_SECRET_SET: Boolean(this.config.WHATSAPP_APP_SECRET),
      GEMINI_API_KEY_SET: Boolean(this.config.GEMINI_API_KEY),
      GEMINI_API_KEY_MASKED: maskSecret(this.config.GEMINI_API_KEY),
      OPENAI_API_KEY_SET: Boolean(this.config.OPENAI_API_KEY),
      OPENAI_API_KEY_MASKED: maskSecret(this.config.OPENAI_API_KEY),
      TELEGRAM_BOT_TOKEN_SET: Boolean(this.config.TELEGRAM_BOT_TOKEN),
    };
  }

  update(patch: RuntimeSettingsPatch): Record<string, string | boolean> {
    const cleaned: RuntimeSettingsPatch = {};
    for (const [k, v] of Object.entries(patch) as Array<
      [MutableSettingKey, string | undefined]
    >) {
      if (v === undefined) continue;
      // Do not overwrite an existing secret with an empty string from a blank UI field
      if (SECRET_KEYS.includes(k) && v.trim() === "") continue;
      (cleaned as Record<string, string>)[k] = v.trim();
    }

    Object.assign(this.config, cleaned);

    if (this.persistPath) {
      fs.mkdirSync(path.dirname(this.persistPath), { recursive: true });
      const toSave: RuntimeSettingsPatch = {
        COMPANY_NAME: this.config.COMPANY_NAME,
        BOOKING_URL: this.config.BOOKING_URL,
        PORTFOLIO_URL: this.config.PORTFOLIO_URL,
        WHATSAPP_VERIFY_TOKEN: this.config.WHATSAPP_VERIFY_TOKEN,
        WHATSAPP_ACCESS_TOKEN: this.config.WHATSAPP_ACCESS_TOKEN,
        WHATSAPP_PHONE_NUMBER_ID: this.config.WHATSAPP_PHONE_NUMBER_ID,
        WHATSAPP_APP_SECRET: this.config.WHATSAPP_APP_SECRET,
        AI_PROVIDER: this.config.AI_PROVIDER,
        GEMINI_API_KEY: this.config.GEMINI_API_KEY,
        GEMINI_MODEL: this.config.GEMINI_MODEL,
        OPENAI_API_KEY: this.config.OPENAI_API_KEY,
        OPENAI_MODEL: this.config.OPENAI_MODEL,
        TELEGRAM_BOT_TOKEN: this.config.TELEGRAM_BOT_TOKEN,
        TELEGRAM_CHAT_ID: this.config.TELEGRAM_CHAT_ID,
      };
      fs.writeFileSync(
        this.persistPath,
        JSON.stringify(toSave, null, 2),
        "utf8"
      );
    }

    return this.getMaskedSummary();
  }
}
