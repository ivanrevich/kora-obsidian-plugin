import { test } from "node:test";
import assert from "node:assert/strict";
import { chargeFor, estimateTokens, estimateMessagesTokens, normalizeUsage } from "../src/tokens.js";
import { canonicalEmail, hashPassword, verifyPassword } from "../src/security.js";

test("normalizeUsage reads OpenAI, Anthropic and Gemini usage blocks", () => {
  const fb = { messages: [], outputText: "" };
  assert.deepEqual(normalizeUsage({ prompt_tokens: 12, completion_tokens: 7 }, fb), { inputTokens: 12, outputTokens: 7, estimated: false });
  assert.deepEqual(normalizeUsage({ input_tokens: 10, cache_read_input_tokens: 5, output_tokens: 3 }, fb), { inputTokens: 15, outputTokens: 3, estimated: false });
  assert.deepEqual(normalizeUsage({ promptTokenCount: 9, candidatesTokenCount: 4, thoughtsTokenCount: 2 }, fb), { inputTokens: 9, outputTokens: 6, estimated: false });
});

test("estimate when usage is missing", () => {
  const u = normalizeUsage(undefined, { messages: [{ role: "user", content: "abcdefgh" }], outputText: "привет" });
  assert.equal(u.estimated, true);
  assert.equal(u.inputTokens, 3 + 4 + 2);
  assert.equal(u.outputTokens, 3);
  assert.equal(estimateTokens("学习"), 2);
  assert.equal(estimateMessagesTokens([]), 3);
});

test("chargeFor applies multipliers and rounds up", () => {
  assert.equal(chargeFor({ inputTokens: 10, outputTokens: 10 }, { in: 1, out: 1 }), 20);
  assert.equal(chargeFor({ inputTokens: 3, outputTokens: 1 }, { in: 0.5, out: 1 }), 3);
});

test("password hashing and email canonicalisation", async () => {
  const h = await hashPassword("password123");
  assert.ok(await verifyPassword("password123", h));
  assert.ok(!(await verifyPassword("password124", h)));
  assert.equal(canonicalEmail("J.Doe+x@GoogleMail.com"), "jdoe@gmail.com");
  assert.equal(canonicalEmail("a.b+c@mail.ru"), "a.b@mail.ru");
});
