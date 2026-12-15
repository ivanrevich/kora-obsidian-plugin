import { extractJson } from "./json";

/**
 * "Ask your own question" (question-generation exercise): the learner writes
 * questions about a fragment, the AI rates them and shows stronger versions.
 */
export interface QgenFragment {
	title: string;
	fragment: string;
}

export interface QuestionRating {
	question: string;
	/** 1..5 each */
	depth: number;
	precision: number;
	relevance: number;
	/** 0..10 overall */
	score: number;
	comment: string;
	/** a stronger version of the question */
	improved: string;
	/** short reference answer (used for review cards) */
	answer: string;
}

export interface QgenResult {
	ratings: QuestionRating[];
	examples: { question: string; answer: string }[];
}

export const GOOD_QUESTION_SCORE = 7;
export const MAX_OWN_QUESTIONS = 3;

const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
function num(v: unknown): number | undefined {
	const n = typeof v === "number" ? v : parseFloat(str(v));
	return Number.isFinite(n) ? n : undefined;
}

export function parseFragment(text: string): QgenFragment {
	const o = extractJson<Record<string, unknown>>(text);
	const fragment = str(o.fragment ?? o.text ?? o.fact).trim();
	if (!fragment) throw new Error("The model did not return a fragment");
	return { title: str(o.title).trim(), fragment };
}

/** Keep 1..3 non-empty questions. */
export function cleanQuestions(qs: string[]): string[] {
	return qs.map((q) => q.trim()).filter(Boolean).slice(0, MAX_OWN_QUESTIONS);
}

/**
 * Parse the grader reply. Missing overall score = mean of the three criteria scaled to 10.
 * Ratings are matched to the learner's questions by position; the learner's text wins.
 */
export function parseQgenGrade(text: string, asked: string[]): QgenResult {
	const o = extractJson<Record<string, unknown>>(text);
	const rawRatings = Array.isArray(o.ratings) ? o.ratings : Array.isArray(o) ? (o as unknown[]) : [];
	const ratings: QuestionRating[] = asked.map((question, i) => {
		const r = (rawRatings[i] ?? {}) as Record<string, unknown>;
		const depth = clamp(Math.round(num(r.depth) ?? 1), 1, 5);
		const precision = clamp(Math.round(num(r.precision) ?? 1), 1, 5);
		const relevance = clamp(Math.round(num(r.relevance) ?? 1), 1, 5);
		let score = num(r.score);
		if (score === undefined) score = ((depth + precision + relevance) / 15) * 10;
		else if (score > 10) score = score / 10; // model answered on a 0..100 scale
		return {
			question,
			depth,
			precision,
			relevance,
			score: Math.round(clamp(score, 0, 10) * 10) / 10,
			comment: str(r.comment ?? r.feedback).trim(),
			improved: str(r.improved ?? r.better).trim(),
			answer: str(r.answer).trim(),
		};
	});
	const examples = (Array.isArray(o.examples) ? o.examples : [])
		.map((e) => (typeof e === "string" ? { question: e.trim(), answer: "" } : { question: str((e as Record<string, unknown>)?.question).trim(), answer: str((e as Record<string, unknown>)?.answer).trim() }))
		.filter((e) => e.question)
		.slice(0, 5);
	return { ratings, examples };
}

/** Questions worth keeping for spaced repetition: the learner's good ones (improved wording) and the examples. */
export function goodQuestions(res: QgenResult): { question: string; answer: string }[] {
	const own = res.ratings.filter((r) => r.score >= GOOD_QUESTION_SCORE && r.answer).map((r) => ({ question: r.improved || r.question, answer: r.answer }));
	return [...own, ...res.examples.filter((e) => e.answer)];
}

export interface QgenLabels {
	title: string;
	fragment: string;
	yourQuestions: string;
	stronger: string;
	examples: string;
	depth: string;
	precision: string;
	relevance: string;
}

const one = (s: string) => s.replace(/\s*\n+\s*/g, " ").trim();

export function qgenToMarkdown(frag: QgenFragment, res: QgenResult, l: QgenLabels): string {
	const lines = [`> [!example] ${l.title}${frag.title ? `: ${one(frag.title)}` : ""}`, `> **${l.fragment}:** ${one(frag.fragment)}`, ">", `> **${l.yourQuestions}**`];
	res.ratings.forEach((r, i) => {
		lines.push(`> ${i + 1}. ${one(r.question)} — **${r.score}/10** (${l.depth} ${r.depth}/5 · ${l.precision} ${r.precision}/5 · ${l.relevance} ${r.relevance}/5)`);
		if (r.comment) lines.push(`>    - ${one(r.comment)}`);
		if (r.improved) lines.push(`>    - ${l.stronger}: *${one(r.improved)}*`);
	});
	if (res.examples.length) {
		lines.push(">", `> **${l.examples}**`);
		res.examples.forEach((e) => lines.push(`> - ${one(e.question)}`));
	}
	return lines.join("\n") + "\n";
}
