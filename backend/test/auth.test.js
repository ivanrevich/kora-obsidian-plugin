import { test } from "node:test";
import assert from "node:assert/strict";
import { startServer, signUp } from "./helpers.js";

test("register -> verify -> login -> account, with 5000 free tokens", async () => {
  const s = await startServer();
  try {
    const reg = await s.call("POST", "/auth/register", { email: "Ann@Example.com", password: "password123", deviceId: "dev-1" });
    assert.equal(reg.status, 201);
    assert.match(reg.body.devCode, /^\d{6}$/);

    // not verified yet -> login refused with needsVerification
    const early = await s.call("POST", "/auth/login", { email: "ann@example.com", password: "password123", deviceId: "dev-1" });
    assert.equal(early.status, 403);
    assert.equal(early.body.needsVerification, true);

    // a new code may have been sent by the login attempt only after cooldown; the first one is still valid
    const ver = await s.call("POST", "/auth/verify", { email: "ann@example.com", code: reg.body.devCode, deviceId: "dev-1" });
    assert.equal(ver.status, 200);
    assert.equal(ver.body.balance, 5000);
    assert.equal(ver.body.freeGranted, 5000);
    assert.ok(ver.body.token.length > 20);

    const bad = await s.call("POST", "/auth/login", { email: "ann@example.com", password: "wrong-pass", deviceId: "dev-1" });
    assert.equal(bad.status, 401);

    const login = await s.call("POST", "/auth/login", { email: "ann@example.com", password: "password123", deviceId: "dev-1" });
    assert.equal(login.status, 200);
    assert.equal(login.body.balance, 5000, "logging in again does not grant twice");

    const acc = await s.call("GET", "/account", undefined, login.body.token);
    assert.equal(acc.status, 200);
    assert.equal(acc.body.email, "ann@example.com");
    assert.equal(acc.body.freeTokensGranted, 5000);

    const out = await s.call("POST", "/auth/logout", {}, login.body.token);
    assert.equal(out.status, 200);
    const after = await s.call("GET", "/account", undefined, login.body.token);
    assert.equal(after.status, 401);

    const dup = await s.call("POST", "/auth/register", { email: "ann@example.com", password: "password123" });
    assert.equal(dup.status, 409);
  } finally {
    await s.close();
  }
});

test("only one free start per device (installation id or hardware hash)", async () => {
  const s = await startServer();
  try {
    const a = await signUp(s.call, "a@test.io", "dev-A", { deviceHash: "hw-1" });
    assert.equal(a.balance, 5000);
    const b = await signUp(s.call, "b@test.io", "dev-A");
    assert.equal(b.balance, 0, "same installation id");
    const c = await signUp(s.call, "c@test.io", "dev-NEW", { deviceHash: "hw-1" });
    assert.equal(c.balance, 0, "new installation id but same hardware hash");
    const d = await signUp(s.call, "d@test.io", "dev-D", { deviceHash: "hw-2" });
    assert.equal(d.balance, 5000, "a different device gets its own free start");
    const noDevice = await signUp(s.call, "e@test.io", undefined);
    assert.equal(noDevice.balance, 0, "no device id -> no free tokens");
  } finally {
    await s.close();
  }
});

test("gmail aliases share one free start", async () => {
  const s = await startServer();
  try {
    assert.equal((await signUp(s.call, "john.doe@gmail.com", "d1")).balance, 5000);
    assert.equal((await signUp(s.call, "johndoe+kora@gmail.com", "d2")).balance, 0);
  } finally {
    await s.close();
  }
});

test("wrong codes are limited to 5 attempts", async () => {
  const s = await startServer();
  try {
    const reg = await s.call("POST", "/auth/register", { email: "x@test.io", password: "password123", deviceId: "d" });
    for (let i = 0; i < 5; i++) {
      const r = await s.call("POST", "/auth/verify", { email: "x@test.io", code: "000000" === reg.body.devCode ? "111111" : "000000" });
      assert.equal(r.status, 400);
    }
    const locked = await s.call("POST", "/auth/verify", { email: "x@test.io", code: reg.body.devCode });
    assert.equal(locked.status, 429, "even the right code is refused after 5 wrong ones");
  } finally {
    await s.close();
  }
});

test("validation: bad email, short password, no session", async () => {
  const s = await startServer();
  try {
    assert.equal((await s.call("POST", "/auth/register", { email: "nope", password: "password123" })).status, 400);
    assert.equal((await s.call("POST", "/auth/register", { email: "a@b.co", password: "short" })).status, 400);
    assert.equal((await s.call("GET", "/account")).status, 401);
    assert.equal((await s.call("POST", "/v1/chat/completions", { messages: [{ role: "user", content: "hi" }] })).status, 401);
  } finally {
    await s.close();
  }
});
