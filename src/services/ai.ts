import type { AppConfig } from "../config.js";
import type { KnowledgeService } from "./knowledge.js";
import type { ChatMessage, LeadScore } from "./store.js";
import type { InteractiveButton } from "./whatsapp.js";

export interface AiDecision {
  replyText: string;
  buttons?: InteractiveButton[];
  leadPatch?: {
    name?: string;
    serviceType?: string;
    budget?: string;
    timeline?: string;
    summary?: string;
    score?: LeadScore;
  };
  handoffToHuman?: boolean;
  handoffReason?: string;
  providerUsed: "gemini" | "openai" | "local-fallback";
}

export class AiAgentService {
  constructor(
    private readonly config: AppConfig,
    private readonly knowledge: KnowledgeService
  ) {}

  async generateReply(params: {
    userMessage: string;
    contactName: string;
    history: ChatMessage[];
    flaggedInjection: boolean;
  }): Promise<AiDecision> {
    const { userMessage, contactName, history, flaggedInjection } = params;

    if (flaggedInjection) {
      return {
        replyText: `Namaste ${contactName}! Main sirf ${this.config.COMPANY_NAME} ki IT services, pricing, portfolio aur project inquiry mein help kar sakta hoon. Aapko kaunsi service chahiye?`,
        buttons: defaultServiceButtons(),
        providerUsed: "local-fallback",
      };
    }

    const { promptContext } = this.knowledge.retrieveContext(userMessage);
    const systemPrompt = buildSystemPrompt(this.config, promptContext);

    if (this.config.AI_PROVIDER === "gemini" && this.config.GEMINI_API_KEY) {
      try {
        return await this.callGemini(systemPrompt, history, userMessage);
      } catch (err) {
        console.error("[AI] Gemini fallback triggered:", err);
      }
    }

    if (this.config.AI_PROVIDER === "openai" && this.config.OPENAI_API_KEY) {
      try {
        return await this.callOpenAI(systemPrompt, history, userMessage);
      } catch (err) {
        console.error("[AI] OpenAI fallback triggered:", err);
      }
    }

    return this.localSmartFallback(userMessage, contactName, history);
  }

  private async callGemini(
    systemPrompt: string,
    history: ChatMessage[],
    userMessage: string
  ): Promise<AiDecision> {
    const historyBlock = history
      .slice(-8)
      .map((m) => `${m.role === "user" ? "Client" : "Assistant"}: ${m.body}`)
      .join("\n");
    const fullInput = [
      historyBlock ? `Conversation so far:\n${historyBlock}\n` : "",
      `Latest Client Message: ${userMessage}`,
    ].join("\n");

    // Supports the official Gemini Interactions API (/v1beta/interactions + x-goog-api-key),
    // including gemini-3.5-flash-lite and gemini-4-hydrogen.
    const res = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/interactions",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": this.config.GEMINI_API_KEY,
        },
        body: JSON.stringify({
          model: this.config.GEMINI_MODEL,
          system_instruction: systemPrompt,
          input: fullInput,
        }),
      }
    );

    if (!res.ok) {
      throw new Error(`Gemini Interactions HTTP ${res.status}: ${await res.text()}`);
    }

    const data = (await res.json()) as {
      outputs?: Array<{ text?: string; type?: string }>;
      output?: string;
      text?: string;
    };
    const raw =
      data.outputs?.find((o) => typeof o.text === "string")?.text ??
      data.output ??
      data.text ??
      "";
    return parseStructuredDecision(extractJsonObject(raw), "gemini");
  }

  private async callOpenAI(
    systemPrompt: string,
    history: ChatMessage[],
    userMessage: string
  ): Promise<AiDecision> {
    const baseUrl = this.config.OPENAI_BASE_URL.replace(/\/+$/, "");
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.config.OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: this.config.OPENAI_MODEL,
        temperature: 0.3,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: systemPrompt },
          ...history.slice(-8).map((m) => ({
            role: m.role === "user" ? "user" : "assistant",
            content: m.body,
          })),
          { role: "user", content: userMessage },
        ],
      }),
    });

    if (!res.ok) {
      throw new Error(`OpenAI-compatible HTTP ${res.status}: ${await res.text()}`);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const raw = data.choices?.[0]?.message?.content ?? "";
    return parseStructuredDecision(extractJsonObject(raw), "openai");
  }

  /**
   * Smart deterministic fallback so the bot works immediately for local demos & tests
   * even before GEMINI_API_KEY / OPENAI_API_KEY is added.
   */
  private localSmartFallback(
    userMessage: string,
    contactName: string,
    history: ChatMessage[]
  ): AiDecision {
    const q = userMessage.toLowerCase();
    const isHinglish =
      /(chahiye|banwana|kya|kitna|paisa|baat|batao|karna|namaste|kati|cha|huncha)/i.test(
        q
      );
    const kb = this.knowledge.getAll();
    const { matchedServices } = this.knowledge.retrieveContext(userMessage);

    // 1. Human handoff intent
    if (
      /(human|owner|sales|call|talk to|baat karni|meeting|schedule|phone call)/i.test(
        q
      )
    ) {
      return {
        replyText: isHinglish
          ? `Bilkul ${contactName}! Maine hamari senior team ko alert bhej diya hai — ab aapko direct insaan reply karenge.\n\nAap turant 15-min call bhi book kar sakte ho: ${kb.company.booking_url}`
          : `Sure ${contactName}! I've alerted our technical lead and paused auto-replies so a team member can speak with you directly.\n\nYou can also book a quick 15-min call here: ${kb.company.booking_url}`,
        handoffToHuman: true,
        handoffReason: "Client requested human/call",
        leadPatch: {
          score: "HOT",
          summary: userMessage.slice(0, 200),
        },
        providerUsed: "local-fallback",
      };
    }

    // 2. Budget / Timeline extraction
    const budgetMatch = userMessage.match(
      /(npr|rs\.?|usd|\$)\s?[\d,]+k?|\b\d{2,3}k\b/i
    );
    const timelineMatch = userMessage.match(
      /\b\d+\s?(days?|weeks?|months?|din|hafte|mahine)\b/i
    );

    if (matchedServices.length > 0 || budgetMatch || timelineMatch) {
      const svc = matchedServices[0];
      const serviceTitle = svc?.title ?? "Custom IT Solution";
      const priceLine = svc
        ? `Starting range: ${svc.starting_price} (${svc.timeline}).`
        : "";
      const score: LeadScore = budgetMatch || timelineMatch ? "HOT" : "WARM";

      const replyText = isHinglish
        ? `Great! *${serviceTitle}* mein hum aapki poori help kar sakte hain.\n${priceLine}\n\nAccurate quote ke liye bas 2 chhoti cheezein bata dein:\n1. Approx budget kya socha hai?\n2. Kab tak live chahiye?`
        : `Great! We specialize in *${serviceTitle}*.\n${priceLine}\n\nTo prepare an accurate quote, could you share:\n1. Your approximate budget?\n2. Target launch timeline?`;

      return {
        replyText,
        leadPatch: {
          serviceType: serviceTitle,
          budget: budgetMatch?.[0],
          timeline: timelineMatch?.[0],
          summary: userMessage.slice(0, 220),
          score,
        },
        providerUsed: "local-fallback",
      };
    }

    // 3. Portfolio inquiry
    if (/(portfolio|work|projects|demo|github|examples)/i.test(q)) {
      return {
        replyText: isHinglish
          ? `Aap hamara live work aur case studies yahan dekh sakte ho: ${kb.company.portfolio}\n\nAap kis type ka project plan kar rahe ho?`
          : `You can explore our portfolio and shipped work here: ${kb.company.portfolio}\n\nWhich type of solution are you looking to build?`,
        buttons: defaultServiceButtons(),
        providerUsed: "local-fallback",
      };
    }

    // 4. First greeting / general menu
    const isFirstTurn = history.length <= 1;
    const greeting = isHinglish
      ? `Namaste ${contactName}! *${kb.company.name}* mein aapka swagat hai.\n\nAapko kis IT solution mein help chahiye? Neeche option choose karein ya seedha apna requirement likh dein:`
      : `Hi ${contactName}! Welcome to *${kb.company.name}*.\n\nHow can we help you today? Pick a service below or tell us what you'd like to build:`;

    return {
      replyText: isFirstTurn
        ? greeting
        : isHinglish
          ? `Thanks! Thoda detail mein batayein ki aapko Website/App, WhatsApp AI Automation, ya Security/Web3 mein kya banwana hai?`
          : `Thanks for reaching out! Could you share a bit more about whether you need a Website/App, AI Automation, or Web3/Security service?`,
      buttons: defaultServiceButtons(),
      providerUsed: "local-fallback",
    };
  }
}

