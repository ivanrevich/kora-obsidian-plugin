import { test } from "node:test";
import assert from "node:assert/strict";
import { AnthropicClient, GeminiClient, OpenAICompatibleClient } from "../src/llm/providers";
import { HttpError, type HttpFn, type HttpRequest } from "../src/llm/http";

function fake(status: number, json: unknown): { http: HttpFn; calls: HttpRequest[] } {
	const calls: HttpRequest[] = [];
	return { calls, http: async (req) => (calls.push(req), { status, json, text: JSON.stringify(json) }) };
}
const msgs = [
	{ role: "system" as const, content: "sys" },
	{ role: "user" as const, content: "hello" },
];

test("OpenAI-compatible client: request shape and usage", async () => {
	const { http, calls } = fake(200, { model: "m", choices: [{ message: { content: "hi" } }], usage: { prompt_tokens: 3, completion_tokens: 1 } });
	const r = await new OpenAICompatibleClient(http, { baseUrl: "https://x.ai/v1/", apiKey: "k", model: "m" }).chat(msgs, { maxTokens: 10 });
	assert.equal(calls[0]!.url, "https://x.ai/v1/chat/completions");
	assert.equal(calls[0]!.headers!.Authorization, "Bearer k");
	assert.equal(JSON.parse(calls[0]!.body!).max_tokens, 10);
	assert.equal(r.text, "hi");
	assert.deepEqual(r.usage, { inputTokens: 3, outputTokens: 1, estimated: false });
});

test("OpenAI-compatible client estimates when usage is missing (e.g. some local servers)", async () => {
	const { http } = fake(200, { choices: [{ message: { content: "abcdefgh" } }] });
	const r = await new OpenAICompatibleClient(http, { baseUrl: "http://localhost:11434/v1", apiKey: "", model: "llama" }).chat(msgs, { maxTokens: 10 });
	assert.equal(r.usage.estimated, true);
	assert.equal(r.usage.outputTokens, 2);
});

test("Anthropic client: system split out, usage mapped", async () => {
	const { http, calls } = fake(200, { content: [{ type: "text", text: "yo" }], usage: { input_tokens: 7, output_tokens: 2 } });
	const r = await new AnthropicClient(http, { apiKey: "k", model: "claude" }).chat(msgs, { maxTokens: 10 });
	const body = JSON.parse(calls[0]!.body!);
	assert.equal(calls[0]!.url, "https://api.anthropic.com/v1/messages");
	assert.equal(body.system, "sys");
	assert.equal(body.messages.length, 1);
	assert.equal(calls[0]!.headers!["x-api-key"], "k");
	assert.deepEqual(r.usage, { inputTokens: 7, outputTokens: 2, estimated: false });
});

test("Gemini client: contents + usageMetadata", async () => {
	const { http, calls } = fake(200, { candidates: [{ content: { parts: [{ text: "g" }] } }], usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 1 } });
	const r = await new GeminiClient(http, { apiKey: "k", model: "gemini-2.0-flash" }).chat(msgs, { maxTokens: 10, json: true });
	assert.match(calls[0]!.url, /models\/gemini-2\.0-flash:generateContent$/);
	const body = JSON.parse(calls[0]!.body!);
	assert.equal(body.systemInstruction.parts[0].text, "sys");
	assert.equal(body.generationConfig.responseMimeType, "application/json");
	assert.equal(r.text, "g");
	assert.equal(r.usage.inputTokens, 4);
});

test("HTTP errors surface the provider message", async () => {
	const { http } = fake(401, { error: { message: "Invalid API key" } });
	await assert.rejects(new OpenAICompatibleClient(http, { baseUrl: "https://x", apiKey: "bad", model: "m" }).chat(msgs, { maxTokens: 5 }), (e: unknown) => e instanceof HttpError && e.status === 401 && e.message === "Invalid API key");
});
