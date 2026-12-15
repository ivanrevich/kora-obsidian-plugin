// Cloudflare Worker "kora-tg-relay": relays Telegram webhooks and the Kora plugin API to the Kora server.
// The plugin uses it only when api.koramind.space cannot be reached directly (see RELAY_URL in src/api/backend.ts).
// Only whitelisted paths and methods are forwarded; everything else (including any generic proxy) answers "ok".
const ORIGIN = "https://api.koramind.space";

const ROUTES = [
  ["GET", /^\/health$/],
  ["GET", /^\/account$/],
  ["GET", /^\/v1\/models$/],
  ["GET", /^\/billing\/packages$/],
  ["POST", /^\/auth\/(register|verify|resend|login|logout)$/],
  ["POST", /^\/v1\/chat\/completions$/],
  ["POST", /^\/billing\/(checkout|telegram\/link)$/],
  ["POST", /^\/telegram\/webhook$/],
];

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      // CORS preflight is answered by the origin server so the allowed origins stay defined in one place
      if (ROUTES.some(([, re]) => re.test(url.pathname))) return fetch(ORIGIN + url.pathname, { method: "OPTIONS", headers: request.headers });
      return new Response("ok");
    }
    const allowed = ROUTES.some(([method, re]) => method === request.method && re.test(url.pathname));
    if (!allowed) return new Response("ok");
    const headers = new Headers(request.headers);
    headers.delete("host");
    return fetch(ORIGIN + url.pathname, {
      method: request.method,
      headers,
      body: request.method === "GET" ? undefined : request.body,
      redirect: "manual",
    });
  },
};
