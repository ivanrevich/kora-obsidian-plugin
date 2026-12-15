/** Minimal HTTP abstraction so providers can run on Obsidian's requestUrl (no CORS) and in tests on fetch. */
export interface HttpRequest {
	url: string;
	method: "GET" | "POST";
	headers?: Record<string, string>;
	body?: string;
}
export interface HttpResponse {
	status: number;
	json: unknown;
	text: string;
}
export type HttpFn = (req: HttpRequest) => Promise<HttpResponse>;

export class HttpError extends Error {
	constructor(
		public status: number,
		message: string,
		public body?: unknown,
	) {
		super(message);
	}
}

/** The request never produced an HTTP response (offline, DNS, TLS, firewall, proxy...). `details` has the raw errors of every transport tried. */
export class NetworkError extends Error {
	readonly network = true;
	constructor(
		message: string,
		public details: string,
	) {
		super(message);
	}
}

export function describeError(e: unknown): string {
	const x = e as { name?: string; message?: string; code?: string; status?: number } | null | undefined;
	if (x === null || x === undefined) return String(e);
	const parts = [x.name && x.name !== "Error" ? x.name : "", x.code ?? "", x.status ? `HTTP ${x.status}` : "", typeof x.message === "string" ? x.message : String(e)].filter(Boolean);
	return parts.join(" ");
}

/** Try `primary`; if it throws (no HTTP response at all), try `fallback`; if that fails too, throw a NetworkError with both raw errors. */
export function withFallback(primary: HttpFn, fallback: HttpFn, names: [string, string] = ["requestUrl", "fetch"]): HttpFn {
	return async (req) => {
		try {
			return await primary(req);
		} catch (e1) {
			try {
				return await fallback(req);
			} catch (e2) {
				throw new NetworkError(describeError(e1), `${names[0]}: ${describeError(e1)}\n${names[1]}: ${describeError(e2)}`);
			}
		}
	};
}

export function errorMessage(body: unknown, fallback: string): string {
	const b = body as Record<string, unknown> | undefined;
	const e = b?.error as Record<string, unknown> | string | undefined;
	if (typeof e === "string") return e;
	if (e && typeof e.message === "string") return e.message;
	if (b && typeof b.message === "string") return b.message;
	return fallback;
}

export async function postJson(http: HttpFn, url: string, body: unknown, headers: Record<string, string> = {}): Promise<unknown> {
	const res = await http({ url, method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
	if (res.status < 200 || res.status >= 300) throw new HttpError(res.status, errorMessage(res.json, `HTTP ${res.status}`), res.json);
	return res.json;
}

export async function getJson(http: HttpFn, url: string, headers: Record<string, string> = {}): Promise<unknown> {
	const res = await http({ url, method: "GET", headers });
	if (res.status < 200 || res.status >= 300) throw new HttpError(res.status, errorMessage(res.json, `HTTP ${res.status}`), res.json);
	return res.json;
}
