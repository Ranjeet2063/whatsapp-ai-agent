import fs from "node:fs";
import path from "node:path";

export type MessageRole = "user" | "assistant" | "human";
export type LeadScore = "COLD" | "WARM" | "HOT";
export type LeadStatus = "NEW" | "QUALIFIED" | "BOOKED" | "CLOSED";

export interface ContactRecord {
  phone: string;
  name: string;
  language: string;
  aiEnabled: boolean;
  lastSeen: string;
}

export interface ChatMessage {
  id: string;
  waMessageId?: string;
  phone: string;
  role: MessageRole;
  body: string;
  createdAt: string;
}

export interface LeadRecord {
  phone: string;
  name?: string;
  serviceType?: string;
  budget?: string;
  timeline?: string;
  summary?: string;
  score: LeadScore;
  status: LeadStatus;
  updatedAt: string;
}

interface PersistedState {
  contacts: Record<string, ContactRecord>;
  messages: ChatMessage[];
  leads: Record<string, LeadRecord>;
  seenWaIds: string[];
}

/**
 * Clean storage service with local JSON persistence out of the box.
 * Ready to swap directly onto PostgreSQL using sql/schema.sql when DATABASE_URL is set.
 */
export class StoreService {
  private state: PersistedState = {
    contacts: {},
    messages: [],
    leads: {},
    seenWaIds: [],
  };
  private seenSet = new Set<string>();
  private readonly persistFile?: string;

  constructor(persistFile?: string) {
    this.persistFile = persistFile;
    if (persistFile && fs.existsSync(persistFile)) {
      try {
        const parsed = JSON.parse(
          fs.readFileSync(persistFile, "utf8")
        ) as PersistedState;
        this.state = parsed;
        this.seenSet = new Set(parsed.seenWaIds ?? []);
      } catch {
        // Start clean on corrupted dev cache
      }
    }
  }

  private flush(): void {
    if (!this.persistFile) return;
    fs.mkdirSync(path.dirname(this.persistFile), { recursive: true });
    this.state.seenWaIds = Array.from(this.seenSet).slice(-5000);
    fs.writeFileSync(
      this.persistFile,
      JSON.stringify(this.state, null, 2),
      "utf8"
    );
  }

  isDuplicateWaMessage(waMessageId: string): boolean {
    if (!waMessageId) return false;
    if (this.seenSet.has(waMessageId)) return true;
    this.seenSet.add(waMessageId);
    this.flush();
    return false;
  }

  upsertContact(phone: string, name?: string): ContactRecord {
    const now = new Date().toISOString();
    const existing = this.state.contacts[phone];
    if (existing) {
      if (name && (!existing.name || existing.name === "Client")) {
        existing.name = name;
      }
      existing.lastSeen = now;
      this.flush();
      return existing;
    }
    const created: ContactRecord = {
      phone,
      name: name || "Client",
      language: "auto",
      aiEnabled: true,
      lastSeen: now,
    };
    this.state.contacts[phone] = created;
    this.flush();
    return created;
  }

  getContact(phone: string): ContactRecord | undefined {
    return this.state.contacts[phone];
  }

  listContacts(): ContactRecord[] {
    return Object.values(this.state.contacts).sort((a, b) =>
      b.lastSeen.localeCompare(a.lastSeen)
    );
  }

  setAiEnabled(phone: string, enabled: boolean): ContactRecord {
    const contact = this.upsertContact(phone);
    contact.aiEnabled = enabled;
    this.flush();
    return contact;
  }

  addMessage(
    phone: string,
    role: MessageRole,
    body: string,
    waMessageId?: string
  ): ChatMessage {
    const msg: ChatMessage = {
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      waMessageId,
      phone,
      role,
      body,
      createdAt: new Date().toISOString(),
    };
    this.state.messages.push(msg);
    this.upsertContact(phone);
    this.flush();
    return msg;
  }

  getRecentMessages(phone: string, limit = 10): ChatMessage[] {
    return this.state.messages
      .filter((m) => m.phone === phone)
      .slice(-limit);
  }

  upsertLead(
    phone: string,
    patch: Partial<Omit<LeadRecord, "phone" | "updatedAt">>
  ): LeadRecord {
    const existing = this.state.leads[phone];
    const merged: LeadRecord = {
      phone,
      name: patch.name ?? existing?.name ?? this.state.contacts[phone]?.name,
      serviceType: patch.serviceType ?? existing?.serviceType,
      budget: patch.budget ?? existing?.budget,
      timeline: patch.timeline ?? existing?.timeline,
      summary: patch.summary ?? existing?.summary,
      score: patch.score ?? existing?.score ?? "WARM",
      status: patch.status ?? existing?.status ?? "NEW",
      updatedAt: new Date().toISOString(),
    };
    this.state.leads[phone] = merged;
    this.flush();
    return merged;
  }

  listLeads(): LeadRecord[] {
    return Object.values(this.state.leads).sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt)
    );
  }
}
