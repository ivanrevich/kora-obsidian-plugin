/** Repair common LLM JSON glitches (unescaped LaTeX backslashes, raw newlines in strings, trailing commas). */
function repairJson(raw: string): string {
	let out = "";
	let inStr = false;
	for (let i = 0; i < raw.length; i++) {
		const ch = raw[i]!;
		if (!inStr) {
			if (ch === '"') inStr = true;
			out += ch;
			continue;
		}
		if (ch === '"') {
			inStr = false;
			out += ch;
			continue;
		}
		if (ch === "\\") {
			const next = raw[i + 1];
			if (next === undefined) {
				out += "\\\\";
				continue;
			}
			if (next === '"' || next === "\\" || next === "/" || next === "b" || next === "f" || next === "n" || next === "r" || next === "t") {
				out += "\\" + next;
				i++;
				continue;
			}
			if (next === "u" && /^[0-9a-fA-F]{4}$/.test(raw.slice(i + 2, i + 6))) {
				out += raw.slice(i, i + 6);
				i += 5;
				continue;
			}
			// Invalid JSON escape (e.g. LaTeX \alpha, \sum, \sqrt, \{) -> escape the backslash
			out += "\\\\";
			continue;
		}
		if (ch === "\n") {
			out += "\\n";
			continue;
		}
		if (ch === "\r") {
			out += "\\r";
			continue;
		}
		if (ch === "\t") {
			out += "\\t";
			continue;
		}
		out += ch;
	}
	return out.replace(/,\s*([}\]])/g, "$1");
}

function tryParse<T>(s: string): { ok: true; value: T } | { ok: false } {
	try {
		return { ok: true, value: JSON.parse(s) as T };
	} catch {
		try {
			return { ok: true, value: JSON.parse(repairJson(s)) as T };
		} catch {
			return { ok: false };
		}
	}
}

/** Extract the first JSON value from an LLM reply (handles ```json fences, prose, trailing commas, and unescaped LaTeX backslashes). */
export function extractJson<T = unknown>(text: string): T {
	const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
	const candidates: string[] = [];
	if (fence?.[1]) candidates.push(fence[1]);
	candidates.push(text);
	for (const c of candidates) {
		const trimmed = c.trim();
		const direct = tryParse<T>(trimmed);
		if (direct.ok) return direct.value;
		// try to cut out the outermost {...} or [...]
		const start = trimmed.search(/[[{]/);
		if (start < 0) continue;
		const open = trimmed[start];
		const close = open === "[" ? "]" : "}";
		const end = trimmed.lastIndexOf(close);
		if (end > start) {
			const sliced = tryParse<T>(trimmed.slice(start, end + 1));
			if (sliced.ok) return sliced.value;
		}
	}
	throw new Error("The model did not return valid JSON");
}
