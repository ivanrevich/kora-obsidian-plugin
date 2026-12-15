import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { startServer, signUp } from "./helpers.js";
import { flattenForm, signPayload } from "../src/pay/prodamus.js";
import { balanceOf } from "../src/db.js";

const SECRET = "test-prodamus-secret";
const prodamus = { payformUrl: "https://kora-test.payform.ru", secretKey: SECRET, sys: "kora_sys", demoMode: true };

/** independent reference: the documented algorithm spelled out for one fixed payload */
test("prodamus signature follows the documented algorithm (known answer)", () => {
  const data = { order_num: "ko_1", sum: 249, url: "https://x.y/z", products: [{ quantity: 1, price: "249", name: "A" }], a: null };
  const json = '{"a":"","order_num":"ko_1","products":[{"name":"A","price":"249","quantity":"1"}],"sum":"249","url":"https:\\/\\/x.y\\/z"}';
  assert.equal(signPayload(data, SECRET), createHmac("sha256", SECRET).update(json).digest("hex"));
});

const formBody = (data) => new URLSearchParams(flattenForm(data)).toString();
async function webhook(s, data, { sign, path = "/billing/webhook/prodamus" } = {}) {
  const res = await fetch(s.base + path, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", ...(sign === null ? {} : { Sign: sign ?? signPayload(data, SECRET) }) },
    body: formBody(data),
  });
  return { status: res.status, text: await res.text() };
}
const paidEvent = (orderNum, extra = {}) => ({
  date: "2026-12-15 20:00:00", order_id: "5551234", order_num: orderNum, domain: "kora-test.payform.ru", sum: "249.00", currency: "rub",
  customer_phone: "", customer_email: "a@test.io", customer_extra: orderNum, payment_type: "Card", commission: "3.8", commission_sum: "9.46", attempt: "1",
  products: [{ name: "Kora Learning tokens: starter (200,000)", price: "249.00", quantity: "1" }], payment_status: "success", payment_status_description: "Успешная оплата", payment_init: "manual", ...extra,
});

test("card checkout without keys: clear 'not configured' error", async () => {
  const s = await startServer();
  try {
    const { token } = await signUp(s.call, "a@test.io", "dev-a");
    const co = await s.call("POST", "/billing/checkout", { packageId: "starter", method: "card" }, token);
    assert.equal(co.status, 503);
    assert.equal(co.body.error.code, "payments_not_configured");
    assert.equal((await webhook(s, paidEvent("x"))).status, 503);
    const pk = await s.call("GET", "/billing/packages");
    assert.deepEqual(pk.body.methods, { card: false, stars: false });
    assert.equal(pk.body.packages[0].preliminary, true);
  } finally {
    await s.close();
  }
});

test("card checkout returns a signed Prodamus URL; unknown package and anonymous access are rejected", async () => {
  const s = await startServer({ prodamus, publicUrl: "https://api.example.org" });
  try {
    const { token } = await signUp(s.call, "a@test.io", "dev-a");
    assert.equal((await s.call("POST", "/billing/checkout", { packageId: "starter" })).status, 401);
    assert.equal((await s.call("POST", "/billing/checkout", { packageId: "nope" }, token)).status, 400);
    const co = await s.call("POST", "/billing/checkout", { packageId: "student", method: "card" }, token);
    assert.equal(co.status, 200);
    assert.equal(co.body.currency, "RUB");
    const url = new URL(co.body.url);
    assert.equal(url.origin, "https://kora-test.payform.ru");
    assert.equal(url.searchParams.get("do"), "pay");
    assert.equal(url.searchParams.get("order_id"), co.body.orderId);
    assert.equal(url.searchParams.get("products[0][price]"), "799");
    assert.equal(url.searchParams.get("demo_mode"), "1");
    assert.equal(url.searchParams.get("urlNotification"), "https://api.example.org/billing/webhook/prodamus");
    // the signature covers everything except itself
    const data = {};
    for (const [k, v] of url.searchParams) if (k !== "signature") data[k] = v;
    const nested = { ...data, products: [{ name: data["products[0][name]"], price: data["products[0][price]"], quantity: data["products[0][quantity]"] }] };
    for (const k of Object.keys(nested)) if (k.startsWith("products[")) delete nested[k];
    assert.equal(url.searchParams.get("signature"), signPayload(nested, SECRET));
  } finally {
    await s.close();
  }
});

test("prodamus webhook: bad signature rejected, valid one credits once, replays are idempotent", async () => {
  const s = await startServer({ prodamus });
  try {
    const { token } = await signUp(s.call, "a@test.io", "dev-a");
    const co = await s.call("POST", "/billing/checkout", { packageId: "starter" }, token);
    const ev = paidEvent(co.body.orderId);
    const userId = s.db.prepare("SELECT id FROM users WHERE email = 'a@test.io'").get().id;
    assert.equal(balanceOf(s.db, userId), 5000);

    assert.equal((await webhook(s, ev, { sign: "0".repeat(64) })).status, 400);
    assert.equal((await webhook(s, ev, { sign: null })).status, 400);
    assert.equal((await webhook(s, { ...ev, sum: "1.00" }, { sign: signPayload(ev, SECRET) })).status, 400, "tampered body");
    assert.equal(balanceOf(s.db, userId), 5000);

    const first = await webhook(s, ev);
    assert.equal(first.status, 200);
    assert.equal(balanceOf(s.db, userId), 205_000);
    assert.equal((await webhook(s, ev)).status, 200);
    assert.equal((await webhook(s, { ...ev, attempt: "2" })).status, 200);
    assert.equal(balanceOf(s.db, userId), 205_000, "no double credit");
    assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM ledger WHERE reason LIKE 'purchase:%'").get().n, 1);
    const order = s.db.prepare("SELECT * FROM orders WHERE order_num = ?").get(co.body.orderId);
    assert.equal(order.status, "paid");
    assert.equal(order.external_id, "5551234");
    assert.equal((await s.call("GET", "/account", undefined, token)).body.balance, 205_000);
  } finally {
    await s.close();
  }
});

test("prodamus webhook: cancelled payments do not credit; unknown orders get 200 but no effect; order_num falls back to customer_extra", async () => {
  const s = await startServer({ prodamus });
  try {
    const { token } = await signUp(s.call, "a@test.io", "dev-a");
    const userId = s.db.prepare("SELECT id FROM users WHERE email = 'a@test.io'").get().id;
    const c1 = await s.call("POST", "/billing/checkout", { packageId: "starter" }, token);
    assert.equal((await webhook(s, paidEvent(c1.body.orderId, { payment_status: "order_canceled" }))).status, 200);
    assert.equal(s.db.prepare("SELECT status FROM orders WHERE order_num = ?").get(c1.body.orderId).status, "canceled");
    assert.equal(balanceOf(s.db, userId), 5000);
    // a later successful payment of the same order still credits
    assert.equal((await webhook(s, paidEvent(c1.body.orderId))).status, 200);
    assert.equal(balanceOf(s.db, userId), 205_000);

    assert.equal((await webhook(s, paidEvent("ko_unknown"))).status, 200);
    assert.equal(balanceOf(s.db, userId), 205_000);

    const c2 = await s.call("POST", "/billing/checkout", { packageId: "pro" }, token);
    assert.equal((await webhook(s, paidEvent(c2.body.orderId, { order_num: "" }), { path: "/billing/webhook" })).status, 200);
    assert.equal(balanceOf(s.db, userId), 205_000 + 5_000_000);
  } finally {
    await s.close();
  }
});
