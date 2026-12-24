# 5-Minute No-Code Deploy Guide (For Non-Technical Clients)

Deploy your 24/7 WhatsApp AI Auto-Reply & Lead CRM with **zero coding and zero terminal commands**.

---

## Option 1: 1-Click Cloud Deploy on Render.com (Recommended — Free HTTPS)

1. Push this folder to a private GitHub repository.
2. Go to **[dashboard.render.com](https://dashboard.render.com)** -> click **New +** -> **Blueprint**.
3. Select your GitHub repository -> Render automatically detects `render.yaml` and sets up:
   - Your live HTTPS server (`https://your-app.onrender.com`)
   - Your PostgreSQL database
   - Auto-generated secure `ADMIN_API_KEY` and `WHATSAPP_VERIFY_TOKEN`
4. Paste your **Gemini API Key** (free from [aistudio.google.com](https://aistudio.google.com)) and click **Apply**.
5. Wait ~2 minutes -> open your live URL -> go to the **Setup & Go-Live** tab!

---

## Option 2: 1-Click Deploy on Railway.app

1. Go to **[railway.app](https://railway.app)** -> **New Project** -> **Deploy from GitHub Repo**.
2. Select this repo -> Railway automatically uses `railway.json` + `Dockerfile`.
3. Click **Generate Domain** in Settings -> open your live URL -> configure keys in the **Setup & Go-Live** tab!

---

## Option 3: Connect Official WhatsApp Number (3 Minutes)

1. Open **[developers.facebook.com](https://developers.facebook.com)** -> Create App -> **Business** -> Add **WhatsApp**.
2. Copy **Phone Number ID**, **Permanent Access Token**, and **App Secret** (from App Settings -> Basic).
3. Open your live dashboard -> **Setup & Go-Live** tab -> paste those 3 fields -> click **Save & Apply Live**!
4. In Meta WhatsApp -> **Configuration -> Webhook**, paste:
   - **Callback URL:** `https://YOUR-LIVE-DOMAIN/webhook/whatsapp`
   - **Verify Token:** *(Copy from Setup & Go-Live tab)*
   - Subscribe to **`messages`** field -> Click **Verify and Save**!

Done! Send "Hi" to your WhatsApp Business number and watch it reply automatically in < 3 seconds.

---

## Option 4: Local Office PC Demo (Zero Setup)

Just double-click **`START_BOT.bat`** — it starts the server and opens **`http://localhost:3000`** automatically!
