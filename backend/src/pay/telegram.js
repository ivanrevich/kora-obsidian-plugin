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
      if (!username) {
        // Outbound calls may fail (server in Russia); fall back to an empty username instead of breaking the request.
        try {
          username = (await call("getMe")).username ?? "";
        } catch {
          return "";
        }
      }
      return username;
    },
    verifySecret(headerValue) {
      const a = Buffer.from(String(headerValue ?? ""));
      const b = Buffer.from(c.webhookSecret || "");
      return configured && a.length === b.length && timingSafeEqual(a, b);
    },
  };
}

/** Bot language: Russian for ru/uk/be/kk (incl. "ru-RU" etc.), English otherwise. */
export function botLang(languageCode) {
  const base = String(languageCode ?? "").toLowerCase().split(/[-_]/)[0];
  return ["ru", "uk", "be", "kk"].includes(base) ? "ru" : "en";
}

const T = {
  en: {
    locale: "en-US",
    tokens: "tokens",
    help: "Kora Learning bot. Open the plugin settings or the Kora web page, press \"Link Telegram\" and follow the link to connect your account. Then use /buy to pay with Telegram Stars and /balance to see your tokens.",
    linkFirst: "Link your Kora account first: open the plugin settings or the Kora web page, press \"Link Telegram\" and follow the link. Then send /buy.",
    badCode: "This link code is invalid or expired. Create a new one in the plugin settings.",
    linked: (email) => "Linked to " + email + ". Use /buy to pay with Telegram Stars.",
    balance: (n, email) => "Balance: " + n + " tokens (" + email + ").",
    choose: "Choose a token package (preliminary prices):",
    invoiceTitle: (n) => "Kora Learning: " + n + " tokens",
    invoiceDesc: (id) => 'Token package "' + id + '" for the Kora Learning plugin (Obsidian). Preliminary price.',
    thanks: (n, bal) => "Thank you! +" + n + " tokens. Balance: " + bal + ".",
    mismatch: (id) => "We received your payment but could not match it to an order. Please contact support and quote this payment id: " + id,
    orderNotFound: "Order not found. Please start the purchase again.",
    alreadyPaid: "This order is already paid.",
    priceChanged: "The price changed. Please start the purchase again.",
  },
  ru: {
    locale: "ru-RU",
    tokens: "токенов",
    help: "Привет! Это бот Kora Learning. Чтобы привязать аккаунт, откройте настройки плагина или сайт Kora, нажмите «Подключить Telegram-бота» и перейдите по ссылке. После этого команда /buy позволит купить токены за звёзды Telegram, а /balance покажет ваш баланс.",
    linkFirst: "Сначала нужно привязать аккаунт Kora: откройте настройки плагина или сайт Kora, нажмите «Подключить Telegram-бота» и перейдите по ссылке. Потом отправьте /buy.",
    badCode: "Эта ссылка недействительна или устарела. Создайте новую в настройках плагина.",
    linked: (email) => "Готово! Telegram привязан к аккаунту " + email + ". Чтобы купить токены за звёзды Telegram, отправьте /buy.",
    balance: (n, email) => "Ваш баланс: " + n + " токенов (" + email + ").",
    choose: "Выберите пакет токенов (цены предварительные):",
    invoiceTitle: (n) => "Kora Learning: " + n + " токенов",
    invoiceDesc: (id) => "Пакет токенов «" + id + "» для плагина Kora Learning (Obsidian). Цена предварительная.",
    thanks: (n, bal) => "Спасибо за покупку! Начислено +" + n + " токенов. Ваш баланс: " + bal + ".",
    mismatch: (id) => "Мы получили вашу оплату, но не смогли найти соответствующий заказ. Пожалуйста, напишите в поддержку и укажите номер платежа: " + id,
    orderNotFound: "Заказ не найден. Пожалуйста, начните покупку заново.",
    alreadyPaid: "Этот заказ уже оплачен.",
    priceChanged: "Цена изменилась. Пожалуйста, начните покупку заново.",
  },
};

