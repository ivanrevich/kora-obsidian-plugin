import { test } from "node:test";
import assert from "node:assert/strict";
import { startServer, signUp } from "./helpers.js";
import { balanceOf } from "../src/db.js";

const telegram = { botToken: "123:TEST", botUsername: "kora_test_bot", webhookSecret: "hook-secret" };

/** fake Telegram Bot API: records calls, answers with ok */
function fakeTelegram() {
  const calls = [];
  const fn = async (url, init) => {
    const method = String(url).split("/").pop();
    const params = JSON.parse(init.body);
    calls.push({ method, params, url: String(url) });
    const result = method === "createInvoiceLink" ? "https://t.me/$fake-invoice-link" : method === "getMe" ? { username: "kora_test_bot" } : true;
    return { json: async () => ({ ok: true, result }) };
  };
  return { fn, calls, last: (m) => calls.filter((c) => c.method === m).at(-1) };
}

async function update(s, body, secret = "hook-secret") {
  const res = await fetch(s.base + "/telegram/webhook", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(secret ? { "X-Telegram-Bot-Api-Secret-Token": secret } : {}) },
    body: JSON.stringify(body),
  });
  return { status: res.status, type: res.headers.get("content-type") ?? "", body: await res.json().catch(() => ({})) };
}
const userId = (s, email) => s.db.prepare("SELECT id FROM users WHERE email = ?").get(email).id;

test("stars without keys: clear 'not configured' error", async () => {
  const s = await startServer();
  try {
    const { token } = await signUp(s.call, "a@test.io", "dev-a");
    const co = await s.call("POST", "/billing/checkout", { packageId: "starter", method: "stars" }, token);
    assert.equal(co.status, 503);
    assert.equal(co.body.error.code, "payments_not_configured");
    assert.equal((await s.call("POST", "/billing/telegram/link", {}, token)).status, 503);
    assert.equal((await update(s, {})).status, 503);
  } finally {
    await s.close();
  }
});

test("webhook requires the secret token header", async () => {
  const tg = fakeTelegram();
  const s = await startServer({ telegram }, { telegramFetch: tg.fn });
  try {
    assert.equal((await update(s, { message: {} }, "")).status, 401);
    assert.equal((await update(s, { message: {} }, "wrong")).status, 401);
    assert.equal((await update(s, { update_id: 1 })).status, 200);
    assert.equal(tg.calls.length, 0);
  } finally {
    await s.close();
  }
});

test("stars checkout creates an XTR invoice link bound to the order and account", async () => {
  const tg = fakeTelegram();
  const s = await startServer({ telegram }, { telegramFetch: tg.fn });
  try {
    const { token } = await signUp(s.call, "a@test.io", "dev-a");
    const co = await s.call("POST", "/billing/checkout", { packageId: "student", method: "stars" }, token);
    assert.equal(co.status, 200);
    assert.equal(co.body.url, "https://t.me/$fake-invoice-link");
    assert.equal(co.body.currency, "XTR");
    const inv = tg.last("createInvoiceLink");
    assert.equal(inv.params.currency, "XTR");
    assert.equal(inv.params.provider_token, "");
    assert.equal(inv.params.payload, co.body.orderId);
    assert.deepEqual(inv.params.prices.map((p) => p.amount), [550]);
    assert.ok(inv.url.includes("/bot123:TEST/"));
    const order = s.db.prepare("SELECT * FROM orders WHERE order_num = ?").get(co.body.orderId);
    assert.equal(order.status, "pending");
    assert.equal(order.user_id, userId(s, "a@test.io"));
    assert.equal(order.amount, 550);
  } finally {
    await s.close();
  }
});

test("pre_checkout is validated and successful_payment credits exactly once", async () => {
  const tg = fakeTelegram();
  const s = await startServer({ telegram }, { telegramFetch: tg.fn });
  try {
    const { token } = await signUp(s.call, "a@test.io", "dev-a");
    const uid = userId(s, "a@test.io");
    const co = await s.call("POST", "/billing/checkout", { packageId: "starter", method: "stars" }, token);
    const from = { id: 777, first_name: "T" };

    const pc = (id, amount, payload) => update(s, { pre_checkout_query: { id, from, currency: "XTR", total_amount: amount, invoice_payload: payload } });
    const a1 = await pc("q1", 150, co.body.orderId);
    assert.deepEqual(a1.body, { method: "answerPreCheckoutQuery", pre_checkout_query_id: "q1", ok: true });
    assert.match(a1.type, /application\/json/);
    const a2 = await pc("q2", 1, co.body.orderId);
    assert.equal(a2.body.method, "answerPreCheckoutQuery");
    assert.equal(a2.body.ok, false);
    const a3 = await pc("q3", 150, "ko_nope");
    assert.equal(a3.body.method, "answerPreCheckoutQuery");
    assert.equal(a3.body.ok, false);

    const paid = { message: { message_id: 1, from, chat: { id: 777 }, successful_payment: { currency: "XTR", total_amount: 150, invoice_payload: co.body.orderId, telegram_payment_charge_id: "chg_1", provider_payment_charge_id: "" } } };
    assert.equal(balanceOf(s.db, uid), 5000);
    const p1 = await update(s, paid);
    assert.equal(p1.body.method, "sendMessage");
    assert.equal(p1.body.chat_id, 777);
    assert.match(p1.body.text, /205,000/);
    assert.equal(balanceOf(s.db, uid), 205_000);
    assert.deepEqual((await update(s, paid)).body, { ok: true }, "redelivered update: no second confirmation");
    assert.equal(balanceOf(s.db, uid), 205_000, "redelivered update does not double credit");
    assert.equal(s.db.prepare("SELECT external_id FROM orders WHERE order_num = ?").get(co.body.orderId).external_id, "chg_1");

    // wrong amount / currency / unknown payload are never credited
    const co2 = await s.call("POST", "/billing/checkout", { packageId: "pro", method: "stars" }, token);
    const bad = (sp) => ({ message: { message_id: 2, from, chat: { id: 777 }, successful_payment: { telegram_payment_charge_id: "chg_x", ...sp } } });
    const m1 = await update(s, bad({ currency: "XTR", total_amount: 5, invoice_payload: co2.body.orderId }));
    assert.equal(m1.body.method, "sendMessage");
    assert.match(m1.body.text, /could not match/);
    assert.equal((await update(s, bad({ currency: "USD", total_amount: 2000, invoice_payload: co2.body.orderId }))).body.method, "sendMessage");
    assert.equal((await update(s, bad({ currency: "XTR", total_amount: 2000, invoice_payload: "ko_nope" }))).body.method, "sendMessage");
    assert.equal(balanceOf(s.db, uid), 205_000);
    assert.deepEqual([...new Set(tg.calls.map((c) => c.method))], ["createInvoiceLink"], "webhook mode never calls the Bot API for updates");
  } finally {
    await s.close();
  }
});

