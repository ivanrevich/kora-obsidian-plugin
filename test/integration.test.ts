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
import { qgenFragmentMessages, qgenGradeMessages, pretestMessages, questionsMessages } from "../src/core/prompts";
import { parsePretest } from "../src/core/pretest";
import { goodQuestions, parseFragment, parseQgenGrade } from "../src/core/qgen";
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
		assert.equal(v.balance, 20000);

		const client = new KoraClient(fetchHttp, { backendUrl: s.base, sessionToken: v.token, deviceId: device.installationId });
		const res = await client.chat(questionsMessages("Arithmetic", "", 3, ["single", "numeric"], "auto"), { maxTokens: 800, json: true });
		const qs = parseQuestions(res.text);
		assert.ok(qs.length >= 3, "mock returns a parsable quiz");
		assert.equal(res.charged, 150);
		assert.equal(res.balance, 19850);

		const acc = await api.account(v.token);
		assert.equal(acc.balance, 19850);

		// new modes through the proxy: guess-first question, fragment, question rating (each call is charged)
		const pre = parsePretest((await client.chat(pretestMessages({ topic: "t", title: "T", steps: [{ title: "s", goal: "" }], done: 0, createdAt: 0 }, 0, "", "auto"), { maxTokens: 500, json: true })).text);
		assert.ok(pre.prompt && pre.answer);
		const frag = parseFragment((await client.chat(qgenFragmentMessages("note", "", "auto"), { maxTokens: 500, json: true })).text);
		const graded = await client.chat(qgenGradeMessages(frag.fragment, ["q1", "q2"], "auto"), { maxTokens: 800, json: true });
		const rated = parseQgenGrade(graded.text, ["q1", "q2"]);
		assert.equal(rated.ratings.length, 2);
		assert.ok(goodQuestions(rated).length >= 1);
		assert.equal(graded.balance, 19850 - 3 * 150);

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

test("plugin <-> backend: packages, checkout (card) and the 'not configured' error", async () => {
	const device = { installationId: "plugin-install-pay", deviceHash: "" };
	// no payment keys: clear error the plugin turns into a notice
	const s0 = await startServer();
	try {
		const api = new KoraBackend(fetchHttp, s0.base, device);
		const reg = await api.register("pay0@example.com", "password123");
		const v = await api.verify("pay0@example.com", reg.devCode!);
		const pk = await api.packages();
		assert.equal(pk.packages.length, 3);
		assert.deepEqual(pk.methods, { card: false, stars: false });
		await assert.rejects(api.checkout(v.token, "starter", "card"), (e: unknown) => e instanceof HttpError && e.status === 503);
		await assert.rejects(api.telegramLink(v.token), (e: unknown) => e instanceof HttpError && e.status === 503);
	} finally {
		await s0.close();
	}
	// with keys: a signed Prodamus URL comes back
	const s1 = await startServer({ prodamus: { payformUrl: "https://kora.payform.ru", secretKey: "k", sys: "", demoMode: true } });
	try {
		const api = new KoraBackend(fetchHttp, s1.base, device);
		const reg = await api.register("pay1@example.com", "password123");
		const v = await api.verify("pay1@example.com", reg.devCode!);
		const co = await api.checkout(v.token, "student", "card");
		assert.equal(new URL(co.url).origin, "https://kora.payform.ru");
		assert.equal(new URL(co.url).searchParams.get("do"), "pay");
		assert.equal(co.currency, "RUB");
	} finally {
		await s1.close();
	}
});
