import { test } from "node:test";
import assert from "node:assert/strict";
import { startServer, signUp } from "./helpers.js";
import { addLedger } from "../src/db.js";

const msg = (content) => ({ messages: [{ role: "system", content: "KORA_TASK: ask" }, { role: "user", content }], max_tokens: 500 });

test("proxy charges exactly the provider usage (default model x1)", async () => {
  const s = await startServer();
  try {
    const { token } = await signUp(s.call, "p@test.io", "dev-p");
    const r = await s.call("POST", "/v1/chat/completions", msg("hello"), token);
    assert.equal(r.status, 200);
    assert.match(r.body.choices[0].message.content, /mock/);
    // mock reports 100 prompt + 50 completion tokens
    assert.deepEqual(r.body.usage, { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 });
    assert.equal(r.body.kora.charged, 150);
    assert.equal(r.body.kora.estimated, false);
    assert.equal(r.body.kora.balance, 5000 - 150);
    const acc = await s.call("GET", "/account", undefined, token);
    assert.equal(acc.body.balance, 4850);
    assert.equal(acc.body.usage[0].charged, 150);
  } finally {
    await s.close();
  }
});

test("model multipliers: reasoner costs 2x input and 4x output", async () => {
  const s = await startServer();
  try {
    const { token } = await signUp(s.call, "m@test.io", "dev-m");
    const r = await s.call("POST", "/v1/chat/completions", { ...msg("hi"), model: "kora-reasoner" }, token);
    assert.equal(r.status, 200);
    assert.equal(r.body.kora.charged, 100 * 2 + 50 * 4);
    const unknown = await s.call("POST", "/v1/chat/completions", { ...msg("hi"), model: "gpt-17" }, token);
    assert.equal(unknown.status, 400);
  } finally {
    await s.close();
  }
});

test("without provider usage the charge is estimated and flagged", async () => {
  const s = await startServer();
  try {
    const { token } = await signUp(s.call, "e@test.io", "dev-e");
    const r = await s.call("POST", "/v1/chat/completions", msg("please answer [[no-usage]]"), token);
    assert.equal(r.status, 200);
    assert.equal(r.body.kora.estimated, true);
    assert.ok(r.body.kora.charged > 0);
    assert.equal(r.body.kora.charged, r.body.usage.prompt_tokens + r.body.usage.completion_tokens);
  } finally {
    await s.close();
  }
});

test("402 when the balance is used up; max_tokens is capped to what the balance can pay", async () => {
  let lastBody;
  const spy = {
    name: "spy",
    async chat(body) {
      lastBody = body;
      return { choices: [{ message: { content: "ok" } }], usage: { prompt_tokens: 10, completion_tokens: 5 } };
    },
  };
  const s = await startServer({}, { provider: spy });
  try {
    const { token } = await signUp(s.call, "z@test.io", "dev-z");
    const user = s.db.prepare("SELECT id FROM users WHERE email = ?").get("z@test.io");
    // leave 300 tokens on the balance
    addLedger(s.db, { userId: user.id, delta: -4700, reason: "test" });
    const r = await s.call("POST", "/v1/chat/completions", { messages: [{ role: "user", content: "hi" }], max_tokens: 4000 }, token);
    assert.equal(r.status, 200);
    assert.ok(lastBody.max_tokens < 300, `max_tokens was capped to ${lastBody.max_tokens}`);
    assert.equal(lastBody.model, "deepseek-chat", "upstream model id from models.json");

    addLedger(s.db, { userId: user.id, delta: -1000, reason: "test" });
    const broke = await s.call("POST", "/v1/chat/completions", { messages: [{ role: "user", content: "hi" }] }, token);
    assert.equal(broke.status, 402);
    assert.equal(broke.body.code, "insufficient_tokens");
  } finally {
    await s.close();
  }
});

test("billing checkout reports not-configured without keys; admin credit works only with ADMIN_TOKEN", async () => {
  const s = await startServer({ adminToken: "secret-admin" });
  try {
    const { token } = await signUp(s.call, "b@test.io", "dev-b");
    const co = await s.call("POST", "/billing/checkout", { packageId: "starter" }, token);
    assert.equal(co.status, 503);
    assert.equal(co.body.error.code, "payments_not_configured");
    assert.equal((await s.call("POST", "/admin/credit", { email: "b@test.io", amount: 1000 })).status, 404);
    const ok = await s.call("POST", "/admin/credit", { email: "b@test.io", amount: 1000 }, undefined, { "X-Admin-Token": "secret-admin" });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.balance, 6000);
  } finally {
    await s.close();
  }
});

test("models endpoint lists multipliers", async () => {
  const s = await startServer();
  try {
    const r = await s.call("GET", "/v1/models");
    assert.equal(r.body.default, "kora-default");
    assert.deepEqual(r.body.data.find((m) => m.id === "kora-reasoner").multipliers, { input: 2, output: 4 });
  } finally {
    await s.close();
  }
});

test("PROVIDER=openai without a key starts and answers 503 without charging", async () => {
  const s = await startServer({ provider: "openai", upstreamApiKey: "" });
  try {
    const { token } = await signUp(s.call, "nokey@test.io", "dev-nokey");
    const h = await s.call("GET", "/health");
    assert.equal(h.status, 200);
    assert.equal(h.body.provider, "unconfigured");
    const r = await s.call("POST", "/v1/chat/completions", msg("hello"), token);
    assert.equal(r.status, 503);
    const acc = await s.call("GET", "/account", undefined, token);
    assert.equal(acc.body.balance, 5000);
  } finally {
    await s.close();
  }
});
