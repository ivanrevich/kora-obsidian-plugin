/** Extract the first JSON value from an LLM reply (handles ```json fences, prose, and common trailing-comma issues). */
export function extractJson<T = unknown>(text: string): T {
	const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
	const candidates: string[] = [];
	if (fence?.[1]) candidates.push(fence[1]);
	candidates.push(text);
	for (const c of candidates) {
		let trimmed = c.trim();
		// light repair: remove trailing commas before } or ]
		trimmed = trimmed.replace(/,\s*([}\]])/g, "$1");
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
				let slice = trimmed.slice(start, end + 1).replace(/,\s*([}\]])/g, "$1");
				try {
					return JSON.parse(slice) as T;
				} catch {
					/* next candidate */
				}
			}
		}
	}
	throw new Error("The model did not return valid JSON");
}