const invoiceFields = (pkg, orderNum, lang = "en") => {
  const t = T[lang];
  const n = pkg.tokens.toLocaleString(t.locale);
  return {
    title: t.invoiceTitle(n),
    description: t.invoiceDesc(pkg.id),
    payload: orderNum,
    provider_token: "", // Stars need no provider token
    currency: "XTR",
    prices: [{ label: n + " " + t.tokens, amount: pkg.priceStars }],
  };
};

/**
 * Stars checkout for the plugin / web page without calling the Bot API (the server cannot reach Telegram from Russia):
 * returns a deep link that opens the bot with /start buy_<pkg>. The bot then sends the invoice (see handleUpdate).
 * No order is created here; the order is created when the bot issues the invoice.
 */
export function starsCheckoutLink({ tg, pkg, botUsername }) {
  if (!tg.configured) throw notConfigured("Telegram Stars");
  if (!botUsername) throw notConfigured("Telegram Stars");
  return { url: "https://t.me/" + botUsername + "?start=buy_" + encodeURIComponent(pkg.id) };
}

/** One-time code binding a Telegram account to this Kora account. */
export async function createLinkCode({ db, tg, user }) {
  if (!tg.configured) throw notConfigured("Telegram Stars");
  // "L" prefix: a link code can never be "buy" or start with "buy_".
  const code = "L" + randomBytes(12).toString("base64url");
  db.prepare("DELETE FROM telegram_links WHERE user_id = ? OR expires_at < ?").run(user.id, Date.now());
  db.prepare("INSERT INTO telegram_links (code_hash, user_id, expires_at) VALUES (?, ?, ?)").run(sha(code), user.id, Date.now() + LINK_TTL_MS);
  // Use the configured username; only ask Telegram (getMe) when it is not configured.
  const bot = (await tg.botUsername()) || "";
  return { code, deepLink: bot ? `https://t.me/${bot}?start=${code}` : null, bot, expiresInSeconds: LINK_TTL_MS / 1000 };
}

export const telegramLinked = (db, userId) => !!db.prepare("SELECT 1 FROM telegram_accounts WHERE user_id = ?").get(userId);


/**
 * Handle one Telegram update. Throws only on internal errors (Telegram will then retry the delivery).
 *
 * Returns { ..., reply }, where reply is the single Bot API call this update needs ({ method, ...params }) or null.
 * Nothing is sent from here: in reply mode "webhook" (default) the route returns the reply as the webhook response body
 * and Telegram executes it (works when the server cannot reach Telegram); in mode "api" the route sends it with tg.call.
 */
