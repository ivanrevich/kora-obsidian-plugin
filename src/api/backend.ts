import { getJson, postJson, type HttpFn } from "../llm/http";

export interface DeviceInfo {
	/** random installation id (UUID), shared by all vaults on this device */
	installationId: string;
	/** sha256 of stable device traits (desktop only); empty on mobile */
	deviceHash: string;
}

export interface Account {
	email: string;
	balance: number;
	freeTokensGranted: number;
	usage: { model: string; input_tokens: number; output_tokens: number; charged: number; estimated: boolean; created_at: string }[];
}

export interface TokenPackage {
	id: string;
	tokens: number;
	priceUsd: number;
	priceRub: number;
	priceStars: number;
	/** all prices are preliminary until the payment provider is live */
	preliminary?: boolean;
}

export type PayMethod = "card" | "stars";

export interface Checkout {
	ok: boolean;
	method: PayMethod;
	/** Card only: the order number. Stars checkout returns a bot deep link and creates the order later, in the bot. */
	orderId?: string;
	/** Prodamus payment page (card) or a t.me deep link to the bot (Stars) */
	url: string;
	amount: number;
	currency: string;
}

export interface TelegramLink {
	code: string;
	/** https://t.me/<bot>?start=<code> */
	deepLink: string | null;
	expiresInSeconds: number;
}

/** The one production Kora server. Not configurable: old saved addresses (e.g. a local test server) are ignored. */
export const BACKEND_URL = "https://api.koramind.space";

/** Fallback route to the same API through a Cloudflare Worker (relay/worker.js). Used only when the direct route has no network path. */
export const RELAY_URL = "https://kora-tg-relay.plain-snowflake-12bb.workers.dev";

/** Public legal pages (also linked from the README and the Obsidian catalog entry). */
export const PRIVACY_URL = "https://koramind.space/privacy/";
export const TERMS_URL = "https://koramind.space/terms/";

const trim = (s: string) => s.replace(/\/+$/, "");

/** Client for the Kora backend (see backend/README and docs/backend.md). */
export class KoraBackend {
	constructor(
		private http: HttpFn,
		private baseUrl: string,
		private device: DeviceInfo,
	) {}

	private body(extra: Record<string, unknown>) {
		return { ...extra, deviceId: this.device.installationId, deviceHash: this.device.deviceHash || undefined };
	}

	register(email: string, password: string) {
		return postJson(this.http, `${trim(this.baseUrl)}/auth/register`, this.body({ email, password })) as Promise<{ ok: boolean; devCode?: string }>;
	}
	verify(email: string, code: string) {
		return postJson(this.http, `${trim(this.baseUrl)}/auth/verify`, this.body({ email, code })) as Promise<{ token: string; email: string; balance: number; freeGranted: number }>;
	}
	resend(email: string) {
		return postJson(this.http, `${trim(this.baseUrl)}/auth/resend`, this.body({ email })) as Promise<{ ok: boolean; devCode?: string }>;
	}
	login(email: string, password: string) {
		return postJson(this.http, `${trim(this.baseUrl)}/auth/login`, this.body({ email, password })) as Promise<{ token: string; email: string; balance: number }>;
	}
	forgot(email: string) {
		return postJson(this.http, `${trim(this.baseUrl)}/auth/forgot`, this.body({ email })) as Promise<{ ok: boolean; devCode?: string }>;
	}
	reset(email: string, code: string, password: string) {
		return postJson(this.http, `${trim(this.baseUrl)}/auth/reset`, this.body({ email, code, password })) as Promise<{ ok: boolean }>;
	}
	logout(token: string) {
		return postJson(this.http, `${trim(this.baseUrl)}/auth/logout`, {}, { Authorization: `Bearer ${token}` });
	}
	account(token: string) {
		return getJson(this.http, `${trim(this.baseUrl)}/account`, { Authorization: `Bearer ${token}`, "X-Kora-Device": this.device.installationId }) as Promise<Account>;
	}
	packages() {
		return getJson(this.http, `${trim(this.baseUrl)}/billing/packages`) as Promise<{ packages: TokenPackage[]; methods: { card: boolean; stars: boolean } }>;
	}
	/** Create a payment (card: Prodamus page, stars: Telegram invoice link). Throws HttpError 503 "payments_not_configured" until the server has keys. */
	checkout(token: string, packageId: string, method: PayMethod) {
		return postJson(this.http, `${trim(this.baseUrl)}/billing/checkout`, { packageId, method }, { Authorization: `Bearer ${token}` }) as Promise<Checkout>;
	}
	/** One-time code to connect the Telegram bot (/buy, /balance) to this account. */
	telegramLink(token: string) {
		return postJson(this.http, `${trim(this.baseUrl)}/billing/telegram/link`, {}, { Authorization: `Bearer ${token}` }) as Promise<TelegramLink>;
	}
	webUrl(path = "") {
		return `${trim(this.baseUrl)}/${path}`;
	}
}
