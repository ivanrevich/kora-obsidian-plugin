/** Maps backend / network errors of the account flow to i18n keys, so the plugin shows a clear message in the user's language. */
export type AuthErrorKey =
	| "errNetwork"
	| "errWrongCreds"
	| "errInvalidEmail"
	| "errShortPassword"
	| "errExists"
	| "errWrongCode"
	| "errCodeExpired"
	| "errNoPending"
	| "errTooMany"
	| "errWait"
	| "errMailFail"
	| "errServer";

export function authErrorKey(e: unknown): AuthErrorKey | null {
	const err = e as { status?: unknown; message?: unknown } | null | undefined;
	const status = typeof err?.status === "number" ? err.status : undefined;
	const msg = typeof err?.message === "string" ? err.message : "";
	// no HTTP status at all: the request never reached the server (offline, DNS, TLS, firewall, wrong address)
	if (status === undefined) {
		const net = (err as { network?: unknown } | null | undefined)?.network === true;
		return net || /net::|ERR_|fetch|network|ENOTFOUND|ECONN|ETIMEDOUT|EAI_AGAIN|certificate|timed? ?out|socket|\bTLS\b|\bSSL\b/i.test(msg) ? "errNetwork" : null;
	}
	if (/wrong email or password/i.test(msg)) return "errWrongCreds";
	if (/invalid email/i.test(msg)) return "errInvalidEmail";
	if (/at least 8 characters/i.test(msg)) return "errShortPassword";
	if (/already registered/i.test(msg)) return "errExists";
	if (/wrong code/i.test(msg)) return "errWrongCode";
	if (/expired/i.test(msg)) return "errCodeExpired";
	if (/no pending confirmation/i.test(msg)) return "errNoPending";
	if (/wait 30 seconds/i.test(msg)) return "errWait";
	if (status === 429) return "errTooMany";
	if (/confirmation email/i.test(msg) || status === 502) return "errMailFail";
	if (status >= 500 || status === 404) return "errServer";
	return null;
}
