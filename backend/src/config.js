import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const bool = (v, d = false) => (v === undefined || v === "" ? d : /^(1|true|yes|on)$/i.test(v));
const int = (v, d) => {
  const n = parseInt(v ?? "", 10);
  return Number.isFinite(n) ? n : d;
};

export function loadModels(file) {
  const path = resolve(file || "./models.json");
  const json = JSON.parse(readFileSync(path, "utf8"));
  if (!json.models || !json.models[json.default]) throw new Error(`models file ${path}: "default" must name a model`);
  return json;
}

/** Build config from environment variables (see .env.example). */
export function configFromEnv(env = process.env) {
  return {
    port: int(env.PORT, 8787),
    publicUrl: env.PUBLIC_URL || `http://localhost:${int(env.PORT, 8787)}`,
    dbPath: env.DB_PATH || "./data/kora.db",
    freeTokens: int(env.FREE_TOKENS, 10000),
    freeGrantsPerDevice: int(env.FREE_GRANTS_PER_DEVICE, 1),
    provider: env.PROVIDER || "mock",
    upstreamBaseUrl: env.UPSTREAM_BASE_URL || "https://api.deepseek.com/v1",
    upstreamApiKey: env.UPSTREAM_API_KEY || "",
    models: loadModels(env.MODELS_FILE),
    maxOutputTokens: int(env.MAX_OUTPUT_TOKENS, 4000),
    emailTransport: env.EMAIL_TRANSPORT || "console",
    // SMTP (EMAIL_TRANSPORT=smtp). SMTP_SECURE defaults to true for port 465 (implicit TLS), false otherwise (STARTTLS).
    smtp: {
      host: env.SMTP_HOST || "",
      port: int(env.SMTP_PORT, 465),
      secure: bool(env.SMTP_SECURE, int(env.SMTP_PORT, 465) === 465),
      user: env.SMTP_USER || "",
      pass: env.SMTP_PASS || "",
      from: env.EMAIL_FROM || "",
    },
    devExposeCodes: bool(env.DEV_EXPOSE_CODES, false),
    devicePepper: env.DEVICE_PEPPER || "dev-pepper",
    adminToken: env.ADMIN_TOKEN || "",
    sessionDays: int(env.SESSION_DAYS, 60),
    // Card payments (Prodamus). All empty = card payments report "not configured".
    prodamus: {
      payformUrl: env.PRODAMUS_PAYFORM_URL || "",
      secretKey: env.PRODAMUS_SECRET_KEY || "",
      sys: env.PRODAMUS_SYS || "",
      demoMode: bool(env.PRODAMUS_DEMO_MODE, false),
    },
    // Telegram Stars bot
    telegram: {
      botToken: env.TELEGRAM_BOT_TOKEN || "",
      botUsername: (env.TELEGRAM_BOT_USERNAME || "").replace(/^@/, ""),
      webhookSecret: env.TELEGRAM_WEBHOOK_SECRET || "",
      // Optional Bot API proxy base (e.g. a Cloudflare Worker URL); trailing slashes are stripped
      apiBase: (env.TELEGRAM_API_BASE || "").trim().replace(/\/+$/, "") || "https://api.telegram.org",
      // How the bot answers updates: "webhook" = reply in the webhook HTTP response (default), "api" = direct Bot API calls
      replyMode: (env.TELEGRAM_REPLY_MODE || "").trim().toLowerCase() === "api" ? "api" : "webhook",
    },
  };
}
