import type { FastifyInstance } from "fastify";
import type { AppConfig } from "../config.js";
import { verifyMetaSignature } from "../security/webhook.js";
import type { MessagePipeline } from "../services/pipeline.js";

interface MetaWebhookBody {
  object?: string;
  entry?: Array<{
    changes?: Array<{
      value?: {
        contacts?: Array<{
          wa_id?: string;
          user_id?: string;
          profile?: { name?: string; username?: string };
        }>;
        messages?: Array<{
          id?: string;
          from?: string;
          from_user_id?: string;
          type?: string;
          text?: { body?: string };
          interactive?: {
            button_reply?: { id?: string; title?: string };
            list_reply?: { id?: string; title?: string };
          };
        }>;
      };
    }>;
  }>;
}

export function registerWebhookRoutes(
  app: FastifyInstance,
  config: AppConfig,
  pipeline: MessagePipeline
): void {
  // Capture raw Buffer alongside JSON parsing for HMAC-SHA256 verification
  app.addContentTypeParser(
    "application/json",
    { parseAs: "buffer" },
    (req, body: Buffer, done) => {
      (req as unknown as { rawBody?: Buffer }).rawBody = body;
      try {
        const json = body.length ? JSON.parse(body.toString("utf8")) : {};
        done(null, json);
      } catch (err) {
        done(err as Error, undefined);
      }
    }
  );

  // Meta Webhook Verification Challenge
  app.get("/webhook/whatsapp", async (req, reply) => {
    const query = req.query as Record<string, string | undefined>;
    const mode = query["hub.mode"];
    const token = query["hub.verify_token"];
    const challenge = query["hub.challenge"];

    if (mode === "subscribe" && token === config.WHATSAPP_VERIFY_TOKEN && challenge) {
      return reply.code(200).type("text/plain").send(challenge);
    }
    return reply.code(403).send({ error: "Invalid verify token" });
  });

  // Incoming Meta WhatsApp Messages
  app.post("/webhook/whatsapp", async (req, reply) => {
    const rawBody = (req as unknown as { rawBody?: Buffer }).rawBody ?? Buffer.from("");
    const sig = req.headers["x-hub-signature-256"] as string | undefined;

    if (!verifyMetaSignature(rawBody, sig, config.WHATSAPP_APP_SECRET)) {
      return reply.code(401).send({ error: "Invalid webhook signature" });
    }

    const payload = req.body as MetaWebhookBody;
    app.log.info(
      {
        object: payload?.object,
        entries: payload?.entry?.length ?? 0,
        sample: JSON.stringify(payload).slice(0, 1200),
      },
      "[Webhook] Received Meta payload"
    );
    let acceptedCount = 0;

    for (const entry of payload.entry ?? []) {
      for (const change of entry.changes ?? []) {
        const value = change.value;
        const profileName =
          value?.contacts?.[0]?.profile?.name ??
          value?.contacts?.[0]?.profile?.username;
        for (const msg of value?.messages ?? []) {
          // Support both traditional phone numbers (`from`) and Meta 2026 BSUIDs (`from_user_id`, e.g. NP.2180...)
          const phone = msg.from ?? msg.from_user_id ?? value?.contacts?.[0]?.user_id;
          if (!phone) continue;

          const text =
            msg.text?.body ??
            msg.interactive?.button_reply?.title ??
            msg.interactive?.list_reply?.title ??
            "";

          if (!text) continue;

          const res = pipeline.ingestWebhookMessage({
            phone,
            contactName: profileName,
            waMessageId: msg.id,
            text,
          });
          if (res.accepted) acceptedCount++;
        }
      }
    }

    // Always return 200 OK quickly per Meta's 5-second webhook SLA
    return reply.code(200).send({ status: "ok", accepted: acceptedCount });
  });
}
