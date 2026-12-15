import { createApp } from "../src/app.js";
import { openDb } from "../src/db.js";
import { configFromEnv } from "../src/config.js";

export const silentLog = { info() {}, error() {}, warn() {}, log() {} };

/** Start an app on a random port with an in-memory DB and the mock provider. */
export async function startServer(overrides = {}, deps = {}) {
  const config = { ...configFromEnv({ MODELS_FILE: new URL("../models.json", import.meta.url).pathname }), dbPath: ":memory:", devExposeCodes: true, provider: "mock", ...overrides };
  const { app, db } = createApp({ config, db: openDb(":memory:"), log: silentLog, ...deps });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body, token, headers = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };
  return { base, db, config, call, close: () => new Promise((r) => server.close(r)) };
}

/** register + verify, returns { token, balance, freeGranted } */
export async function signUp(call, email, deviceId, extra = {}) {
  const reg = await call("POST", "/auth/register", { email, password: "password123", deviceId, ...extra });
  if (reg.status !== 201) throw new Error("register failed: " + JSON.stringify(reg.body));
  const ver = await call("POST", "/auth/verify", { email, code: reg.body.devCode, deviceId, ...extra });
  if (ver.status !== 200) throw new Error("verify failed: " + JSON.stringify(ver.body));
  return ver.body;
}
