/** Helpers for reading a note as model context. */

export function stripFrontmatter(md: string): string {
	return md.replace(/^---\n[\s\S]*?\n---\n?/, "");
}

/** Keep the note within a character budget, preferring its end (the freshest part) and its first heading. */
export function noteContext(md: string, maxChars = 12000): string {
	const body = stripFrontmatter(md).trim();
	if (body.length <= maxChars) return body;
	const head = body.slice(0, Math.floor(maxChars * 0.25));
	const tail = body.slice(body.length - Math.floor(maxChars * 0.75));
	return `${head}\n\n[…]\n\n${tail}`;
}

export function noteTitleFromPath(path: string): string {
	const base = path.split("/").pop() ?? path;
	return base.replace(/\.md$/i, "");
}

/** Text to append so there is exactly one blank line between the note and the inserted block. */
export function appendSeparator(existing: string): string {
	if (existing.length === 0) return "";
	if (existing.endsWith("\n\n")) return "";
	if (existing.endsWith("\n")) return "\n";
	return "\n\n";
}
