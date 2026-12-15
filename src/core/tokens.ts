/**
 * Token accounting helpers.
 *
 * Rule: if the provider returns a usage block we trust it (exact numbers).
 * Only when it does not, we estimate and mark the result as `estimated`.
 * The same rules are implemented on the backend (backend/src/tokens.js).
 */

export interface Usage {
	inputTokens: number;
	outputTokens: number;
	/** true when the numbers are our estimate, not the provider's count */
	estimated: boolean;
}

export interface ChatMessage {
	role: "system" | "user" | "assistant";
	content: string;
}

/**
 * Rough token estimate that works for mixed Latin / Cyrillic / CJK text.
 * ~4 ASCII chars per token, ~2 chars per token for Cyrillic and other
 * scripts, 1 token per CJK ideograph. It errs slightly on the high side.
 */
export function estimateTokens(text: string): number {
	if (!text) return 0;
	let ascii = 0;
	let cjk = 0;
	let other = 0;
	for (const ch of text) {
		const code = ch.codePointAt(0) ?? 0;
		if (code < 128) ascii++;
		else if ((code >= 0x3040 && code <= 0x30ff) || (code >= 0x4e00 && code <= 0x9fff) || (code >= 0xac00 && code <= 0xd7af)) cjk++;
		else other++;
	}
	return Math.ceil(ascii / 4 + other / 2 + cjk);
}

/** Estimate for a chat request: content + ~4 tokens of framing per message + 3 for the reply primer. */
export function estimateMessagesTokens(messages: ChatMessage[]): number {
	let total = 3;
	for (const m of messages) total += 4 + estimateTokens(m.content);
	return total;
}

function num(v: unknown): number | undefined {
	return typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : undefined;
}

/**
 * Normalise a usage object from OpenAI-compatible, Anthropic or Gemini
 * responses. Falls back to an estimate when fields are missing.
 */
export function normalizeUsage(raw: unknown, fallback: { messages: ChatMessage[]; outputText: string }): Usage {
	const u = (raw ?? {}) as Record<string, unknown>;
	// OpenAI-compatible: prompt_tokens / completion_tokens
	// Anthropic: input_tokens / output_tokens (+ cache tokens, billed as input)
	// Gemini: promptTokenCount / candidatesTokenCount (+ thoughtsTokenCount, billed as output)
	const input =
		num(u.prompt_tokens) ??
		(num(u.input_tokens) !== undefined
			? (num(u.input_tokens) ?? 0) + (num(u.cache_creation_input_tokens) ?? 0) + (num(u.cache_read_input_tokens) ?? 0)
			: undefined) ??
		num(u.promptTokenCount);
	const output =
		num(u.completion_tokens) ??
		num(u.output_tokens) ??
		(num(u.candidatesTokenCount) !== undefined ? (num(u.candidatesTokenCount) ?? 0) + (num(u.thoughtsTokenCount) ?? 0) : undefined);
	if (input !== undefined && output !== undefined) {
		return { inputTokens: input, outputTokens: output, estimated: false };
	}
	return {
		inputTokens: input ?? estimateMessagesTokens(fallback.messages),
		outputTokens: output ?? estimateTokens(fallback.outputText),
		estimated: true,
	};
}

export function addUsage(a: Usage, b: Usage): Usage {
	return { inputTokens: a.inputTokens + b.inputTokens, outputTokens: a.outputTokens + b.outputTokens, estimated: a.estimated || b.estimated };
}

export function formatTokens(n: number): string {
	if (Math.abs(n) >= 10000) return (n / 1000).toFixed(1).replace(/\.0$/, "") + "k";
	return String(n);
}
