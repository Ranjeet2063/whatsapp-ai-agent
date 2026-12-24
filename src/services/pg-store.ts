import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import type {
  ChatMessage,
  ContactRecord,
  LeadRecord,
  MessageRole,
} from "./store.js";

const { Pool } = pg;

/**
 * Production PostgreSQL mirror/storage helper.
 * When DATABASE_URL is configured, automatically runs sql/schema.sql on boot
 * and persists contacts, messages, and leads into PostgreSQL alongside fast local reads.
 */
export class PostgresSyncService {
  private pool: pg.Pool | null = null;
  private readonly tenantId = "default";

  constructor(
    private readonly databaseUrl: string,
    private readonly companyName: string,
    private readonly bookingUrl: string,
    private readonly schemaPath: string
  ) {}

  get isEnabled(): boolean {
    return Boolean(this.databaseUrl);
  }

  async init(): Promise<boolean> {
    if (!this.databaseUrl) return false;
    this.pool = new Pool({ connectionString: this.databaseUrl });
    const schemaSql = fs.readFileSync(this.schemaPath, "utf8");
    // Execute core tables; skip pgvector extension error if host Postgres lacks pgvector
    try {
      await this.pool.query(schemaSql);
    } catch {
      const withoutVector = schemaSql
        .replace(/CREATE EXTENSION IF NOT EXISTS vector;/gi, "")
        .replace(/embedding\s+vector\(\d+\),?/gi, "embedding TEXT,");
      await this.pool.query(withoutVector);
    }
    await this.pool.query(
      `INSERT INTO tenants (id, name, booking_url)
       VALUES ($1, $2, $3)
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, booking_url = EXCLUDED.booking_url`,
      [this.tenantId, this.companyName, this.bookingUrl]
    );
    return true;
  }

  async syncContact(contact: ContactRecord): Promise<void> {
    if (!this.pool) return;
    await this.pool.query(
      `INSERT INTO contacts (tenant_id, phone, name, language, ai_enabled, last_seen)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (tenant_id, phone) DO UPDATE
       SET name = EXCLUDED.name, ai_enabled = EXCLUDED.ai_enabled, last_seen = EXCLUDED.last_seen`,
      [
        this.tenantId,
        contact.phone,
        contact.name,
        contact.language,
        contact.aiEnabled,
        contact.lastSeen,
      ]
    );
  }

  async syncMessage(msg: ChatMessage): Promise<void> {
    if (!this.pool) return;
    await this.pool.query(
      `INSERT INTO messages (tenant_id, phone, wa_message_id, role, body, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (wa_message_id) DO NOTHING`,
      [
        this.tenantId,
        msg.phone,
        msg.waMessageId ?? null,
        msg.role as MessageRole,
        msg.body,
        msg.createdAt,
      ]
    );
  }

  async syncLead(lead: LeadRecord): Promise<void> {
    if (!this.pool) return;
    await this.pool.query(
      `INSERT INTO leads (tenant_id, phone, name, service_type, budget, timeline, summary, score, status, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (tenant_id, phone) DO UPDATE
       SET name = COALESCE(EXCLUDED.name, leads.name),
           service_type = COALESCE(EXCLUDED.service_type, leads.service_type),
           budget = COALESCE(EXCLUDED.budget, leads.budget),
           timeline = COALESCE(EXCLUDED.timeline, leads.timeline),
           summary = COALESCE(EXCLUDED.summary, leads.summary),
           score = EXCLUDED.score,
           status = EXCLUDED.status,
           updated_at = EXCLUDED.updated_at`,
      [
        this.tenantId,
        lead.phone,
        lead.name ?? null,
        lead.serviceType ?? null,
        lead.budget ?? null,
        lead.timeline ?? null,
        lead.summary ?? null,
        lead.score,
        lead.status,
        lead.updatedAt,
      ]
    );
  }

  async close(): Promise<void> {
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
    }
  }
}

export function resolveSchemaPath(projectRoot: string): string {
  return path.join(projectRoot, "sql", "schema.sql");
}
