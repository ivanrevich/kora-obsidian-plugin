/**
 * Email delivery for confirmation codes.
 * - "console" (default): prints the code to the server log (local development).
 * - "smtp": sends a RU/EN email through SMTP with nodemailer (SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, EMAIL_FROM).
 * - "silent": does nothing (tests).
 */

/** Plain text and HTML bodies of the code email (Russian first, then English). */
export function renderCodeEmail(code, ttlMinutes = 15) {
  const subject = "Код входа Kora / Kora sign-in code";
  const text = [
    `Ваш код подтверждения Kora: ${code}`,
    `Код действует ${ttlMinutes} минут. Если вы не запрашивали код, просто проигнорируйте это письмо.`,
    "",
    `Your Kora confirmation code: ${code}`,
    `The code is valid for ${ttlMinutes} minutes. If you did not request it, just ignore this email.`,
  ].join("\n");
  const html =
    '<div style="font-family:Arial,sans-serif;font-size:15px;color:#222">' +
    `<p>Ваш код подтверждения Kora:</p><p style="font-size:28px;font-weight:bold;letter-spacing:4px">${code}</p>` +
    `<p>Код действует ${ttlMinutes} минут. Если вы не запрашивали код, просто проигнорируйте это письмо.</p><hr>` +
    `<p>Your Kora confirmation code:</p><p style="font-size:28px;font-weight:bold;letter-spacing:4px">${code}</p>` +
    `<p>The code is valid for ${ttlMinutes} minutes. If you did not request it, just ignore this email.</p></div>`;
  return { subject, text, html };
}

/**
 * @param {ReturnType<import("./config.js").configFromEnv>} config
 * @param {Console} [log]
 * @param {{createTransport?: (options: object) => {sendMail(message: object): Promise<unknown>}}} [deps] injectable for tests
 */
export function createEmailSender(config, log = console, deps = {}) {
  if (config.emailTransport === "console" || !config.emailTransport) {
    return {
      async sendCode(email, code) {
        log.info(`[email:console] confirmation code for ${email}: ${code}`);
      },
    };
  }
  if (config.emailTransport === "silent") return { async sendCode() {} };
  if (config.emailTransport === "smtp") {
    const s = config.smtp ?? {};
    for (const key of ["host", "user", "pass", "from"]) {
      if (!s[key]) throw new Error(`EMAIL_TRANSPORT=smtp needs ${key === "from" ? "EMAIL_FROM" : "SMTP_" + key.toUpperCase()}`);
    }
    let transport = null;
    const getTransport = async () => {
      if (transport) return transport;
      const createTransport = deps.createTransport ?? (await import("nodemailer")).default.createTransport;
      transport = createTransport({
        host: s.host,
        port: s.port,
        secure: s.secure,
        auth: { user: s.user, pass: s.pass },
        connectionTimeout: 15_000,
        greetingTimeout: 15_000,
        socketTimeout: 30_000,
      });
      return transport;
    };
    return {
      async sendCode(email, code) {
        const { subject, text, html } = renderCodeEmail(code);
        try {
          await (await getTransport()).sendMail({ from: s.from, to: email, subject, text, html });
        } catch (e) {
          log.error(`[email:smtp] sending to ${email} failed: ${e?.code ?? ""} ${e?.responseCode ?? ""} ${String(e?.message ?? e).replaceAll(s.pass, "***")}`);
          const err = new Error("Could not send the confirmation email. Please try again later.");
          err.status = 502;
          throw err;
        }
      },
    };
  }
  throw new Error(`Unknown EMAIL_TRANSPORT=${config.emailTransport} (use console, smtp or silent)`);
}
