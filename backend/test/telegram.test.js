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
  return { status: res.status, body: await res.json().catch(() => ({})) };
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

    await update(s, { pre_checkout_query: { id: "q1", from, currency: "XTR", total_amount: 150, invoice_payload: co.body.orderId } });
    assert.equal(tg.last("answerPreCheckoutQuery").params.ok, true);
    await update(s, { pre_checkout_query: { id: "q2", from, currency: "XTR", total_amount: 1, invoice_payload: co.body.orderId } });
    assert.equal(tg.last("answerPreCheckoutQuery").params.ok, false);
    await update(s, { pre_checkout_query: { id: "q3", from, currency: "XTR", total_amount: 150, invoice_payload: "ko_nope" } });
    assert.equal(tg.last("answerPreCheckoutQuery").params.ok, false);

    const paid = { message: { message_id: 1, from, chat: { id: 777 }, successful_payment: { currency: "XTR", total_amount: 150, invoice_payload: co.body.orderId, telegram_payment_charge_id: "chg_1", provider_payment_charge_id: "" } } };
    assert.equal(balanceOf(s.db, uid), 5000);
    assert.equal((await update(s, paid)).body.credited, true);
    assert.equal(balanceOf(s.db, uid), 205_000);
    assert.equal((await update(s, paid)).body.credited, false);
    assert.equal(balanceOf(s.db, uid), 205_000, "redelivered update does not double credit");
    assert.equal(s.db.prepare("SELECT external_id FROM orders WHERE order_num = ?").get(co.body.orderId).external_id, "chg_1");
    assert.match(tg.last("sendMessage").params.text, /205,000/);

    // wrong amount / currency / unknown payload are never credited
    const co2 = await s.call("POST", "/billing/checkout", { packageId: "pro", method: "stars" }, token);
    const bad = (sp) => ({ message: { message_id: 2, from, chat: { id: 777 }, successful_payment: { telegram_payment_charge_id: "chg_x", ...sp } } });
    assert.equal((await update(s, bad({ currency: "XTR", total_amount: 5, invoice_payload: co2.body.orderId }))).body.mismatch, true);
    assert.equal((await update(s, bad({ currency: "USD", total_amount: 2000, invoice_payload: co2.body.orderId }))).body.mismatch, true);
    assert.equal((await update(s, bad({ currency: "XTR", total_amount: 2000, invoice_payload: "ko_nope" }))).body.mismatch, true);
    assert.equal(balanceOf(s.db, uid), 205_000);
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

    await update(s, msg("/start wrong-code"));
    assert.match(tg.last("sendMessage").params.text, /invalid or expired/);
    assert.equal((await update(s, msg("/start " + link.body.code))).body.linked, true);
    assert.match(tg.last("sendMessage").params.text, /a@test\.io/);
    assert.equal((await s.call("GET", "/account", undefined, a.token)).body.telegramLinked, true);
    // the code is single-use
    assert.equal((await update(s, { message: { message_id: 2, from: { id: 999 }, chat: { id: 999 }, text: "/start " + link.body.code } })).body.linked, false);

    await update(s, msg("/balance"));
    assert.match(tg.last("sendMessage").params.text, /5,000/);
    await update(s, msg("/buy"));
    const kb = tg.last("sendMessage").params.reply_markup.inline_keyboard;
    assert.equal(kb.length, 3);
    assert.equal(kb[0][0].callback_data, "buy:starter");

    await update(s, { callback_query: { id: "cb1", from, data: "buy:student" } });
    const inv = tg.last("sendInvoice");
    assert.equal(inv.params.chat_id, 4242);
    assert.equal(inv.params.currency, "XTR");
    const order = s.db.prepare("SELECT * FROM orders WHERE order_num = ?").get(inv.params.payload);
    assert.equal(order.user_id, userId(s, "a@test.io"), "credited to the linked account, not to b");

    await update(s, { message: { message_id: 3, from, chat: { id: 4242 }, successful_payment: { currency: "XTR", total_amount: 550, invoice_payload: order.order_num, telegram_payment_charge_id: "chg_2" } } });
    assert.equal(balanceOf(s.db, userId(s, "a@test.io")), 1_005_000);
    assert.equal(balanceOf(s.db, userId(s, "b@test.io")), 5000);
    assert.equal(b.balance, 5000);
  } finally {
    await s.close();
  }
});
