import { test } from "node:test";
import assert from "node:assert/strict";
import { authErrorKey } from "../src/api/errors";
import { HttpError, NetworkError, withFallback, withRoutes, withTimeout, type HttpFn } from "../src/llm/http";
import { DEFAULT_SETTINGS } from "../src/settings";
import { BACKEND_URL } from "../src/api/backend";

test("network failures (no HTTP status) map to the 'cannot reach server' message", () => {
	assert.equal(authErrorKey(new Error("net::ERR_CONNECTION_REFUSED")), "errNetwork");
	assert.equal(authErrorKey(new TypeError("Failed to fetch")), "errNetwork");
});

test("an unexpected non-network error is not shown as a network problem", () => {
	assert.equal(authErrorKey(new TypeError("Cannot read properties of undefined (reading 'x')")), null);
	assert.equal(authErrorKey(new NetworkError("boom", "requestUrl: boom")), "errNetwork");
});

test("withFallback: uses the second transport when the first gets no response, reports both errors when both fail", async () => {
	const ok: HttpFn = async () => ({ status: 200, json: { ok: true }, text: "{}" });
	const bad = (m: string): HttpFn => async () => {
		throw new Error(m);
	};
	const req = { url: "https://x/y", method: "GET" as const };
	assert.equal((await withFallback(bad("net::ERR_FAILED"), ok)(req)).status, 200);
	assert.equal((await withFallback(ok, bad("never"))(req)).status, 200);
	await assert.rejects(withFallback(bad("net::ERR_A"), bad("Failed to fetch"))(req), (e: unknown) => {
		const n = e as NetworkError;
		return n instanceof NetworkError && n.details.includes("net::ERR_A") && n.details.includes("Failed to fetch");
	});
});

test("backend auth errors map to keys", () => {
	assert.equal(authErrorKey(new HttpError(401, "Wrong email or password")), "errWrongCreds");
	assert.equal(authErrorKey(new HttpError(400, "Wrong code")), "errWrongCode");
	assert.equal(authErrorKey(new HttpError(400, "The code has expired. Request a new one.")), "errCodeExpired");
	assert.equal(authErrorKey(new HttpError(409, "This email is already registered. Sign in instead.")), "errExists");
	assert.equal(authErrorKey(new HttpError(400, "Password must be at least 8 characters")), "errShortPassword");
	assert.equal(authErrorKey(new HttpError(429, "Please wait 30 seconds before requesting another code")), "errWait");
	assert.equal(authErrorKey(new HttpError(429, "Too many requests, try again later")), "errTooMany");
	assert.equal(authErrorKey(new HttpError(502, "Could not send the confirmation email. Please try again later.")), "errMailFail");
	assert.equal(authErrorKey(new HttpError(500, "boom")), "errServer");
});

test("the server address is fixed: not a setting, production URL", () => {
	assert.equal(BACKEND_URL, "https://api.koramind.space");
	assert.ok(!("backendUrl" in DEFAULT_SETTINGS));
});

test("withRoutes: direct first, relay on network failure, route remembered, non-JSON relay answers rejected", async () => {
	const seen: string[] = [];
	let directUp = false;
	const http: HttpFn = async (req) => {
		seen.push(req.url);
		if (req.url.startsWith("https://direct")) {
			if (!directUp) throw new Error("net::ERR_CONNECTION_TIMED_OUT");
			return { status: 200, json: { via: "direct" }, text: "{}" };
		}
		return { status: 401, json: { error: { message: "Wrong email or password" } }, text: "{}" };
	};
	const routed = withRoutes(http, "https://direct", ["https://relay"]);
	const r = await routed({ url: "https://direct/auth/login", method: "POST" });
	assert.equal(r.status, 401, "the relay's real HTTP answers are returned as they are");
	assert.deepEqual(seen, ["https://direct/auth/login", "https://relay/auth/login"]);
	assert.equal(routed.active(), "https://relay");
	seen.length = 0;
	await routed({ url: "https://direct/health", method: "GET" });
	assert.deepEqual(seen, ["https://relay/health"], "the working route is tried first afterwards");
	// foreign URLs are untouched
	await routed({ url: "https://other/x", method: "GET" });
	assert.equal(seen.at(-1), "https://other/x");
	// a relay that answers with a plain page is not an API answer
	const bad = withRoutes(async (req) => {
		if (req.url.startsWith("https://direct")) throw new Error("net::ERR_FAILED");
		return { status: 200, json: undefined, text: "ok" };
	}, "https://direct", ["https://relay"]);
	await assert.rejects(bad({ url: "https://direct/auth/login", method: "POST" }), (e: unknown) => e instanceof NetworkError && e.details.includes("[https://relay]"));
	void directUp;
});

test("withTimeout: a hanging request fails after the limit, skipped requests are left alone", async () => {
	const hang: HttpFn = () => new Promise(() => undefined);
	await assert.rejects(withTimeout(hang, 20)({ url: "https://x/health", method: "GET" }), /no response/);
	const slow: HttpFn = () => new Promise((r) => setTimeout(() => r({ status: 200, json: {}, text: "{}" }), 60));
	assert.equal((await withTimeout(slow, 20, () => true)({ url: "https://x/v1/chat/completions", method: "POST" })).status, 200);
});
