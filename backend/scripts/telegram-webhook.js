#!/usr/bin/env node
// Registers (or removes) the Telegram bot webhook. Usage, from backend/:
//   npm run telegram:webhook            -> setWebhook to ${PUBLIC_URL}/telegram/webhook with TELEGRAM_WEBHOOK_SECRET
//   npm run telegram:webhook -- info    -> getWebhookInfo
//   npm run telegram:webhook -- delete  -> deleteWebhook
// Reads TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET and PUBLIC_URL from the environment (or .env). Never prints the token.
// Optional TELEGRAM_API_BASE: Bot API proxy base (default https://api.telegram.org).
const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_WEBHOOK_SECRET: secret, PUBLIC_URL: publicUrl } = process.env;
const apiBase = (process.env.TELEGRAM_API_BASE || "").trim().replace(/\/+$/, "") || "https://api.telegram.org";
const action = process.argv[2] ?? "set";
if (!token) {
  console.error("TELEGRAM_BOT_TOKEN is not set");
  process.exit(1);
}
const call = async (method, body) => {
  const res = await fetch(`${apiBase}/bot${token}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
  return res.json();
};
let out;
if (action === "info") out = await call("getWebhookInfo");
else if (action === "delete") out = await call("deleteWebhook", { drop_pending_updates: false });
else {
  if (!secret || !publicUrl || !publicUrl.startsWith("https://")) {
    console.error("Set TELEGRAM_WEBHOOK_SECRET and an https:// PUBLIC_URL first");
    process.exit(1);
  }
  out = await call("setWebhook", {
    url: `${publicUrl.replace(/\/+$/, "")}/telegram/webhook`,
    secret_token: secret,
    allowed_updates: ["message", "callback_query", "pre_checkout_query"],
    max_connections: 20,
  });
}
console.log(JSON.stringify(out, null, 2));
