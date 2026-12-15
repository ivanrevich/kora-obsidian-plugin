import { extractJson } from "./json";

/** Question types, taken from the Kora app plus true/false and short answer. */
export type QuestionType = "single" | "multiple" | "truefalse" | "numeric" | "short" | "open";
export const QUESTION_TYPES: QuestionType[] = ["single", "multiple", "truefalse", "numeric", "short", "open"];

export interface Question {
	id: string;
	type: QuestionType;
	prompt: string;
	/** for single / multiple / truefalse */
	options?: string[];
	/** zero-based indexes of correct options */
	correct?: number[];
	/** numeric answer, or reference answer for short / open */
	answer?: string | number;
	/** extra accepted spellings for short answers */
	accepted?: string[];
	/** allowed absolute error for numeric */
	tolerance?: number;
	explanation?: string;
}

export type Response = { kind: "options"; selected: number[] } | { kind: "text"; text: string };

export interface CheckResult {
	status: "correct" | "partial" | "incorrect" | "needs-ai";
	/** 0..1 */
	score: number;
	feedback?: string;
}

function str(v: unknown): string {
	return typeof v === "string" ? v : typeof v === "number" ? String(v) : "";
}

/** Parse and validate questions produced by the model. Invalid items are dropped. */
export function parseQuestions(text: string): Question[] {
	const raw = extractJson<unknown>(text);
	const list: unknown[] = Array.isArray(raw) ? raw : Array.isArray((raw as { questions?: unknown[] })?.questions) ? (raw as { questions: unknown[] }).questions : [];
	const out: Question[] = [];
	list.forEach((item, i) => {
		if (!item || typeof item !== "object") return;
		const o = item as Record<string, unknown>;
		const type = str(o.type).toLowerCase() as QuestionType;
		const prompt = str(o.prompt ?? o.question).trim();
		if (!QUESTION_TYPES.includes(type) || !prompt) return;
		const q: Question = { id: str(o.id) || `q${i + 1}`, type, prompt };
		if (typeof o.explanation === "string") q.explanation = o.explanation;
		if (type === "truefalse") {
			q.options = Array.isArray(o.options) && o.options.length === 2 ? o.options.map(str) : ["True", "False"];
			const ans = o.answer;
			const isTrue = ans === true || /^(true|верно|да|yes)$/i.test(str(ans)) || (Array.isArray(o.correct) && o.correct[0] === 0);
			q.correct = [isTrue ? 0 : 1];
		} else if (type === "single" || type === "multiple") {
			if (!Array.isArray(o.options) || o.options.length < 2) return;
			q.options = o.options.map(str);
			const correct = (Array.isArray(o.correct) ? o.correct : [o.correct])
				.map((v) => (typeof v === "number" ? v : parseInt(str(v), 10)))
				.filter((v) => Number.isInteger(v) && v >= 0 && v < (q.options?.length ?? 0));
			if (correct.length === 0) return;
			q.correct = type === "single" ? [correct[0] as number] : Array.from(new Set(correct)).sort();
		} else if (type === "numeric") {
			const n = parseNumber(str(o.answer));
			if (n === undefined) return;
			q.answer = n;
			q.tolerance = typeof o.tolerance === "number" ? Math.abs(o.tolerance) : Math.max(1e-9, Math.abs(n) * 0.01);
		} else {
			q.answer = str(o.answer);
			if (Array.isArray(o.accepted)) q.accepted = o.accepted.map(str).filter(Boolean);
		}
		out.push(q);
	});
	return out;
}

export function parseNumber(s: string): number | undefined {
	const cleaned = s.replace(/\s/g, "").replace(",", ".").replace(/[^0-9eE+.-]/g, "");
	if (!cleaned) return undefined;
	const n = Number(cleaned);
	return Number.isFinite(n) ? n : undefined;
}

