import { normalizeUsage, type ChatMessage, type Usage } from "../core/tokens";
import { postJson, type HttpFn } from "./http";

export interface ChatOptions {
	maxTokens: number;
	temperature?: number;
	/** ask for a JSON reply when the provider supports it */
	json?: boolean;
}

export interface ChatResult {
	text: string;
	usage: Usage;
	model: string;
	/** Kora backend only: tokens charged and the balance after the call */
	charged?: number;
	balance?: number;
}

export interface LlmClient {
	readonly label: string;
	chat(messages: ChatMessage[], opts: ChatOptions): Promise<ChatResult>;
}

const trimSlash = (s: string) => s.replace(/\/+$/, "");

/** Any OpenAI-compatible /chat/completions endpoint: OpenAI, DeepSeek, OpenRouter, Groq, Together, Mistral, Ollama, LM Studio… */
export class OpenAICompatibleClient implements LlmClient {
	readonly label: string;
	constructor(
		private http: HttpFn,
		private cfg: { baseUrl: string; apiKey: string; model: string },
	) {
		this.label = cfg.model;
	}
	async chat(messages: ChatMessage[], opts: ChatOptions): Promise<ChatResult> {
		const body: Record<string, unknown> = { model: this.cfg.model, messages, max_tokens: opts.maxTokens, temperature: opts.temperature ?? 0.4, stream: false };
		const headers: Record<string, string> = {};
		if (this.cfg.apiKey) headers.Authorization = `Bearer ${this.cfg.apiKey}`;
		const json = (await postJson(this.http, `${trimSlash(this.cfg.baseUrl)}/chat/completions`, body, headers)) as Record<string, unknown>;
		const choices = json.choices as { message?: { content?: string } }[] | undefined;
		const text = choices?.[0]?.message?.content ?? "";
		return { text, usage: normalizeUsage(json.usage, { messages, outputText: text }), model: typeof json.model === "string" ? json.model : this.cfg.model };
	}
}

export class AnthropicClient implements LlmClient {
	readonly label: string;
	constructor(
		private http: HttpFn,
		private cfg: { baseUrl?: string; apiKey: string; model: string },
	) {
		this.label = cfg.model;
	}
	async chat(messages: ChatMessage[], opts: ChatOptions): Promise<ChatResult> {
		const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
		const rest = messages.filter((m) => m.role !== "system").map((m) => ({ role: m.role, content: m.content }));
		const json = (await postJson(
			this.http,
			`${trimSlash(this.cfg.baseUrl || "https://api.anthropic.com")}/v1/messages`,
			{ model: this.cfg.model, system, messages: rest, max_tokens: opts.maxTokens, temperature: opts.temperature ?? 0.4 },
			{ "x-api-key": this.cfg.apiKey, "anthropic-version": "2023-06-01" },
		)) as Record<string, unknown>;
		const parts = (json.content as { type: string; text?: string }[] | undefined) ?? [];
		const text = parts.filter((p) => p.type === "text").map((p) => p.text ?? "").join("");
		return { text, usage: normalizeUsage(json.usage, { messages, outputText: text }), model: typeof json.model === "string" ? json.model : this.cfg.model };
	}
}

export class GeminiClient implements LlmClient {
	readonly label: string;
	constructor(
		private http: HttpFn,
		private cfg: { baseUrl?: string; apiKey: string; model: string },
	) {
		this.label = cfg.model;
	}
	async chat(messages: ChatMessage[], opts: ChatOptions): Promise<ChatResult> {
		const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
		const contents = messages
			.filter((m) => m.role !== "system")
			.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] }));
		const body: Record<string, unknown> = {
			contents,
			generationConfig: { maxOutputTokens: opts.maxTokens, temperature: opts.temperature ?? 0.4, ...(opts.json ? { responseMimeType: "application/json" } : {}) },
		};
		if (system) body.systemInstruction = { parts: [{ text: system }] };
		const base = trimSlash(this.cfg.baseUrl || "https://generativelanguage.googleapis.com/v1beta");
		const json = (await postJson(this.http, `${base}/models/${encodeURIComponent(this.cfg.model)}:generateContent`, body, {
			"x-goog-api-key": this.cfg.apiKey,
		})) as Record<string, unknown>;
		const cands = json.candidates as { content?: { parts?: { text?: string }[] } }[] | undefined;
		const text = (cands?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("");
		return { text, usage: normalizeUsage(json.usageMetadata, { messages, outputText: text }), model: this.cfg.model };
	}
}

/** Kora backend proxy: OpenAI-compatible request, plus Kora session + device headers; the reply carries the charge and balance. */
export class KoraClient implements LlmClient {
	readonly label = "Kora";
	constructor(
		private http: HttpFn,
		private cfg: { backendUrl: string; sessionToken: string; deviceId: string; model?: string },
	) {}
	async chat(messages: ChatMessage[], opts: ChatOptions): Promise<ChatResult> {
		const body: Record<string, unknown> = { messages, max_tokens: opts.maxTokens, temperature: opts.temperature ?? 0.4 };
		if (this.cfg.model) body.model = this.cfg.model;
		const json = (await postJson(this.http, `${trimSlash(this.cfg.backendUrl)}/v1/chat/completions`, body, {
			Authorization: `Bearer ${this.cfg.sessionToken}`,
			"X-Kora-Device": this.cfg.deviceId,
		})) as Record<string, unknown>;
		const choices = json.choices as { message?: { content?: string } }[] | undefined;
		const text = choices?.[0]?.message?.content ?? "";
		const kora = (json.kora ?? {}) as Record<string, unknown>;
		const usage = normalizeUsage(json.usage, { messages, outputText: text });
		if (kora.estimated === true) usage.estimated = true;
		return {
			text,
			usage,
			model: typeof json.model === "string" ? json.model : "kora",
			charged: typeof kora.charged === "number" ? kora.charged : undefined,
			balance: typeof kora.balance === "number" ? kora.balance : undefined,
		};
	}
}
