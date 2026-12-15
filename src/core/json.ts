/** Extract the first JSON value from an LLM reply (handles ```json fences and prose around it). */
export function extractJson<T = unknown>(text: string): T {
	const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
	const candidates: string[] = [];
	if (fence?.[1]) candidates.push(fence[1]);
	candidates.push(text);
	for (const c of candidates) {
		const trimmed = c.trim();
		try {
			return JSON.parse(trimmed) as T;
		} catch {
			// try to cut out the outermost {...} or [...]
			const start = trimmed.search(/[[{]/);
			if (start < 0) continue;
			const open = trimmed[start];
			const close = open === "[" ? "]" : "}";
			const end = trimmed.lastIndexOf(close);
			if (end > start) {
				try {
					return JSON.parse(trimmed.slice(start, end + 1)) as T;
				} catch {
					/* next candidate */
				}
			}
		}
	}
	throw new Error("The model did not return valid JSON");
}
