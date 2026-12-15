/**
 * Telegram Stars (currency XTR) through a bot. Digital goods are paid in Stars; no provider token is needed.
 * Docs: https://core.telegram.org/bots/payments-stars
 *
 * - The webhook (POST /telegram/webhook) is protected by the secret token header X-Telegram-Bot-Api-Secret-Token.
 * - Account linking: the signed-in user asks POST /billing/telegram/link for a one-time code and opens
 *   https://t.me/<bot>?start=<code>; the bot binds that Telegram user to the Kora account.
 * - Purchases: the plugin asks for an invoice link (createInvoiceLink, payload = our order number), or the linked
 *   user taps /buy in the bot (sendInvoice). pre_checkout_query is validated, successful_payment credits the order once.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { balanceOf } from "../db.js";
import { PACKAGES, PaymentError, closeOrder, createOrder, creditOrder, getOrder, notConfigured, packageById } from "../payments.js";

const LINK_TTL_MS = 15 * 60 * 1000;
const sha = (s) => createHash("sha256").update(s).digest("hex");

export function createTelegram(config, fetchFn = globalThis.fetch) {
  const c = config.telegram ?? {};
  const configured = !!(c.botToken && c.webhookSecret);
  let username = c.botUsername || "";
  const apiBase = (c.apiBase || "https://api.telegram.org").replace(/\/+$/, "");

  async function call(method, params = {}) {
    if (!c.botToken) throw notConfigured("Telegram Stars");
    const res = await fetchFn(`${apiBase}/bot${c.botToken}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
    });
    const json = await res.json().catch(() => ({}));
    if (!json.ok) throw new PaymentError(502, `Telegram ${method} failed: ${json.description ?? res.status}`, "telegram_error");
    return json.result;
  }

  return {
    name: "telegram-stars",
    configured,
    call,
    async botUsername() {
      if (!username) username = (await call("getMe")).username ?? "";
      return username;
    },
    verifySecret(headerValue) {
      const a = Buffer.from(String(headerValue ?? ""));
      const b = Buffer.from(c.webhookSecret || "");
      return configured && a.length === b.length && timingSafeEqual(a, b);
    },
  };
}

const invoiceFields = (pkg, orderNum) => ({
  title: `Kora Learning: ${pkg.tokens.toLocaleString("en-US")} tokens`,
  description: `Token package "${pkg.id}" for the Kora Learning plugin (Obsidian). Preliminary price.`,
  payload: orderNum,
  provider_token: "", // Stars need no provider token
  currency: "XTR",
  prices: [{ label: `${pkg.tokens.toLocaleString("en-US")} tokens`, amount: pkg.priceStars }],
});

/** Invoice link for the plugin / web page: opens in Telegram and pays the order of the signed-in user. */
export async function createStarsCheckout({ db, tg, user, pkg }) {
  if (!tg.configured) throw notConfigured("Telegram Stars");
  const orderNum = createOrder(db, { user, pkg, provider: "telegram-stars", amount: pkg.priceStars, currency: "XTR" });
  const url = await tg.call("createInvoiceLink", invoiceFields(pkg, orderNum));
  return { orderNum, url };
}

/** One-time code binding a Telegram account to this Kora account. */
export async function createLinkCode({ db, tg, user }) {
  if (!tg.configured) throw notConfigured("Telegram Stars");
  const code = randomBytes(12).toString("base64url");
  db.prepare("DELETE FROM telegram_links WHERE user_id = ? OR expires_at < ?").run(user.id, Date.now());
  db.prepare("INSERT INTO telegram_links (code_hash, user_id, expires_at) VALUES (?, ?, ?)").run(sha(code), user.id, Date.now() + LINK_TTL_MS);
  const bot = await tg.botUsername();
  return { code, deepLink: bot ? `https://t.me/${bot}?start=${code}` : null, bot, expiresInSeconds: LINK_TTL_MS / 1000 };
}

export const telegramLinked = (db, userId) => !!db.prepare("SELECT 1 FROM telegram_accounts WHERE user_id = ?").get(userId);

const HELP = "Kora Learning bot. Open the plugin settings or the Kora web page, press \"Link Telegram\" and follow the link to connect your account. Then use /buy to pay with Telegram Stars and /balance to see your tokens.";

