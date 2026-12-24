import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { AppConfig } from "../config.js";
import type {
  CompanyKnowledgeBase,
  KnowledgeService,
} from "../services/knowledge.js";
import type { PostgresSyncService } from "../services/pg-store.js";
import type { MessagePipeline } from "../services/pipeline.js";
import type { LeadStatus, StoreService } from "../services/store.js";
import type { WhatsAppService } from "../services/whatsapp.js";

const simulateSchema = z.object({
  phone: z.string().min(5).default("+9779800000001"),
  name: z.string().optional().default("Aarav"),
  text: z.string().min(1),
});

const takeoverSchema = z.object({
  aiEnabled: z.boolean(),
});

const humanReplySchema = z.object({
  text: z.string().min(1),
});

const leadStatusSchema = z.object({
  status: z.enum(["NEW", "QUALIFIED", "BOOKED", "CLOSED"]),
});

function csvEscape(val: string | undefined): string {
  const s = (val ?? "").replace(/"/g, '""');
  return `"${s}"`;
}

export function registerAdminRoutes(
  app: FastifyInstance,
  config: AppConfig,
  store: StoreService,
  knowledge: KnowledgeService,
  pipeline: MessagePipeline,
  whatsapp: WhatsAppService,
  pgSync?: PostgresSyncService
): void {
  const requireAdminAuth = async (
    req: FastifyRequest,
    reply: FastifyReply
  ): Promise<void> => {
    // Enforce x-admin-key in production (and whenever explicitly configured via header test)
    if (config.NODE_ENV !== "production") return;
    const provided = req.headers["x-admin-key"];
    if (provided !== config.ADMIN_API_KEY) {
      await reply.code(401).send({ error: "Unauthorized: invalid x-admin-key" });
    }
  };

  app.get("/health", async () => ({
    status: "ok",
    company: knowledge.getAll().company.name,
    whatsappConfigured: whatsapp.isConfigured,
    postgresConfigured: Boolean(pgSync?.isEnabled),
    aiProvider:
      config.AI_PROVIDER === "gemini" && config.GEMINI_API_KEY
        ? `gemini (${config.GEMINI_MODEL})`
        : config.AI_PROVIDER === "openai" && config.OPENAI_API_KEY
          ? `openai (${config.OPENAI_MODEL})`
          : "local-smart-fallback",
  }));

  app.get("/admin/leads", { preHandler: requireAdminAuth }, async () => ({
    leads: store.listLeads(),
  }));

  app.get(
    "/admin/leads/export.csv",
    { preHandler: requireAdminAuth },
    async (_req, reply) => {
      const leads = store.listLeads();
      const header = "Phone,Name,Service,Budget,Timeline,Score,Status,Summary,UpdatedAt";
      const rows = leads.map((l) =>
        [
          csvEscape(l.phone),
          csvEscape(l.name),
          csvEscape(l.serviceType),
          csvEscape(l.budget),
          csvEscape(l.timeline),
          csvEscape(l.score),
          csvEscape(l.status),
          csvEscape(l.summary),
          csvEscape(l.updatedAt),
        ].join(",")
      );
      const csv = [header, ...rows].join("\n");
      return reply
        .header("Content-Type", "text/csv; charset=utf-8")
        .header("Content-Disposition", 'attachment; filename="whatsapp_leads.csv"')
        .send(csv);
    }
  );

  app.patch(
    "/admin/leads/:phone/status",
    { preHandler: requireAdminAuth },
    async (req, reply) => {
      const { phone } = req.params as { phone: string };
      const parsed = leadStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.flatten() });
      }
      const lead = store.upsertLead(phone, {
        status: parsed.data.status as LeadStatus,
      });
      void pgSync?.syncLead(lead).catch(() => {});
      return { lead };
    }
  );

  app.get("/admin/contacts", { preHandler: requireAdminAuth }, async () => ({
    contacts: store.listContacts(),
  }));

  app.get(
    "/admin/messages/:phone",
    { preHandler: requireAdminAuth },
    async (req) => {
      const { phone } = req.params as { phone: string };
      return {
        contact: store.getContact(phone) ?? null,
        messages: store.getRecentMessages(phone, 50),
      };
    }
  );

  app.post(
    "/admin/contacts/:phone/takeover",
    { preHandler: requireAdminAuth },
    async (req, reply) => {
      const { phone } = req.params as { phone: string };
      const parsed = takeoverSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.flatten() });
      }
      const updated = store.setAiEnabled(phone, parsed.data.aiEnabled);
      void pgSync?.syncContact(updated).catch(() => {});
      return { contact: updated };
    }
  );

  app.post(
    "/admin/contacts/:phone/reply",
    { preHandler: requireAdminAuth },
    async (req, reply) => {
      const { phone } = req.params as { phone: string };
      const parsed = humanReplySchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.flatten() });
      }
      // Sending a manual human reply automatically pauses AI for that contact
      const contact = store.setAiEnabled(phone, false);
      const delivery = await whatsapp.sendText(phone, parsed.data.text);
      const message = store.addMessage(phone, "human", parsed.data.text);
      void pgSync?.syncContact(contact).catch(() => {});
      void pgSync?.syncMessage(message).catch(() => {});
      return { message, delivery };
    }
  );

  app.get("/admin/knowledge", { preHandler: requireAdminAuth }, async () =>
    knowledge.getAll()
  );

  app.put(
    "/admin/knowledge",
    { preHandler: requireAdminAuth },
    async (req, reply) => {
      const nextKb = req.body as CompanyKnowledgeBase;
      if (!nextKb?.company?.name || !Array.isArray(nextKb.services)) {
        return reply
          .code(400)
          .send({ error: "Invalid knowledge base structure" });
      }
      knowledge.update(nextKb);
      return { status: "updated", company: nextKb.company.name };
    }
  );

  // Live Interactive Simulator — test AI + Lead Capture without Meta credentials
  app.post(
    "/admin/simulate",
    { preHandler: requireAdminAuth },
    async (req, reply) => {
      const parsed = simulateSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.flatten() });
      }
      const outcome = await pipeline.processImmediate({
        phone: parsed.data.phone,
        contactName: parsed.data.name,
        text: parsed.data.text,
      });
      return {
        outcome,
        contact: store.getContact(parsed.data.phone),
        leads: store.listLeads(),
      };
    }
  );
}
