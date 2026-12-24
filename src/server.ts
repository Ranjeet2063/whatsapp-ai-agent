import path from "node:path";
import { fileURLToPath } from "node:url";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance } from "fastify";
import { loadConfig, type AppConfig } from "./config.js";
import { registerAdminRoutes } from "./routes/admin.js";
import { registerWebhookRoutes } from "./routes/webhook.js";
import { AiAgentService } from "./services/ai.js";
import { MessageDebouncer } from "./services/debouncer.js";
import { KnowledgeService } from "./services/knowledge.js";
import { PostgresSyncService, resolveSchemaPath } from "./services/pg-store.js";
import { MessagePipeline } from "./services/pipeline.js";
import { RuntimeSettingsService } from "./services/runtime-settings.js";
import { StoreService } from "./services/store.js";
import { TelegramAlertService } from "./services/telegram.js";
import { WhatsAppService } from "./services/whatsapp.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");

export interface AppContext {
  app: FastifyInstance;
  config: AppConfig;
  store: StoreService;
  debouncer: MessageDebouncer;
  pipeline: MessagePipeline;
  pgSync: PostgresSyncService;
}

export function buildApp(overrides?: {
  config?: Partial<AppConfig>;
  persistFile?: string;
  settingsFile?: string;
}): AppContext {
  const baseConfig: AppConfig = {
    ...loadConfig(),
    ...(overrides?.config ?? {}),
  };
  const runtimeSettings = new RuntimeSettingsService(
    baseConfig,
    overrides?.settingsFile ??
      (baseConfig.NODE_ENV === "test"
        ? undefined
        : path.join(projectRoot, "data", "runtime_config.json"))
  );
  const config = runtimeSettings.current;

  const app = Fastify({ logger: config.NODE_ENV !== "test" });

  const knowledge = new KnowledgeService(
    path.join(projectRoot, "knowledge", "company_kb.json"),
    config.NODE_ENV !== "test"
  );
  const store = new StoreService(
    overrides?.persistFile ??
      (config.NODE_ENV === "test"
        ? undefined
        : path.join(projectRoot, "data", "state.json"))
  );
  const pgSync = new PostgresSyncService(
    config.DATABASE_URL,
    config.COMPANY_NAME,
    config.BOOKING_URL,
    resolveSchemaPath(projectRoot)
  );
  const debouncer = new MessageDebouncer(config.DEBOUNCE_MS);
  const ai = new AiAgentService(config, knowledge);
  const whatsapp = new WhatsAppService(config);
  const telegram = new TelegramAlertService(config);
  const pipeline = new MessagePipeline(
    store,
    debouncer,
    ai,
    whatsapp,
    telegram,
    pgSync
  );

  registerWebhookRoutes(app, config, pipeline);
  registerAdminRoutes(
    app,
    config,
    store,
    knowledge,
    pipeline,
    whatsapp,
    pgSync,
    runtimeSettings
  );

  void app.register(fastifyStatic, {
    root: path.join(projectRoot, "public"),
    prefix: "/",
  });

  app.get("/", async (_req, reply) => {
    return reply.sendFile("dashboard.html");
  });

  app.addHook("onClose", async () => {
    debouncer.clearAll();
    await pgSync.close();
  });

  return { app, config, store, debouncer, pipeline, pgSync };
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const { app, config, pgSync } = buildApp();
  Promise.resolve()
    .then(async () => {
      if (pgSync.isEnabled) {
        await pgSync.init();
        console.log("[PostgreSQL] Connected and schema verified.");
      }
      await app.listen({ port: config.PORT, host: "0.0.0.0" });
      console.log(
        `[WhatsApp AI Agent] Running at http://localhost:${config.PORT}`
      );
      console.log(
        `[Webhook Endpoint]  http://localhost:${config.PORT}/webhook/whatsapp`
      );
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
