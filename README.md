# WhatsApp AI Auto-Reply & Lead Automation Agent (Option B)

Production-grade TypeScript backend built on the **Official Meta WhatsApp Business Cloud API** for IT companies & agencies.

## Features
- **100% Official Meta Cloud API** (`GET`/`POST /webhook/whatsapp`) with constant-time **HMAC-SHA256** signature verification and duplicate `wa_message_id` filtering.
- **2.5s Smart Debouncer** — merges rapid consecutive client messages into a single coherent AI reply.
- **Multilingual AI Brain** (Gemini 2.5 Flash / GPT-4o-mini + instant zero-key local fallback) grounded in `knowledge/company_kb.json`.
- **Automatic Lead Qualification & CRM** — extracts service type, budget, timeline, scores leads (`COLD`/`WARM`/`HOT`), and fires instant **Telegram alerts**.
- **1-Click Human Takeover** — built-in Live Admin Dashboard & Simulator at `http://localhost:3000`.
- **Multi-Tenant PostgreSQL + `pgvector` Ready** (`sql/schema.sql` + `docker-compose.yml`).

## Quick Start (Local)
```powershell
copy .env.example .env
npm install
npm test
npm run dev
```
Open **`http://localhost:3000`** to test the live WhatsApp Simulator, Human Takeover switch, and Leads CRM immediately!

## Connect Real WhatsApp Number (Meta Cloud API)
1. Go to `developers.facebook.com` -> Create App -> Add **WhatsApp**.
2. Copy **Phone Number ID**, **Permanent System User Token**, and **App Secret** into `.env`.
3. Add your `GEMINI_API_KEY` (or `OPENAI_API_KEY`) and optional `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID`.
4. Deploy with Docker (`docker compose up -d`) behind HTTPS (Nginx / Caddy / Railway / Render) and set Meta Webhook URL to `https://your-domain.com/webhook/whatsapp`.
