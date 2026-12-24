import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  ADMIN_API_KEY: z.string().default("dev-admin-key"),

  WHATSAPP_VERIFY_TOKEN: z.string().default("my_verify_token_2026"),
  WHATSAPP_ACCESS_TOKEN: z.string().default(""),
  WHATSAPP_PHONE_NUMBER_ID: z.string().default(""),
  WHATSAPP_APP_SECRET: z.string().default(""),
  WHATSAPP_API_VERSION: z.string().default("v21.0"),

  AI_PROVIDER: z.enum(["gemini", "openai", "fallback"]).default("gemini"),
  GEMINI_API_KEY: z.string().default(""),
  GEMINI_MODEL: z.string().default("gemini-3.5-flash-lite"),
  OPENAI_API_KEY: z.string().default(""),
  OPENAI_MODEL: z.string().default("gpt-4o-mini"),
  OPENAI_BASE_URL: z.string().default("https://api.openai.com/v1"),

  DATABASE_URL: z.string().default(""),
  DEBOUNCE_MS: z.coerce.number().int().min(0).default(2500),

  TELEGRAM_BOT_TOKEN: z.string().default(""),
  TELEGRAM_CHAT_ID: z.string().default(""),

  COMPANY_NAME: z.string().default("Ranjeet Tech Solutions"),
  BOOKING_URL: z.string().default("https://cal.com/your-company/discovery"),
  PORTFOLIO_URL: z.string().default("https://ranjeet2063.github.io"),
});

export type AppConfig = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return envSchema.parse(env);
}
