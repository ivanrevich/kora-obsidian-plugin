/**
 * Payments: STUB.
 * TODO(payments): integrate a provider (Stripe Checkout, Paddle, LemonSqueezy, YooKassa / CloudPayments for RU cards).
 *  1. POST /billing/checkout creates a checkout session for a package and returns its URL.
 *  2. The provider calls POST /billing/webhook; verify the signature, then
 *     addLedger({ userId, delta: pkg.tokens, reason: "purchase:<provider-id>" }) exactly once (idempotency by payment id).
 * Until then, balances can be topped up manually with POST /admin/credit.
 */
export const PACKAGES = [
  { id: "starter", tokens: 200_000, priceUsd: 2 },
  { id: "student", tokens: 1_000_000, priceUsd: 8 },
  { id: "pro", tokens: 5_000_000, priceUsd: 30 },
];

export function createCheckout(/* user, packageId */) {
  return { ok: false, status: 501, error: "Payments are not connected yet. TODO: payment provider integration (see docs/backend.md)." };
}
