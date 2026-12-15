/**
 * End-to-end: the plugin's own clients (KoraBackend + KoraClient) against the real
 * backend app with the mock provider. Requires `npm install` in backend/ first.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { KoraBackend } from "../src/api/backend";
import { KoraClient } from "../src/llm/providers";
import { HttpError, type HttpFn } from "../src/llm/http";
import { parseQuestions } from "../src/core/questions";
import { questionsMessages } from "../src/core/prompts";
// @ts-expect-error plain JS module without types
import { startServer } from "../backend/test/helpers.js";

const fetchHttp: HttpFn = async (req) => {
	const res = await fetch(req.url, { method: req.method, headers: req.headers, body: req.body });
	const text = await res.text();
	let json: unknown;
	try {
		json = JSON.parse(text);
	} catch {
		json = undefined;
	}
	return { status: res.status, json, text };
};

test("plugin <-> backend: sign up, generate questions through the proxy, balance goes down", async () => {
	const s = await startServer();
	try {
		const device = { installationId: "plugin-install-1", deviceHash: "hw-hash" };
		const api = new KoraBackend(fetchHttp, s.base, device);
		const reg = await api.register("student@example.com", "password123");
		assert.ok(reg.devCode);
		const v = await api.verify("student@example.com", reg.devCode!);
		assert.equal(v.balance, 5000);

		const client = new KoraClient(fetchHttp, { backendUrl: s.base, sessionToken: v.token, deviceId: device.installationId });
		const res = await client.chat(questionsMessages("Arithmetic", "", 3, ["single", "numeric"], "auto"), { maxTokens: 800, json: true });
		const qs = parseQuestions(res.text);
		assert.ok(qs.length >= 3, "mock returns a parsable quiz");
		assert.equal(res.charged, 150);
		assert.equal(res.balance, 4850);

		const acc = await api.account(v.token);
		assert.equal(acc.balance, 4850);

		const second = new KoraBackend(fetchHttp, s.base, device);
		const r2 = await second.register("friend@example.com", "password123");
		const v2 = await second.verify("friend@example.com", r2.devCode!);
		assert.equal(v2.balance, 0, "second account from the same installation gets no free tokens");
		const broke = new KoraClient(fetchHttp, { backendUrl: s.base, sessionToken: v2.token, deviceId: device.installationId });
		await assert.rejects(broke.chat([{ role: "user", content: "hi" }], { maxTokens: 50 }), (e: unknown) => e instanceof HttpError && e.status === 402);
	} finally {
		await s.close();
	}
});