export async function handleUpdate({ update, db, tg, log = console }) {
  const send = (chatId, text, extra = {}) => ({ method: "sendMessage", chat_id: chatId, text, ...extra });
  const langOf = (from) => botLang(from?.language_code);
  const buyButtons = (chatId, lang) => {
    const t = T[lang];
    return send(chatId, t.choose, {
      reply_markup: { inline_keyboard: PACKAGES.map((p) => [{ text: p.tokens.toLocaleString(t.locale) + " " + t.tokens + ": " + p.priceStars + " \u2B50", callback_data: "buy:" + p.id }]) },
    });
  };
  const accountOf = (tgUserId) => {
    const row = db.prepare("SELECT u.* FROM telegram_accounts t JOIN users u ON u.id = t.user_id WHERE t.tg_user_id = ?").get(String(tgUserId));
    return row ?? null;
  };

  // ---- pre-checkout: confirm within 10 s that the order is valid
  if (update.pre_checkout_query) {
    const q = update.pre_checkout_query;
    const t = T[langOf(q.from)];
    const order = getOrder(db, q.invoice_payload);
    let error = "";
    if (!order || order.provider !== "telegram-stars") error = t.orderNotFound;
    else if (order.status === "paid") error = t.alreadyPaid;
    else if (q.currency !== "XTR" || Number(q.total_amount) !== Number(order.amount)) error = t.priceChanged;
    const reply = error
      ? { method: "answerPreCheckoutQuery", pre_checkout_query_id: q.id, ok: false, error_message: error }
      : { method: "answerPreCheckoutQuery", pre_checkout_query_id: q.id, ok: true };
    return { handled: "pre_checkout", ok: !error, reply };
  }

  // ---- successful payment: credit tokens (idempotent)
  const sp = update.message?.successful_payment;
  if (sp) {
    const chatId = update.message.chat?.id ?? update.message.from?.id;
    const t = T[langOf(update.message.from)];
    const order = getOrder(db, sp.invoice_payload);
    if (!order || order.provider !== "telegram-stars" || sp.currency !== "XTR" || Number(sp.total_amount) !== Number(order.amount)) {
      log.error?.("telegram payment does not match an order, needs manual review", sp.telegram_payment_charge_id);
      const reply = send(chatId, t.mismatch(sp.telegram_payment_charge_id));
      return { handled: "payment", credited: false, mismatch: true, reply };
    }
    const r = creditOrder(db, order.order_num, { externalId: sp.telegram_payment_charge_id, paidAmount: sp.total_amount, paidCurrency: "XTR" });
    const reply = r.credited ? send(chatId, t.thanks(order.tokens.toLocaleString(t.locale), r.balance.toLocaleString(t.locale))) : null;
    return { handled: "payment", credited: r.credited, reply };
  }

  // ---- callback buttons from /buy (answerCallbackQuery is skipped: only one method can be returned)
  if (update.callback_query) {
    const cq = update.callback_query;
    const m = /^buy:(\w+)$/.exec(cq.data ?? "");
    const chatId = cq.message?.chat?.id ?? cq.from.id;
    const lang = langOf(cq.from);
    const user = accountOf(cq.from.id);
    const pkg = m && packageById(m[1]);
    if (!user) return { handled: "callback", ok: false, reply: send(chatId, T[lang].help) };
    if (!pkg) return { handled: "callback", ok: false, reply: null };
    const orderNum = createOrder(db, { user, pkg, provider: "telegram-stars", amount: pkg.priceStars, currency: "XTR" });
    return { handled: "callback", ok: true, orderNum, reply: { method: "sendInvoice", chat_id: chatId, ...invoiceFields(pkg, orderNum, lang) } };
  }

  // ---- messages / commands
  const msg = update.message;
  if (msg?.text && msg.from) {
    const chatId = msg.chat?.id ?? msg.from.id;
    const lang = langOf(msg.from);
    const t = T[lang];
    const [cmd, arg] = msg.text.trim().split(/\s+/, 2);
    const command = cmd.split("@")[0].toLowerCase();
    if (command === "/start" && arg && (arg === "buy" || arg.startsWith("buy_"))) {
      // Deep link from the plugin / web checkout: https://t.me/<bot>?start=buy or ?start=buy_<pkg>
      const user = accountOf(msg.from.id);
      if (!user) {
        return { handled: "buy", ok: false, reply: send(chatId, t.linkFirst) };
      }
      const wanted = arg === "buy" ? null : arg.slice(4);
      const pkg = wanted ? packageById(wanted) : null;
      if (pkg) {
        const orderNum = createOrder(db, { user, pkg, provider: "telegram-stars", amount: pkg.priceStars, currency: "XTR" });
        return { handled: "buy", ok: true, orderNum, reply: { method: "sendInvoice", chat_id: chatId, ...invoiceFields(pkg, orderNum, lang) } };
      }
      return { handled: "buy", ok: true, reply: buyButtons(chatId, lang) };
    }
    if (command === "/start" && arg) {
      const row = db.prepare("SELECT * FROM telegram_links WHERE code_hash = ? AND expires_at > ?").get(sha(arg), Date.now());
      if (!row) {
        return { handled: "start", linked: false, reply: send(chatId, t.badCode) };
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
      return { handled: "start", linked: true, reply: send(chatId, t.linked(user.email)) };
    }
    if (command === "/start" || command === "/help") {
      return { handled: "help", reply: send(chatId, t.help) };
    }
    const user = accountOf(msg.from.id);
    if (command === "/balance") {
      return { handled: "balance", reply: send(chatId, user ? t.balance(balanceOf(db, user.id).toLocaleString(t.locale), user.email) : t.help) };
    }
    if (command === "/buy") {
      if (!user) return { handled: "buy", ok: false, reply: send(chatId, t.help) };
      return {
        handled: "buy",
        ok: true,
        reply: buyButtons(chatId, lang),
      };
    }
  }
  return { handled: "ignored", reply: null };
}