function defaultServiceButtons(): InteractiveButton[] {
  return [
    { id: "svc_web_app", title: "Website / App" },
    { id: "svc_ai_bot", title: "AI / WhatsApp Bot" },
    { id: "svc_human", title: "Talk to Team" },
  ];
}

function buildSystemPrompt(config: AppConfig, knowledgeContext: string): string {
  return [
    `You are the official 24/7 WhatsApp Business AI assistant for ${config.COMPANY_NAME}.`,
    "Use ONLY the company knowledge below. Never invent discounts, fake timelines, or unverified claims.",
    "Always reply in the exact language/style the user writes in (English, Nepali, Roman Nepali, Hindi, or Hinglish).",
    "Keep WhatsApp replies crisp (2-5 short lines max) and ask at most 1-2 clarifying questions to qualify leads (service, budget, timeline).",
    "",
    knowledgeContext,
    "",
    "Respond ONLY as valid JSON matching this schema:",
    `{
  "replyText": "string (concise WhatsApp reply)",
  "showServiceButtons": false,
  "handoffToHuman": false,
  "handoffReason": "optional string",
  "leadPatch": {
    "serviceType": "optional string",
    "budget": "optional string",
    "timeline": "optional string",
    "summary": "optional short summary",
    "score": "COLD | WARM | HOT"
  }
}`,
  ].join("\n");
}

function extractJsonObject(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) return fenced[1].trim();
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start !== -1 && end > start) {
    return trimmed.slice(start, end + 1);
  }
  return trimmed;
}

function parseStructuredDecision(
  raw: string,
  providerUsed: "gemini" | "openai"
): AiDecision {
  const parsed = JSON.parse(raw) as {
    replyText?: string;
    showServiceButtons?: boolean;
    handoffToHuman?: boolean;
    handoffReason?: string;
    leadPatch?: AiDecision["leadPatch"];
  };

  return {
    replyText: parsed.replyText?.trim() || "Thanks for messaging! How can we help you today?",
    buttons: parsed.showServiceButtons ? defaultServiceButtons() : undefined,
    handoffToHuman: Boolean(parsed.handoffToHuman),
    handoffReason: parsed.handoffReason,
    leadPatch: parsed.leadPatch,
    providerUsed,
  };
}
