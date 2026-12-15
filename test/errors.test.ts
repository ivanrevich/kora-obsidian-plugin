import { test } from "node:test";
import assert from "node:assert/strict";
import { authErrorKey } from "../src/api/errors";
import { HttpError } from "../src/llm/http";
import { DEFAULT_SETTINGS } from "../src/settings";
import { BACKEND_URL } from "../src/api/backend";

test("network failures (no HTTP status) map to the 'cannot reach server' message", () => {
	assert.equal(authErrorKey(new Error("net::ERR_CONNECTION_REFUSED")), "errNetwork");
	assert.equal(authErrorKey(new TypeError("Failed to fetch")), "errNetwork");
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
