import { test } from "node:test";
import assert from "node:assert/strict";
import { createEmailSender, renderCodeEmail } from "../src/email.js";
import { configFromEnv } from "../src/config.js";
import { startServer } from "./helpers.js";

const smtpEnv = { EMAIL_TRANSPORT: "smtp", SMTP_HOST: "smtp.example.test", SMTP_USER: "u@example.test", SMTP_PASS: "s3cret", EMAIL_FROM: "Kora <u@example.test>" };
const quiet = { info() {}, error() {}, warn() {}, log() {} };

test("config: SMTP_SECURE defaults to true on 465 and false on 587", () => {
  assert.equal(configFromEnv({ ...smtpEnv, SMTP_PORT: "465" }).smtp.secure, true);
  assert.equal(configFromEnv({ ...smtpEnv, SMTP_PORT: "587" }).smtp.secure, false);
  assert.equal(configFromEnv({ ...smtpEnv, SMTP_PORT: "587", SMTP_SECURE: "true" }).smtp.secure, true);
  assert.equal(configFromEnv({}).emailTransport, "console");
});

test("smtp transport sends a RU/EN code email through the mocked transport", async () => {
  const sent = [];
  let options;
  const sender = createEmailSender(configFromEnv(smtpEnv), quiet, {
    createTransport: (o) => {
      options = o;
      return { sendMail: async (m) => void sent.push(m) };
    },
  });
  await sender.sendCode("ann@example.com", "123456");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "ann@example.com");
  assert.equal(sent[0].from, "Kora <u@example.test>");
  assert.match(sent[0].subject, /Код входа Kora/);
  assert.match(sent[0].text, /123456/);
  assert.match(sent[0].text, /confirmation code/);
  assert.match(sent[0].html, /123456/);
  assert.deepEqual({ host: options.host, port: options.port, secure: options.secure, user: options.auth.user }, { host: "smtp.example.test", port: 465, secure: true, user: "u@example.test" });
});

test("smtp transport: failure becomes 502 and the password is not logged", async () => {
  const logged = [];
  const sender = createEmailSender(configFromEnv(smtpEnv), { ...quiet, error: (m) => logged.push(m) }, {
    createTransport: () => ({ sendMail: async () => { throw Object.assign(new Error("auth failed for s3cret"), { code: "EAUTH", responseCode: 535 }); } }),
  });
  await assert.rejects(sender.sendCode("a@b.co", "000000"), (e) => e.status === 502 && !/s3cret/.test(e.message));
  assert.ok(logged.length === 1 && !logged[0].includes("s3cret"));
});

test("smtp transport needs host, user, password and from; unknown transports are rejected", () => {
  assert.throws(() => createEmailSender(configFromEnv({ EMAIL_TRANSPORT: "smtp" }), quiet), /SMTP_HOST/);
  assert.throws(() => createEmailSender(configFromEnv({ ...smtpEnv, EMAIL_FROM: "" }), quiet), /EMAIL_FROM/);
  assert.throws(() => createEmailSender(configFromEnv({ EMAIL_TRANSPORT: "pigeon" }), quiet), /Unknown EMAIL_TRANSPORT/);
});

test("register sends the generated code by email", async () => {
  const sent = [];
  const s = await startServer({}, { emailSender: { sendCode: async (email, code) => void sent.push({ email, code }) } });
  try {
    const reg = await s.call("POST", "/auth/register", { email: "mail@test.io", password: "password123", deviceId: "dev-mail" });
    assert.equal(reg.status, 201);
    assert.deepEqual(sent.map((x) => x.email), ["mail@test.io"]);
    assert.equal(sent[0].code, reg.body.devCode);
  } finally {
    await s.close();
  }
});

test("renderCodeEmail contains the code in text and html", () => {
  const m = renderCodeEmail("654321");
  assert.ok(m.text.includes("654321") && m.html.includes("654321"));
});
