/**
 * Payments core: packages, orders and idempotent crediting. Provider specifics live in ./pay/*.js
 *
 * Flow (both providers):
 *   1. POST /billing/checkout {packageId, method} creates a row in `orders` (status "pending") and returns a URL
 *      (Prodamus payment page for cards, or a Telegram Stars invoice link).
 *   2. The provider calls our webhook. We verify the signature / secret, then call creditOrder(): it flips the order
 *      from pending to paid and writes one ledger row in the same transaction, so a repeated webhook never credits twice.
 *
 * ALL PRICES ARE PRELIMINARY (see docs/payments.md). Change them here and on the landing page together.
 */
import { randomBytes } from "node:crypto";
import { addLedger, balanceOf } from "./db.js";

export const PACKAGES = [
  { id: "starter", tokens: 200_000, priceUsd: 2, priceRub: 249, priceStars: 150 },
  { id: "student", tokens: 1_000_000, priceUsd: 8, priceRub: 799, priceStars: 550 },
  { id: "pro", tokens: 5_000_000, priceUsd: 30, priceRub: 2990, priceStars: 2000 },
].map((p) => ({ ...p, preliminary: true }));

export const packageById = (id) => PACKAGES.find((p) => p.id === id);

export class PaymentError extends Error {
  constructor(status, message, code = "payment_error") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const notConfigured = (what) => new PaymentError(503, `${what} payments are not configured on this server yet (missing environment variables, see docs/payments.md).`, "payments_not_configured");

export function newOrderNum() {
  return "ko_" + randomBytes(9).toString("base64url");
}

/** Create a pending order. amount is in the smallest sensible unit of `currency` (RUB, or Stars for XTR). */
export function createOrder(db, { user, pkg, provider, amount, currency }) {
  const orderNum = newOrderNum();
  db.prepare("INSERT INTO orders (order_num, user_id, package_id, provider, tokens, amount, currency, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)").run(
    orderNum,
    user.id,
    pkg.id,
    provider,
    pkg.tokens,
    amount,
    currency,
    Date.now(),
  );
  return orderNum;
}

export const getOrder = (db, orderNum) => db.prepare("SELECT * FROM orders WHERE order_num = ?").get(String(orderNum ?? ""));

/**
 * Mark an order paid and credit the tokens exactly once.
 * @returns {{found: boolean, credited: boolean, order?: any, balance?: number}}
 */
export function creditOrder(db, orderNum, { externalId = null, paidAmount = null, paidCurrency = null } = {}) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const order = getOrder(db, orderNum);
    if (!order) {
      db.exec("ROLLBACK");
      return { found: false, credited: false };
    }
    if (order.status === "paid") {
      db.exec("COMMIT");
      return { found: true, credited: false, order, balance: balanceOf(db, order.user_id) };
    }
    const upd = db
      .prepare("UPDATE orders SET status = 'paid', paid_at = ?, external_id = COALESCE(?, external_id), paid_amount = ?, paid_currency = ? WHERE order_num = ? AND status != 'paid'")
      .run(Date.now(), externalId, paidAmount, paidCurrency, order.order_num);
    if (Number(upd.changes) !== 1) {
      db.exec("ROLLBACK");
      return { found: true, credited: false, order };
    }
    addLedger(db, { userId: order.user_id, delta: order.tokens, reason: `purchase:${order.provider}:${order.order_num}` });
    db.exec("COMMIT");
    return { found: true, credited: true, order: { ...order, status: "paid" }, balance: balanceOf(db, order.user_id) };
  } catch (e) {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* already rolled back */
    }
    throw e;
  }
}

/** Pending order -> canceled / failed (never touches paid orders). */
export function closeOrder(db, orderNum, status) {
  db.prepare("UPDATE orders SET status = ? WHERE order_num = ? AND status = 'pending'").run(status, orderNum);
}
