import { extractJson } from "./json";
import { parseGrade, type CheckResult } from "./questions";

/**
 * "Guess first" (pretesting / prediction): before a theory step is shown the
 * learner predicts the answer to a question about it. Even wrong guesses make
 * the following explanation stick better (pretesting effect).
 */
export interface PretestQuestion {
	type: "open" | "single";
	prompt: string;
	options?: string[];
	/** zero-based index of the right option (single) */
	correct?: number;
	/** the right answer in words (always present) */
	answer: string;
	/** 1-3 sentences: why this is the answer */
	explanation: string;
}

export type Guess = { kind: "option"; index: number } | { kind: "text"; text: string };

const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

export function parsePretest(text: string): PretestQuestion {
	const o = extractJson<Record<string, unknown>>(text);
	const prompt = str(o.prompt ?? o.question).trim();
	if (!prompt) throw new Error("The model did not return a guess question");
	const options = Array.isArray(o.options) ? o.options.map(str).filter(Boolean) : [];
	let correct = typeof o.correct === "number" ? o.correct : Array.isArray(o.correct) ? Number(o.correct[0]) : parseInt(str(o.correct), 10);
	const isSingle = (str(o.type) === "single" || options.length >= 2) && options.length >= 2 && Number.isInteger(correct) && correct >= 0 && correct < options.length;
	let answer = str(o.answer).trim();
	if (isSingle && !answer) answer = options[correct] ?? "";
	if (!answer) throw new Error("The guess question has no answer");
	if (!isSingle) correct = -1;
	return isSingle
		? { type: "single", prompt, options, correct, answer, explanation: str(o.explanation).trim() }
		: { type: "open", prompt, answer, explanation: str(o.explanation).trim() };
}

/** Closed questions are checked locally; open guesses need the model. */
export function checkGuessLocal(q: PretestQuestion, g: Guess): CheckResult {
	if (q.type === "single") {
		if (g.kind !== "option") return { status: "incorrect", score: 0 };
		return g.index === q.correct ? { status: "correct", score: 1 } : { status: "incorrect", score: 0 };
	}
	if (g.kind !== "text" || !g.text.trim()) return { status: "incorrect", score: 0, feedback: "" };
	return { status: "needs-ai", score: 0 };
}

/** Grader reply for an open guess: {"score":0..1,"feedback":"..."} */
export function parseGuessGrade(text: string): CheckResult {
	return parseGrade(text);
}

export function guessText(q: PretestQuestion, g: Guess | undefined): string {
	if (!g) return "";
	if (g.kind === "option") return q.options?.[g.index] ?? "";
	return g.text.trim();
}

export interface PretestLabels {
	title: string;
	yourGuess: string;
	answer: string;
	noGuess: string;
}

const one = (s: string) => s.replace(/\s*\n+\s*/g, " ").trim();
const ICON: Record<CheckResult["status"], string> = { correct: "✓", partial: "~", incorrect: "✗", "needs-ai": "?" };

/** Callout inserted into the note before the theory step. */
export function pretestToMarkdown(q: PretestQuestion, g: Guess | undefined, res: CheckResult | undefined, l: PretestLabels): string {
	const lines = [`> [!question] ${l.title}: ${one(q.prompt)}${res ? ` ${ICON[res.status]}` : ""}`];
	if (q.options) q.options.forEach((opt, i) => lines.push(`> - ${g?.kind === "option" && g.index === i ? "(•)" : "( )"} ${one(opt)}`));
	lines.push(">", `> **${l.yourGuess}:** ${one(guessText(q, g)) || l.noGuess}`, ">", `> **${l.answer}:** ${one(q.answer)}`);
	if (q.explanation) lines.push(`> ${one(q.explanation)}`);
	if (res?.feedback) lines.push(">", `> *${one(res.feedback)}*`);
	return lines.join("\n") + "\n";
}