function normalizeText(s: string): string {
	return s.toLowerCase().replace(/ё/g, "е").replace(/[\s.,;:!?"'«»()-]+/g, " ").trim();
}

/** Check what can be checked locally. Open answers (and unmatched short answers) need the model. */
export function checkLocal(q: Question, r: Response): CheckResult {
	if (q.type === "single" || q.type === "truefalse" || q.type === "multiple") {
		const sel = r.kind === "options" ? Array.from(new Set(r.selected)).sort() : [];
		const correct = q.correct ?? [];
		if (sel.length === 0) return { status: "incorrect", score: 0 };
		if (q.type !== "multiple") return sel[0] === correct[0] ? { status: "correct", score: 1 } : { status: "incorrect", score: 0 };
		const hits = sel.filter((s) => correct.includes(s)).length;
		const wrong = sel.length - hits;
		if (hits === correct.length && wrong === 0) return { status: "correct", score: 1 };
		const score = Math.max(0, (hits - wrong) / correct.length);
		return { status: score > 0 ? "partial" : "incorrect", score };
	}
	const text = r.kind === "text" ? r.text : "";
	if (q.type === "numeric") {
		const n = parseNumber(text);
		const target = typeof q.answer === "number" ? q.answer : parseNumber(str(q.answer));
		if (n === undefined || target === undefined) return { status: "incorrect", score: 0 };
		return Math.abs(n - target) <= (q.tolerance ?? 0) ? { status: "correct", score: 1 } : { status: "incorrect", score: 0 };
	}
	if (!text.trim()) return { status: "incorrect", score: 0 };
	if (q.type === "short") {
		const variants = [str(q.answer), ...(q.accepted ?? [])].map(normalizeText).filter(Boolean);
		if (variants.includes(normalizeText(text))) return { status: "correct", score: 1 };
	}
	return { status: "needs-ai", score: 0 };
}

/** Parse the grader reply: {"score":0..1,"feedback":"..."} */
export function parseGrade(text: string): CheckResult {
	const o = extractJson<Record<string, unknown>>(text);
	let score = typeof o.score === "number" ? o.score : parseFloat(str(o.score));
	if (!Number.isFinite(score)) score = 0;
	score = Math.min(1, Math.max(0, score > 1 ? score / 100 : score));
	const status = score >= 0.8 ? "correct" : score >= 0.4 ? "partial" : "incorrect";
	return { status, score, feedback: str(o.feedback) || undefined };
}

export function correctAnswerText(q: Question): string {
	if (q.options && q.correct) return q.correct.map((i) => q.options?.[i] ?? "").join("; ");
	return str(q.answer);
}

const STATUS_ICON: Record<CheckResult["status"], string> = { correct: "✓", partial: "~", incorrect: "✗", "needs-ai": "?" };

/** Render questions (optionally with the user's results) as clean Markdown callouts. */
export function questionsToMarkdown(
	qs: Question[],
	opts: { heading?: string; results?: (CheckResult | undefined)[]; responses?: (Response | undefined)[]; answerLabel?: string } = {},
): string {
	const lines: string[] = [];
	if (opts.heading) lines.push(`### ${opts.heading}`, "");
	qs.forEach((q, i) => {
		const res = opts.results?.[i];
		const mark = res ? ` ${STATUS_ICON[res.status]}` : "";
		lines.push(`> [!question] ${i + 1}. ${q.prompt.replace(/\n/g, " ")}${mark}`);
		if (q.options) {
			const r = opts.responses?.[i];
			const sel = r?.kind === "options" ? r.selected : [];
			q.options.forEach((opt, j) => {
				const box = q.type === "multiple" ? (sel.includes(j) ? "[x]" : "[ ]") : sel.includes(j) ? "(•)" : "( )";
				lines.push(`> - ${box} ${opt}`);
			});
		} else {
			const r = opts.responses?.[i];
			if (r?.kind === "text" && r.text.trim()) lines.push(`> *${r.text.trim().replace(/\n/g, " ")}*`);
		}
		lines.push(">");
		lines.push(`> > [!success]- ${opts.answerLabel ?? "Answer"}`);
		lines.push(`> > ${correctAnswerText(q).replace(/\n/g, " ") || "—"}`);
		if (q.explanation) lines.push(`> > `, `> > ${q.explanation.replace(/\n/g, " ")}`);
		if (res?.feedback) lines.push(`> > `, `> > ${res.feedback.replace(/\n/g, " ")}`);
		lines.push("");
	});
	return lines.join("\n").trim() + "\n";
}
