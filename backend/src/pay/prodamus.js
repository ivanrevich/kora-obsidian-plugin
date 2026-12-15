/**
 * Prodamus (payform.ru) card payments: Russian and foreign cards, SBP, Pay-methods, on one payment page.
 * Docs: https://help.prodamus.ru/payform/tekhnicheskaya-dokumentaciya/obzor-samostoyatelnoy-integracii
 *
 * - Payment link: GET https://<name>.payform.ru/?do=pay&products[0][name]=..&signature=<HMAC>
 * - Signature (links and webhooks): cast every value to a string, sort keys alphabetically at every depth,
 *   JSON-encode, escape "/" as "\/", HMAC-SHA256 with the payment page secret key (hex).
 * - Webhook: POST application/x-www-form-urlencoded, signature in the "Sign" header, must be answered with HTTP 200.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

function normalise(value) {
  if (Array.isArray(value)) return value.map(normalise);
  if (value && typeof value === "object") {
    const out = {};
    for (const k of Object.keys(value).sort()) out[k] = normalise(value[k]);
    return out;
  }
  return value === null || value === undefined ? "" : String(value);
}

export function signPayload(data, secret) {
  const json = JSON.stringify(normalise(data)).replace(/\//g, "\\/");
  return createHmac("sha256", secret).update(json).digest("hex");
}

export function verifyPayload(data, secret, signature) {
  if (!secret || !signature) return false;
  const expected = Buffer.from(signPayload(data, secret), "utf8");
  const given = Buffer.from(String(signature).trim().toLowerCase(), "utf8");
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** {a:{b:1}, c:[{d:2}]} -> [["a[b]","1"], ["c[0][d]","2"]] (PHP http_build_query style) */
export function flattenForm(data, prefix = "") {
  const out = [];
  for (const [k, v] of Object.entries(data)) {
    const key = prefix ? `${prefix}[${k}]` : k;
    if (v && typeof v === "object") out.push(...flattenForm(v, key));
    else out.push([key, v === null || v === undefined ? "" : String(v)]);
  }
  return out;
}

const encodeQuery = (pairs) => pairs.map(([k, v]) => `${k.replace(/[^\w[\]]/g, encodeURIComponent)}=${encodeURIComponent(v)}`).join("&");

export function createProdamus(config) {
  const c = config.prodamus ?? {};
  const configured = !!(c.payformUrl && c.secretKey);
  return {
    name: "prodamus",
    configured,
    /** Build a signed payment URL for an order. No network call. */
    checkoutUrl({ user, pkg, orderNum }) {
      const data = {
        order_id: orderNum,
        customer_email: user.email,
        customer_extra: orderNum,
        // ASCII only: keeps signatures independent of JSON unicode escaping rules
        products: [{ name: `Kora Learning tokens: ${pkg.id} (${pkg.tokens.toLocaleString("en-US")})`, price: String(pkg.priceRub), quantity: "1" }],
        do: "pay",
        urlReturn: `${config.publicUrl}/?payment=cancelled`,
        urlSuccess: `${config.publicUrl}/?payment=success`,
        urlNotification: `${config.publicUrl}/billing/webhook/prodamus`,
      };
      if (c.sys) data.sys = c.sys;
      if (c.demoMode) data.demo_mode = "1";
      data.signature = signPayload(data, c.secretKey);
      return `${c.payformUrl.replace(/\/+$/, "")}/?${encodeQuery(flattenForm(data))}`;
    },
    /**
     * @param {Record<string, any>} body parsed webhook body (qs-style nested objects)
     * @param {string|undefined} signHeader value of the "Sign" header
     * @returns {{valid: boolean, orderNum?: string, status?: string, amount?: string, currency?: string, externalId?: string}}
     */
    parseWebhook(body, signHeader) {
      if (!configured || !body || typeof body !== "object" || !verifyPayload(body, c.secretKey, signHeader)) return { valid: false };
      return {
        valid: true,
        orderNum: String(body.order_num || body.customer_extra || ""),
        status: String(body.payment_status ?? ""),
        amount: body.sum === undefined ? undefined : String(body.sum),
        currency: body.currency === undefined ? undefined : String(body.currency).toUpperCase(),
        externalId: body.order_id === undefined ? undefined : String(body.order_id),
      };
    },
  };
}
