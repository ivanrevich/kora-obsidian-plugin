import express from "express";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { openDb, balanceOf, addLedger } from "./db.js";
import { canonicalEmail, hashPassword, isEmail, newCode, newToken, rateLimiter, sha256, verifyPassword } from "./security.js";
import { chargeFor, contentText, estimateMessagesTokens, normalizeUsage } from "./tokens.js";
import { createEmailSender } from "./email.js";
import { createProvider } from "./providers.js";
import { PACKAGES, PaymentError, closeOrder, createOrder, creditOrder, notConfigured, packageById } from "./payments.js";
import { createProdamus } from "./pay/prodamus.js";
import { createLinkCode, starsCheckoutLink, createTelegram, handleUpdate, telegramLinked } from "./pay/telegram.js";

const CODE_TTL_MS = 15 * 60 * 1000;
const CODE_MAX_ATTEMPTS = 5;
const RESEND_COOLDOWN_MS = 30 * 1000;

class ApiError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/**
 * Create the Express app. Everything external is injectable for tests.
 * @param {{config: ReturnType<import("./config.js").configFromEnv>, db?: any, provider?: any, emailSender?: any, log?: Console, telegramFetch?: typeof fetch}} deps
 */
export function createApp({ config, db, provider, emailSender, log = console, telegramFetch }) {
  db = db ?? openDb(config.dbPath);
  provider = provider ?? createProvider(config);
  emailSender = emailSender ?? createEmailSender(config, log);
  const prodamus = createProdamus(config);
  const tg = createTelegram(config, telegramFetch);
  const authLimit = rateLimiter({ windowMs: 10 * 60 * 1000, max: 30 });
  const inflight = new Set();

  const app = express();
  app.disable("x-powered-by");
  // behind Traefik in Docker: trust the private network hop so req.ip is the real client (per-client rate limits)
  app.set("trust proxy", "loopback, linklocal, uniquelocal");

  // CORS: Obsidian desktop (app://obsidian.md), mobile (capacitor://localhost, http://localhost) and the web pages themselves.
  // Lets the plugin fall back to browser fetch() when Obsidian's requestUrl cannot reach the server.
  const CORS_ORIGINS = new Set(["app://obsidian.md", "capacitor://localhost", "http://localhost", "https://localhost", "https://koramind.space", "https://api.koramind.space"]);
  app.use((req, res, next) => {
    const origin = req.get("origin");
    if (origin && CORS_ORIGINS.has(origin)) {
      res.set("Access-Control-Allow-Origin", origin);
      res.set("Vary", "Origin");
      res.set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Kora-Device");
      res.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      res.set("Access-Control-Max-Age", "86400");
    }
    if (req.method === "OPTIONS") return res.status(204).end();
    next();
  });

  // one access-log line per API request (no bodies, no tokens, no IPs): method, path, status, ms, origin, short user agent
  app.use((req, res, next) => {
    if (req.path === "/health") return next();
    const t0 = Date.now();
    res.on("finish", () => {
      const ua = (req.get("user-agent") ?? "").replace(/^.*?(obsidian\/[\d.]+|Electron\/[\d.]+|Chrome\/[\d.]+|curl\/[\d.]+).*$/i, "$1").slice(0, 40);
      log.info(`[req] ${req.method} ${req.path} ${res.statusCode} ${Date.now() - t0}ms origin=${req.get("origin") ?? "-"} ua=${ua || "-"}`);
    });
    next();
  });
  app.use(express.json({ limit: "512kb" }));
  app.use(express.urlencoded({ extended: true, limit: "256kb" })); // Prodamus webhooks are form-encoded

  // ---------- helpers

  const deviceKeys = (body) => {
    const keys = [];
    const id = typeof body?.deviceId === "string" ? body.deviceId.trim() : "";
    const hw = typeof body?.deviceHash === "string" ? body.deviceHash.trim() : "";
    if (id && id.length <= 200) keys.push(sha256(`${config.devicePepper}:id:${id}`));
    if (hw && hw.length <= 200) keys.push(sha256(`${config.devicePepper}:hw:${hw}`));
    return keys;
  };

  const getUserByEmail = (email) => db.prepare("SELECT * FROM users WHERE email = ?").get(String(email).trim().toLowerCase());

  async function sendCode(email) {
    const existing = db.prepare("SELECT sent_at FROM codes WHERE email = ?").get(email);
    if (existing && Date.now() - existing.sent_at < RESEND_COOLDOWN_MS) {
      throw new ApiError(429, "Please wait 30 seconds before requesting another code");
    }
    const code = newCode();
    db.prepare(
      "INSERT INTO codes (email, code_hash, expires_at, attempts, sent_at) VALUES (?, ?, ?, 0, ?) ON CONFLICT(email) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0, sent_at = excluded.sent_at",
    ).run(email, sha256(`${email}:${code}`), Date.now() + CODE_TTL_MS, Date.now());
    await emailSender.sendCode(email, code);
    return config.devExposeCodes ? { devCode: code } : {};
  }

  /** Free start: once per canonical email and at most FREE_GRANTS_PER_DEVICE per device key. */
  function maybeGrantFree(user, keys) {
    if (user.free_granted || config.freeTokens <= 0 || keys.length === 0) return 0;
    const sibling = db.prepare("SELECT 1 FROM users WHERE email_canonical = ? AND free_granted = 1 AND id != ?").get(user.email_canonical, user.id);
    if (sibling) return 0;
    for (const k of keys) {
      const d = db.prepare("SELECT free_grants FROM devices WHERE device_key = ?").get(k);
      if (d && d.free_grants >= config.freeGrantsPerDevice) return 0;
    }
    db.exec("BEGIN");
    try {
      for (const k of keys) {
        db.prepare(
          "INSERT INTO devices (device_key, free_grants, first_user_id, created_at) VALUES (?, 1, ?, ?) ON CONFLICT(device_key) DO UPDATE SET free_grants = free_grants + 1",
        ).run(k, user.id, Date.now());
      }
      db.prepare("UPDATE users SET free_granted = 1 WHERE id = ?").run(user.id);
      addLedger(db, { userId: user.id, delta: config.freeTokens, reason: "free-start" });
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    return config.freeTokens;
  }

  function createSession(userId, keys) {
    const token = newToken();
    const now = Date.now();
    db.prepare("INSERT INTO sessions (token_hash, user_id, device_key, created_at, expires_at) VALUES (?, ?, ?, ?, ?)").run(
      sha256(token),
      userId,
      keys[0] ?? null,
      now,
      now + config.sessionDays * 24 * 3600 * 1000,
    );
    return token;
  }

  const requireUser = wrap(async (req, _res, next) => {
    const m = /^Bearer\s+(.+)$/i.exec(req.get("authorization") ?? "");
    if (!m) throw new ApiError(401, "Not signed in");
    const s = db.prepare("SELECT * FROM sessions WHERE token_hash = ? AND expires_at > ?").get(sha256(m[1].trim()), Date.now());
    if (!s) throw new ApiError(401, "Session expired, please sign in again");
    const user = db.prepare("SELECT * FROM users WHERE id = ?").get(s.user_id);
    if (!user) throw new ApiError(401, "Account not found");
    req.user = user;
    req.sessionHash = s.token_hash;
    next();
  });

  const limitAuth = (req, _res, next) => {
    if (!authLimit(req.ip ?? "?")) return next(new ApiError(429, "Too many requests, try again later"));
    next();
  };

  // ---------- routes

  app.get("/health", (_req, res) => res.json({ ok: true, provider: provider.name }));

  app.post(
    "/auth/register",
    limitAuth,
    wrap(async (req, res) => {
      const email = String(req.body?.email ?? "").trim().toLowerCase();
      const password = String(req.body?.password ?? "");
      if (!isEmail(email)) throw new ApiError(400, "Invalid email");
      if (password.length < 8 || password.length > 200) throw new ApiError(400, "Password must be at least 8 characters");
      const existing = getUserByEmail(email);
      if (existing?.verified) throw new ApiError(409, "This email is already registered. Sign in instead.");
      const hash = await hashPassword(password);
      if (existing) db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hash, existing.id);
      else db.prepare("INSERT INTO users (email, email_canonical, password_hash) VALUES (?, ?, ?)").run(email, canonicalEmail(email), hash);
      const extra = await sendCode(email);
      res.status(201).json({ ok: true, ...extra });
    }),
  );

  app.post(
    "/auth/resend",
    limitAuth,
    wrap(async (req, res) => {
      const email = String(req.body?.email ?? "").trim().toLowerCase();
      const user = getUserByEmail(email);
      // do not reveal whether the email exists
      if (!user || user.verified) return res.json({ ok: true });
      res.json({ ok: true, ...(await sendCode(email)) });
    }),
  );

  app.post(
    "/auth/verify",
    limitAuth,
    wrap(async (req, res) => {
      const email = String(req.body?.email ?? "").trim().toLowerCase();
      const code = String(req.body?.code ?? "").trim();
      const row = db.prepare("SELECT * FROM codes WHERE email = ?").get(email);
      const user = getUserByEmail(email);
      if (!row || !user) throw new ApiError(400, "No pending confirmation for this email");
      if (row.attempts >= CODE_MAX_ATTEMPTS) throw new ApiError(429, "Too many wrong codes. Request a new code.");
      if (row.expires_at < Date.now()) throw new ApiError(400, "The code has expired. Request a new one.");
      if (sha256(`${email}:${code}`) !== row.code_hash) {
        db.prepare("UPDATE codes SET attempts = attempts + 1 WHERE email = ?").run(email);
        throw new ApiError(400, "Wrong code");
      }
      db.prepare("DELETE FROM codes WHERE email = ?").run(email);
      db.prepare("UPDATE users SET verified = 1 WHERE id = ?").run(user.id);
      const keys = deviceKeys(req.body);
      const freeGranted = maybeGrantFree({ ...user, verified: 1 }, keys);
      const token = createSession(user.id, keys);
      res.json({ token, email, balance: balanceOf(db, user.id), freeGranted });
    }),
  );

  app.post(
    "/auth/login",
    limitAuth,
    wrap(async (req, res) => {
      const email = String(req.body?.email ?? "").trim().toLowerCase();
      const user = getUserByEmail(email);
      const ok = user && (await verifyPassword(String(req.body?.password ?? ""), user.password_hash));
      if (!ok) throw new ApiError(401, "Wrong email or password");
      if (!user.verified) {
        const extra = await sendCode(email).catch(() => ({}));
        throw new ApiError(403, "Email is not confirmed yet. We sent a new code.", { needsVerification: true, ...extra });
      }
      const keys = deviceKeys(req.body);
      const freeGranted = maybeGrantFree(user, keys);
      const token = createSession(user.id, keys);
      res.json({ token, email, balance: balanceOf(db, user.id), freeGranted });
    }),
  );

  app.post(
    "/auth/forgot",
    limitAuth,
    wrap(async (req, res) => {
      const email = String(req.body?.email ?? "").trim().toLowerCase();
      if (!isEmail(email)) throw new ApiError(400, "Invalid email");
      const user = getUserByEmail(email);
      if (!user) return res.json({ ok: true }); // do not reveal if email exists
      const extra = await sendCode(email).catch(() => ({}));
      res.json({ ok: true, ...extra });
    }),
  );

  app.post(
    "/auth/reset",
    limitAuth,
    wrap(async (req, res) => {
      const email = String(req.body?.email ?? "").trim().toLowerCase();
      const code = String(req.body?.code ?? "").trim();
      const password = String(req.body?.password ?? "");
      if (password.length < 8 || password.length > 200) throw new ApiError(400, "Password must be at least 8 characters");
      const user = getUserByEmail(email);
      if (!user) throw new ApiError(400, "Wrong code");
      const row = db.prepare("SELECT * FROM codes WHERE email = ?").get(email);
      if (!row || row.expires_at < Date.now() || sha256(`${email}:${code}`) !== row.code_hash) {
        if (row) db.prepare("UPDATE codes SET attempts = attempts + 1 WHERE email = ?").run(email);
        throw new ApiError(400, "Wrong or expired code");
      }
      db.prepare("DELETE FROM codes WHERE email = ?").run(email);
      const hash = await hashPassword(password);
      db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hash, user.id);
      res.json({ ok: true });
    }),
  );

  app.post("/auth/logout", requireUser, (req, res) => {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(req.sessionHash);
    res.json({ ok: true });
  });

  app.get("/account", requireUser, (req, res) => {
    const usage = db
      .prepare("SELECT model, input_tokens, output_tokens, -delta AS charged, estimated, created_at FROM ledger WHERE user_id = ? AND reason = 'usage' ORDER BY id DESC LIMIT 50")
      .all(req.user.id)
      .map((r) => ({ ...r, estimated: !!r.estimated }));
    const grant = db.prepare("SELECT COALESCE(SUM(delta),0) AS g FROM ledger WHERE user_id = ? AND reason = 'free-start'").get(req.user.id);
    res.json({
      email: req.user.email,
      balance: balanceOf(db, req.user.id),
      freeTokensGranted: Number(grant.g),
      usage,
      packages: PACKAGES,
      paymentMethods: { card: prodamus.configured, stars: tg.configured },
      telegramLinked: telegramLinked(db, req.user.id),
    });
  });

  app.get("/v1/models", (_req, res) => {
    const { models, default: def } = config.models;
    res.json({
      object: "list",
      default: def,
      data: Object.entries(models).map(([id, m]) => ({ id, object: "model", label: m.label, multipliers: { input: m.in, output: m.out } })),
    });
  });

  app.post(
    "/v1/chat/completions",
    requireUser,
    wrap(async (req, res) => {
      const body = req.body ?? {};
      if (body.stream) throw new ApiError(400, "Streaming is not supported yet");
      if (!Array.isArray(body.messages) || body.messages.length === 0) throw new ApiError(400, "messages[] is required");
      const messages = body.messages.map((m) => ({ role: ["system", "user", "assistant"].includes(m?.role) ? m.role : "user", content: contentText(m?.content) }));
      const modelId = body.model || config.models.default;
      const model = config.models.models[modelId];
      if (!model) throw new ApiError(400, `Unknown model "${modelId}". See GET /v1/models`);

      const userId = req.user.id;
      if (inflight.has(userId)) throw new ApiError(429, "Another request is still running");
      inflight.add(userId);
      try {
        const balance = balanceOf(db, userId);
        const inputCost = Math.ceil(estimateMessagesTokens(messages) * model.in);
        if (balance <= 0 || inputCost >= balance) {
          throw new ApiError(402, "Not enough tokens. Buy access or use your own API key.", { balance, code: "insufficient_tokens" });
        }
        // cap the answer so that even a full-length reply fits into the balance
        const affordable = Math.floor((balance - inputCost) / model.out);
        const requested = Number.isFinite(body.max_tokens) && body.max_tokens > 0 ? Math.floor(body.max_tokens) : 1024;
        const maxTokens = Math.max(1, Math.min(requested, affordable, config.maxOutputTokens));

        const upstream = await provider.chat({
          model: model.upstream,
          messages,
          max_tokens: maxTokens,
          temperature: typeof body.temperature === "number" ? body.temperature : 0.4,
        });
        const text = upstream?.choices?.[0]?.message?.content ?? "";
        const usage = normalizeUsage(upstream?.usage, { messages, outputText: text });
        const charged = chargeFor(usage, model);
        addLedger(db, { userId, delta: -charged, reason: "usage", model: modelId, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, estimated: usage.estimated });
        res.json({
          id: upstream?.id ?? "kora-" + Date.now(),
          object: "chat.completion",
          model: modelId,
          choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: upstream?.choices?.[0]?.finish_reason ?? "stop" }],
          usage: { prompt_tokens: usage.inputTokens, completion_tokens: usage.outputTokens, total_tokens: usage.inputTokens + usage.outputTokens },
          kora: { charged, balance: balanceOf(db, userId), estimated: usage.estimated, max_tokens: maxTokens },
        });
      } finally {
        inflight.delete(userId);
      }
    }),
  );

  // ---------- billing (see docs/payments.md). Prices in PACKAGES are preliminary.

  app.get("/billing/packages", (_req, res) => res.json({ packages: PACKAGES, methods: { card: prodamus.configured, stars: tg.configured } }));

  app.post(
    "/billing/checkout",
    requireUser,
    wrap(async (req, res) => {
      const method = req.body?.method === "stars" ? "stars" : "card";
      const pkg = packageById(req.body?.packageId);
      if (!pkg) throw new ApiError(400, "Unknown packageId. See GET /billing/packages", { packages: PACKAGES });
      if (method === "stars") {
        // Deep link to the bot (/start buy_<pkg>); no Bot API call from the server.
        const { url } = starsCheckoutLink({ tg, pkg, botUsername: config.telegram?.botUsername });
        return res.json({ ok: true, method, url, packageId: pkg.id, amount: pkg.priceStars, currency: "XTR", preliminary: true, via: "bot" });
      }
      if (!prodamus.configured) throw notConfigured("Card");
      const orderNum = createOrder(db, { user: req.user, pkg, provider: "prodamus", amount: pkg.priceRub, currency: "RUB" });
      res.json({ ok: true, method, orderId: orderNum, url: prodamus.checkoutUrl({ user: req.user, pkg, orderNum }), amount: pkg.priceRub, currency: "RUB", preliminary: true });
    }),
  );

  // Prodamus calls this after a payment. The Sign header is an HMAC of the body; the redirect to urlSuccess proves nothing.
  const prodamusWebhook = wrap(async (req, res) => {
    if (!prodamus.configured) throw notConfigured("Card");
    const ev = prodamus.parseWebhook(req.body, req.get("sign"));
    if (!ev.valid) throw new ApiError(400, "Invalid signature");
    const order = ev.orderNum ? db.prepare("SELECT * FROM orders WHERE order_num = ? AND provider = 'prodamus'").get(ev.orderNum) : undefined;
    if (!order) {
      log.warn?.("prodamus webhook for unknown order", ev.orderNum);
      return res.status(200).send("ignored: unknown order"); // 200 so that Prodamus stops retrying
    }
    if (ev.status === "success") {
      creditOrder(db, order.order_num, { externalId: ev.externalId, paidAmount: ev.amount, paidCurrency: ev.currency });
    } else if (ev.status === "order_canceled") closeOrder(db, order.order_num, "canceled");
    else if (ev.status === "order_denied") closeOrder(db, order.order_num, "failed");
    res.status(200).send("success");
  });
  app.post("/billing/webhook/prodamus", prodamusWebhook);
  app.post("/billing/webhook", prodamusWebhook);

  app.post(
    "/billing/telegram/link",
    requireUser,
    wrap(async (req, res) => res.json({ ok: true, ...(await createLinkCode({ db, tg, user: req.user })) })),
  );

  // Telegram bot webhook (set with: npm run telegram:webhook). Protected by the secret token header.
  // In reply mode "webhook" the response body is the bot's answer ({ method, ...params }), executed by Telegram.
  app.post(
    "/telegram/webhook",
    wrap(async (req, res) => {
      if (!tg.configured) throw notConfigured("Telegram Stars");
      if (!tg.verifySecret(req.get("x-telegram-bot-api-secret-token"))) throw new ApiError(401, "Bad secret token");
      const { reply, ...out } = await handleUpdate({ update: req.body ?? {}, db, tg, log });
      if (config.telegram?.replyMode === "api") {
        // Legacy: call the Bot API directly (needs outbound access to Telegram or the relay).
        if (reply) {
          const { method, ...params } = reply;
          try {
            await tg.call(method, params);
          } catch (e) {
            if (method === "sendInvoice" && out.orderNum) closeOrder(db, out.orderNum, "failed");
            if (method !== "sendMessage") throw e;
            log.error?.("telegram sendMessage failed", e.message);
          }
        }
        return res.json({ ok: true, ...out });
      }
      // Default: answer inside the webhook response; Telegram executes the single method in the JSON body.
      res.type("application/json");
      return res.status(200).send(JSON.stringify(reply ?? { ok: true }));
    }),
  );

  // manual top-up until payments exist: curl -H "X-Admin-Token: ..." -d '{"email":"..","amount":100000}'
  app.post("/admin/credit", (req, res, next) => {
    if (!config.adminToken || req.get("x-admin-token") !== config.adminToken) return next(new ApiError(404, "Not found"));
    const user = getUserByEmail(req.body?.email ?? "");
    const amount = Math.trunc(Number(req.body?.amount));
    if (!user || !Number.isFinite(amount) || amount === 0) return next(new ApiError(400, "email and non-zero amount required"));
    addLedger(db, { userId: user.id, delta: amount, reason: `admin:${String(req.body?.note ?? "credit").slice(0, 60)}` });
    res.json({ ok: true, balance: balanceOf(db, user.id) });
  });

  app.use(express.static(join(dirname(fileURLToPath(import.meta.url)), "..", "public")));

  // ---------- errors
  app.use((req, _res, next) => next(new ApiError(404, `No route ${req.method} ${req.path}`)));
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof PaymentError) return res.status(err.status).json({ error: { message: err.message, code: err.code } });
    const status = err.status ?? (err.type === "entity.parse.failed" ? 400 : 500);
    if (status >= 500) log.error(err);
    res.status(status).json({ error: { message: status >= 500 && !err.status ? "Internal error" : err.message }, ...(err.extra ?? {}) });
  });

  return { app, db };
}