test("account linking: one-time deep link code, then /buy sends an invoice for the right account", async () => {
  const tg = fakeTelegram();
  const s = await startServer({ telegram }, { telegramFetch: tg.fn });
  try {
    const a = await signUp(s.call, "a@test.io", "dev-a");
    const b = await signUp(s.call, "b@test.io", "dev-b");
    const link = await s.call("POST", "/billing/telegram/link", {}, a.token);
    assert.equal(link.status, 200);
    assert.equal(link.body.deepLink, "https://t.me/kora_test_bot?start=" + link.body.code);
    assert.equal((await s.call("GET", "/account", undefined, a.token)).body.telegramLinked, false);

    const from = { id: 4242 };
    const msg = (text) => ({ message: { message_id: 1, from, chat: { id: 4242 }, text } });

    // /buy before linking just explains how to link; nothing is created
    await update(s, msg("/buy"));
    assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM orders").get().n, 0);

    const st0 = await update(s, msg("/start"));
    assert.equal(st0.body.method, "sendMessage");
    assert.equal(st0.body.chat_id, 4242);
    assert.match(st0.body.text, /Link Telegram/);
    assert.match((await update(s, msg("/help"))).body.text, /Link Telegram/);
    assert.match((await update(s, msg("/start wrong-code"))).body.text, /invalid or expired/);
    const linked = await update(s, msg("/start " + link.body.code));
    assert.equal(linked.body.method, "sendMessage");
    assert.match(linked.body.text, /Linked to a@test\.io/);
    assert.equal((await s.call("GET", "/account", undefined, a.token)).body.telegramLinked, true);
    // the code is single-use
    assert.match((await update(s, { message: { message_id: 2, from: { id: 999 }, chat: { id: 999 }, text: "/start " + link.body.code } })).body.text, /invalid or expired/);

    assert.match((await update(s, msg("/balance"))).body.text, /5,000/);
    const buy = await update(s, msg("/buy"));
    assert.equal(buy.body.method, "sendMessage");
    const kb = buy.body.reply_markup.inline_keyboard;
    assert.equal(kb.length, 3);
    assert.equal(kb[0][0].callback_data, "buy:starter");

    const cb = await update(s, { callback_query: { id: "cb1", from, message: { message_id: 5, chat: { id: 4242 } }, data: "buy:student" } });
    const inv = cb.body;
    assert.equal(inv.method, "sendInvoice");
    assert.equal(inv.chat_id, 4242);
    assert.equal(inv.currency, "XTR");
    assert.equal(inv.provider_token, "");
    const order = s.db.prepare("SELECT * FROM orders WHERE order_num = ?").get(inv.payload);
    assert.equal(order.user_id, userId(s, "a@test.io"), "credited to the linked account, not to b");

    await update(s, { message: { message_id: 3, from, chat: { id: 4242 }, successful_payment: { currency: "XTR", total_amount: 550, invoice_payload: order.order_num, telegram_payment_charge_id: "chg_2" } } });
    assert.equal(balanceOf(s.db, userId(s, "a@test.io")), 1_005_000);
    assert.equal(balanceOf(s.db, userId(s, "b@test.io")), 5000);
    assert.equal(b.balance, 5000);
    assert.deepEqual((await update(s, msg("hello"))).body, { ok: true }, "unhandled text: empty ok");
    assert.equal(tg.calls.length, 0, "webhook mode never calls the Bot API");
  } finally {
    await s.close();
  }
});

test("reply mode api: the bot answers with direct Bot API calls and the response is {ok}", async () => {
  const tg = fakeTelegram();
  const s = await startServer({ telegram: { ...telegram, replyMode: "api" } }, { telegramFetch: tg.fn });
  try {
    const from = { id: 555 };
    const r = await update(s, { message: { message_id: 1, from, chat: { id: 555 }, text: "/start" } });
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
    assert.equal(r.body.method, undefined);
    assert.equal(tg.last("sendMessage").params.chat_id, 555);
  } finally {
    await s.close();
  }
});

test("TELEGRAM_REPLY_MODE defaults to webhook", async () => {
  const { configFromEnv } = await import("../src/config.js");
  assert.equal(configFromEnv({}).telegram.replyMode, "webhook");
  assert.equal(configFromEnv({ TELEGRAM_REPLY_MODE: "API" }).telegram.replyMode, "api");
  assert.equal(configFromEnv({ TELEGRAM_REPLY_MODE: "webhook" }).telegram.replyMode, "webhook");
});
