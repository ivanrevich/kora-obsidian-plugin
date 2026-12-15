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

/** Give each attempt a time limit so a black-holed connection falls through to the next transport/route. Requests for which `skip` is true (long AI answers) are not limited. */
export function withTimeout(http: HttpFn, ms: number, skip: (req: HttpRequest) => boolean = () => false): HttpFn {
	return (req) => {
		if (skip(req)) return http(req);
		return new Promise<HttpResponse>((resolve, reject) => {
			const timer = setTimeout(() => reject(new Error(`no response in ${Math.round(ms / 1000)} s`)), ms);
			http(req).then(
				(r) => {
					clearTimeout(timer);
					resolve(r);
				},
				(e) => {
					clearTimeout(timer);
					reject(e instanceof Error ? e : new Error(String(e)));
				},
			);
		});
	};
}

export interface RoutedHttp extends HttpFn {
	/** the base URL that worked last (starts as the primary) */
	active(): string;
}

/**
 * Requests to `primary` are tried there first. On a true network failure (the inner http throws) they are retried on each
 * alternative base (e.g. a Cloudflare relay) with the same path; the base that works is remembered for the session.
 * A non-primary route must answer with JSON, otherwise it is treated as failed (a stray "ok" page is not an API answer).
 */
export function withRoutes(http: HttpFn, primary: string, alternatives: string[]): RoutedHttp {
	const all = [primary, ...alternatives];
	let active = primary;
	const fn: RoutedHttp = Object.assign(
		async (req: HttpRequest) => {
			if (!req.url.startsWith(primary)) return http(req);
			const rest = req.url.slice(primary.length);
			const errors: string[] = [];
			let first = "";
			for (const base of [active, ...all.filter((b) => b !== active)]) {
				try {
					const res = await http({ ...req, url: base + rest });
					if (base !== primary && res.json === undefined) throw new Error(`relay answered HTTP ${res.status} without JSON`);
					active = base;
					return res;
				} catch (e) {
					first ||= describeError(e);
					errors.push(`[${base}]\n${(e as { details?: string }).details ?? describeError(e)}`);
				}
			}
			throw new NetworkError(first, errors.join("\n"));
		},
		{ active: () => active },
	);
	return fn;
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
