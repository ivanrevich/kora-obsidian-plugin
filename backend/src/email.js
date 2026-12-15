/**
 * Email delivery for confirmation codes.
 * "console": prints the code to the server log (local development).
 * TODO(production): implement an SMTP or API transport (e.g. nodemailer with SMTP_HOST/SMTP_USER/SMTP_PASS,
 * or Resend / Postmark / Amazon SES HTTP API) and select it with EMAIL_TRANSPORT.
 */
export function createEmailSender(config, log = console) {
  if (config.emailTransport === "console" || !config.emailTransport) {
    return {
      async sendCode(email, code) {
        log.info(`[email:console] confirmation code for ${email}: ${code}`);
      },
    };
  }
  if (config.emailTransport === "silent") return { async sendCode() {} };
  throw new Error(`EMAIL_TRANSPORT=${config.emailTransport} is not implemented yet (see docs/backend.md)`);
}
