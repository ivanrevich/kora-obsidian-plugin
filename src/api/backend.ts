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
	logout(token: string) {
		return postJson(this.http, `${trim(this.baseUrl)}/auth/logout`, {}, { Authorization: `Bearer ${token}` });
	}
	account(token: string) {
		return getJson(this.http, `${trim(this.baseUrl)}/account`, { Authorization: `Bearer ${token}`, "X-Kora-Device": this.device.installationId }) as Promise<Account>;
	}
	webUrl(path = "") {
		return `${trim(this.baseUrl)}/${path}`;
	}
}
