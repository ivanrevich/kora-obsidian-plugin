/**
 * Token accounting (mirrors src/core/tokens.ts in the plugin).
 * Provider usage numbers are used when present; otherwise we estimate and flag it.
 */

export function estimateTokens(text) {
  if (!text) return 0;
  let ascii = 0, cjk = 0, other = 0;
  for (const ch of String(text)) {
    const c = ch.codePointAt(0) ?? 0;
    if (c < 128) ascii++;
    else if ((c >= 0x3040 && c <= 0x30ff) || (c >= 0x4e00 && c <= 0x9fff) || (c >= 0xac00 && c <= 0xd7af)) cjk++;
    else other++;
  }
  return Math.ceil(ascii / 4 + other / 2 + cjk);
}

export function contentText(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((p) => (typeof p === "string" ? p : p?.text ?? "")).join("\n");
  return "";
}

export function estimateMessagesTokens(messages) {
  let total = 3;
  for (const m of messages ?? []) total += 4 + estimateTokens(contentText(m.content));
  return total;
}

const num = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : undefined);

export function normalizeUsage(raw, { messages, outputText }) {
  const u = raw ?? {};
  const input = num(u.prompt_tokens) ?? (num(u.input_tokens) !== undefined ? num(u.input_tokens) + (num(u.cache_creation_input_tokens) ?? 0) + (num(u.cache_read_input_tokens) ?? 0) : undefined) ?? num(u.promptTokenCount);
  const output = num(u.completion_tokens) ?? num(u.output_tokens) ?? (num(u.candidatesTokenCount) !== undefined ? num(u.candidatesTokenCount) + (num(u.thoughtsTokenCount) ?? 0) : undefined);
  if (input !== undefined && output !== undefined) return { inputTokens: input, outputTokens: output, estimated: false };
  return {
    inputTokens: input ?? estimateMessagesTokens(messages),
    outputTokens: output ?? estimateTokens(outputText),
    estimated: true,
  };
}

/** Tokens charged to the balance for a call, using the model's multipliers. */
export function chargeFor(usage, model) {
  return Math.ceil(usage.inputTokens * model.in + usage.outputTokens * model.out);
}