/** Handle one Telegram update. Throws only on internal errors (Telegram will then retry the delivery). */
export async function handleUpdate({ update, db, tg, log = console }) {
  const say = async (chatId, text, extra = {}) => {
    try {
      await tg.call("sendMessage", { chat_id: chatId, text, ...extra });
    } catch (e) {
      log.error?.("telegram sendMessage failed", e.message);
    }
  };
  const accountOf = (tgUserId) => {
    const row = db.prepare("SELECT u.* FROM telegram_accounts t JOIN users u ON u.id = t.user_id WHERE t.tg_user_id = ?").get(String(tgUserId));
    return row ?? null;
  };

  // ---- pre-checkout: confirm within 10 s that the order is valid
  if (update.pre_checkout_query) {
    const q = update.pre_checkout_query;
    const order = getOrder(db, q.invoice_payload);
    let error = "";
    if (!order || order.provider !== "telegram-stars") error = "Order not found. Please start the purchase again.";
    else if (order.status === "paid") error = "This order is already paid.";
    else if (q.currency !== "XTR" || Number(q.total_amount) !== Number(order.amount)) error = "The price changed. Please start the purchase again.";
    await tg.call("answerPreCheckoutQuery", error ? { pre_checkout_query_id: q.id, ok: false, error_message: error } : { pre_checkout_query_id: q.id, ok: true });
    return { handled: "pre_checkout", ok: !error };
  }

  // ---- successful payment: credit tokens (idempotent)
  const sp = update.message?.successful_payment;
  if (sp) {
    const chatId = update.message.chat?.id ?? update.message.from?.id;
    const order = getOrder(db, sp.invoice_payload);
    if (!order || order.provider !== "telegram-stars" || sp.currency !== "XTR" || Number(sp.total_amount) !== Number(order.amount)) {
      log.error?.("telegram payment does not match an order, needs manual review", sp.telegram_payment_charge_id);
      await say(chatId, "We received your payment but could not match it to an order. Please contact support and quote this payment id: " + sp.telegram_payment_charge_id);
      return { handled: "payment", credited: false, mismatch: true };
    }
    const r = creditOrder(db, order.order_num, { externalId: sp.telegram_payment_charge_id, paidAmount: sp.total_amount, paidCurrency: "XTR" });
    if (r.credited) await say(chatId, `Thank you! +${order.tokens.toLocaleString("en-US")} tokens. Balance: ${r.balance.toLocaleString("en-US")}.`);
    return { handled: "payment", credited: r.credited };
  }

  // ---- callback buttons from /buy
  if (update.callback_query) {
    const cq = update.callback_query;
    const m = /^buy:(\w+)$/.exec(cq.data ?? "");
    await tg.call("answerCallbackQuery", { callback_query_id: cq.id }).catch(() => {});
    const user = accountOf(cq.from.id);
    const pkg = m && packageById(m[1]);
    if (!user) {
      await say(cq.from.id, HELP);
      return { handled: "callback", ok: false };
    }
    if (!pkg) return { handled: "callback", ok: false };
    const orderNum = createOrder(db, { user, pkg, provider: "telegram-stars", amount: pkg.priceStars, currency: "XTR" });
    try {
      await tg.call("sendInvoice", { chat_id: cq.from.id, ...invoiceFields(pkg, orderNum) });
    } catch (e) {
      closeOrder(db, orderNum, "failed");
      throw e;
    }
    return { handled: "callback", ok: true, orderNum };
  }

  // ---- messages / commands
  const msg = update.message;
  if (msg?.text && msg.from) {
    const chatId = msg.chat?.id ?? msg.from.id;
    const [cmd, arg] = msg.text.trim().split(/\s+/, 2);
    const command = cmd.split("@")[0].toLowerCase();
    if (command === "/start" && arg) {
      const row = db.prepare("SELECT * FROM telegram_links WHERE code_hash = ? AND expires_at > ?").get(sha(arg), Date.now());
      if (!row) {
        await say(chatId, "This link code is invalid or expired. Create a new one in the plugin settings.");
        return { handled: "start", linked: false };
      }
      db.exec("BEGIN");
      try {
        db.prepare("DELETE FROM telegram_accounts WHERE user_id = ?").run(row.user_id);
        db.prepare("INSERT INTO telegram_accounts (tg_user_id, user_id, linked_at) VALUES (?, ?, ?) ON CONFLICT(tg_user_id) DO UPDATE SET user_id = excluded.user_id, linked_at = excluded.linked_at").run(String(msg.from.id), row.user_id, Date.now());
        db.prepare("DELETE FROM telegram_links WHERE code_hash = ?").run(row.code_hash);
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
      const user = db.prepare("SELECT email FROM users WHERE id = ?").get(row.user_id);
      await say(chatId, `Linked to ${user.email}. Use /buy to pay with Telegram Stars.`);
      return { handled: "start", linked: true };
    }
    if (command === "/start" || command === "/help") {
      await say(chatId, HELP);
      return { handled: "help" };
    }
    const user = accountOf(msg.from.id);
    if (command === "/balance") {
      await say(chatId, user ? `Balance: ${balanceOf(db, user.id).toLocaleString("en-US")} tokens (${user.email}).` : HELP);
      return { handled: "balance" };
    }
    if (command === "/buy") {
      if (!user) {
        await say(chatId, HELP);
        return { handled: "buy", ok: false };
      }
      await say(chatId, "Choose a token package (preliminary prices):", {
        reply_markup: { inline_keyboard: PACKAGES.map((p) => [{ text: `${p.tokens.toLocaleString("en-US")} tokens: ${p.priceStars} \u2B50`, callback_data: `buy:${p.id}` }]) },
      });
      return { handled: "buy", ok: true };
    }
  }
  return { handled: "ignored" };
}
