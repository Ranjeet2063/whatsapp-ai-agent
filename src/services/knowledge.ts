import fs from "node:fs";
import path from "node:path";

export interface ServiceItem {
  id: string;
  title: string;
  keywords: string[];
  summary: string;
  starting_price: string;
  timeline: string;
}

export interface FaqItem {
  q: string;
  a: string;
}

export interface CompanyKnowledgeBase {
  company: {
    name: string;
    location: string;
    working_hours: string;
    portfolio: string;
    booking_url: string;
    email: string;
  };
  services: ServiceItem[];
  faqs: FaqItem[];
  guardrails: string[];
}

export class KnowledgeService {
  private kb: CompanyKnowledgeBase;
  private readonly kbPath: string;

  constructor(
    kbPath?: string,
    private readonly persistToDisk: boolean = true
  ) {
    this.kbPath =
      kbPath ?? path.resolve(process.cwd(), "knowledge", "company_kb.json");
    this.kb = JSON.parse(
      fs.readFileSync(this.kbPath, "utf8")
    ) as CompanyKnowledgeBase;
  }

  getAll(): CompanyKnowledgeBase {
    return this.kb;
  }

  update(nextKb: CompanyKnowledgeBase): void {
    this.kb = nextKb;
    if (this.persistToDisk) {
      fs.writeFileSync(this.kbPath, JSON.stringify(nextKb, null, 2), "utf8");
    }
  }

  /**
   * Word-boundary weighted retriever (fast local fallback when pgvector is not configured).
   * Prevents substring collisions like "whatsapp" falsely matching "app".
   */
  retrieveContext(query: string): {
    matchedServices: ServiceItem[];
    matchedFaqs: FaqItem[];
    promptContext: string;
  } {
    const q = query.toLowerCase();
    const scored = this.kb.services
      .map((svc) => {
        let hits = 0;
        for (const kw of svc.keywords) {
          const escaped = kw.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          const rx = new RegExp(`\\b${escaped}\\b`, "i");
          if (rx.test(q)) hits += kw.includes(" ") ? 2 : 1;
        }
        if (q.includes(svc.title.toLowerCase())) hits += 3;
        return { svc, hits };
      })
      .filter((item) => item.hits > 0)
      .sort((a, b) => b.hits - a.hits);

    const matchedServices = scored.map((item) => item.svc);
    const servicesToInclude =
      matchedServices.length > 0 ? matchedServices : this.kb.services;

    const matchedFaqs = this.kb.faqs.filter((faq) => {
      const words = faq.q.toLowerCase().split(/\W+/).filter((w) => w.length > 3);
      return words.some((w) => q.includes(w));
    });

    const lines: string[] = [
      `Company: ${this.kb.company.name} (${this.kb.company.location})`,
      `Hours: ${this.kb.company.working_hours}`,
      `Portfolio: ${this.kb.company.portfolio}`,
      `Booking Link: ${this.kb.company.booking_url}`,
      "",
      "Relevant Services:",
      ...servicesToInclude.map(
        (s) =>
          `- ${s.title}: ${s.summary} | Pricing: ${s.starting_price} | Timeline: ${s.timeline}`
      ),
    ];

    if (matchedFaqs.length > 0) {
      lines.push("", "FAQs:");
      for (const f of matchedFaqs) {
        lines.push(`Q: ${f.q}\nA: ${f.a}`);
      }
    }

    lines.push("", "Strict Guardrails:", ...this.kb.guardrails.map((g) => `- ${g}`));

    return {
      matchedServices,
      matchedFaqs,
      promptContext: lines.join("\n"),
    };
  }
}
