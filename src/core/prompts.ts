import type { ChatMessage } from "./tokens";
import type { StudyPlan } from "./plan";
import type { Question, QuestionType } from "./questions";

/**
 * Every system prompt starts with "KORA_TASK: <name>" so the backend mock
 * provider (and logs) can tell tasks apart. Real models simply ignore it.
 */
export type Task = "plan" | "step" | "questions" | "grade" | "explain" | "summary" | "ask" | "pretest" | "pretest_grade" | "qgen_fragment" | "qgen_grade";

const BASE = `You are Kora, a patient tutor that lives inside the user's Obsidian note.
Write clean Obsidian-flavoured Markdown: headings, short paragraphs, lists, tables, $LaTeX$ for formulas, fenced code.
Never wrap the whole answer in a code fence. Be accurate; if unsure, say so.`;

function lang(language: string): string {
	return language && language !== "auto"
		? `Answer in ${language}.`
		: "Answer in the language of the user's note or request (default to Russian if the note is in Russian).";
}

function sys(task: Task, language: string, extra: string): ChatMessage {
	return { role: "system", content: `KORA_TASK: ${task}\n${BASE}\n${lang(language)}\n${extra}` };
}

export function planMessages(topic: string, note: string, steps: number, language: string): ChatMessage[] {
	return [
		sys("plan", language, `Create a step-by-step study plan. Return ONLY JSON: {"title": string, "steps": [{"title": string, "goal": string}]} with ${steps} steps, from basics to advanced. Titles are short.`),
		{ role: "user", content: `Topic: ${topic}\n\nExisting note (may be empty):\n${note || "(empty)"}` },
	];
}

export function stepMessages(plan: StudyPlan, index: number, note: string, language: string): ChatMessage[] {
	const step = plan.steps[index];
	const outline = plan.steps.map((s, i) => `${i + 1}. ${s.title}${i === index ? "  <- now" : ""}`).join("\n");
	return [
		sys("step", language, `Write ONE step of a lesson as Markdown. Start with "### " + step number and title. Explain intuition first, then definitions/formulas, a worked example and a 2-3 line summary. 250-500 words. Do not repeat what earlier steps in the note already explained; build on them.`),
		{ role: "user", content: `Course: ${plan.title}\nPlan:\n${outline}\n\nWrite step ${index + 1}: ${step?.title ?? ""} (${step?.goal ?? ""}).\n\nThe note so far:\n${note || "(empty)"}` },
	];
}

const TYPE_HELP: Record<QuestionType, string> = {
	single: '{"type":"single","prompt":"...","options":["a","b","c","d"],"correct":[1],"explanation":"..."}',
	multiple: '{"type":"multiple","prompt":"...","options":["a","b","c","d"],"correct":[0,2],"explanation":"..."}',
	truefalse: '{"type":"truefalse","prompt":"statement","options":["True","False"],"answer":true,"explanation":"..."} (translate the two option labels to the content language, true option first)',
	numeric: '{"type":"numeric","prompt":"...","answer":42.5,"tolerance":0.1,"explanation":"..."}',
	short: '{"type":"short","prompt":"...","answer":"term","accepted":["synonym"],"explanation":"..."}',
	open: '{"type":"open","prompt":"explain / solve ...","answer":"reference answer","explanation":"..."}',
};

export function questionsMessages(note: string, topic: string, count: number, types: QuestionType[], language: string): ChatMessage[] {
	return [
		sys("questions", language, `Create ${count} questions that check understanding of the material (not trivia). Mix these types: ${types.join(", ")}. Return ONLY a JSON array. Formats:\n${types.map((t) => TYPE_HELP[t]).join("\n")}\n"correct" holds zero-based option indexes.`),
		{ role: "user", content: `${topic ? `Focus: ${topic}\n\n` : ""}Material:\n${note || "(empty note - use the focus topic)"}` },
	];
}

export function gradeMessages(q: Question, answer: string, language: string): ChatMessage[] {
	return [
		sys("grade", language, 'Grade the student answer. Return ONLY JSON: {"score": number from 0 to 1, "feedback": "1-3 sentences: what is right, what is missing"}. Be fair: accept correct answers phrased differently.'),
		{ role: "user", content: `Question: ${q.prompt}\nReference answer: ${String(q.answer ?? "")}\nStudent answer: ${answer}` },
	];
}

export function explainMessages(selection: string, note: string, language: string): ChatMessage[] {
	return [
		sys("explain", language, "Explain the selected fragment simply, with an example. Start with a '### ' heading. Max 300 words."),
		{ role: "user", content: `Fragment:\n${selection}\n\nNote context:\n${note}` },
	];
}

export function summaryMessages(note: string, language: string): ChatMessage[] {
	return [
		sys("summary", language, "Write a compact study summary (конспект) of the note: key ideas as bullets, formulas, definitions, 3 self-check questions at the end. Start with '### '."),
		{ role: "user", content: note || "(empty)" },
	];
}

export function askMessages(question: string, note: string, language: string): ChatMessage[] {
	return [
		sys("ask", language, "Answer the question using the note as context. Start with a '### ' heading that restates the question briefly."),
		{ role: "user", content: `Question: ${question}\n\nNote:\n${note || "(empty)"}` },
	];
}

// ---------- Guess first (pretesting)

export function pretestMessages(plan: StudyPlan, index: number, note: string, language: string): ChatMessage[] {
	const step = plan.steps[index];
	return [
		sys(
			"pretest",
			language,
			`Before the learner reads the next lesson step, ask ONE prediction question about its key idea that they probably cannot answer yet but can reasonably guess (pretesting). Prefer a "what do you think happens / why / which" question. Return ONLY JSON, either {"type":"open","prompt":"...","answer":"short correct answer","explanation":"1-2 sentences"} or {"type":"single","prompt":"...","options":["a","b","c"],"correct":0,"answer":"...","explanation":"..."}. Do not reveal the answer in the prompt.`,
		),
		{ role: "user", content: `Course: ${plan.title}\nNext step ${index + 1}: ${step?.title ?? ""} (${step?.goal ?? ""})\n\nThe note so far:\n${note || "(empty)"}` },
	];
}

export function pretestGradeMessages(q: { prompt: string; answer: string }, guess: string, language: string): ChatMessage[] {
	return [
		sys(
			"pretest_grade",
			language,
			'The learner GUESSED before studying, so be encouraging. Compare the guess with the correct answer. Return ONLY JSON: {"score": number 0..1 (how close the guess is), "feedback": "1-2 sentences: what the guess got right, what was off"}.',
		),
		{ role: "user", content: `Question: ${q.prompt}\nCorrect answer: ${q.answer}\nGuess: ${guess}` },
	];
}

// ---------- Ask your own question (question generation)

export function qgenFragmentMessages(note: string, topic: string, language: string): ChatMessage[] {
	return [
		sys(
			"qgen_fragment",
			language,
			'Pick ONE key theory fragment or fact (2-5 sentences) from the material that is worth asking questions about. If the material is empty, write such a fragment about the topic. Return ONLY JSON: {"title": "short title", "fragment": "the text"}.',
		),
		{ role: "user", content: `${topic ? `Topic: ${topic}\n\n` : ""}Material:\n${note || "(empty)"}` },
	];
}

export function qgenGradeMessages(fragment: string, questions: string[], language: string): ChatMessage[] {
	return [
		sys(
			"qgen_grade",
			language,
			`The learner wrote their own questions about a fragment (question-generation exercise). Rate each question: depth (1-5: recall=1 ... why/how/compare/apply=5), precision (1-5: unambiguous, answerable), relevance (1-5: about the key idea), overall score 0-10, a one-sentence comment, a stronger version of the question and its short answer. Then give 2-3 strong example questions with short answers. Return ONLY JSON: {"ratings":[{"depth":n,"precision":n,"relevance":n,"score":n,"comment":"...","improved":"...","answer":"..."}],"examples":[{"question":"...","answer":"..."}]} with ratings in the same order as the questions.`,
		),
		{ role: "user", content: `Fragment:\n${fragment}\n\nQuestions:\n${questions.map((q, i) => `${i + 1}. ${q}`).join("\n")}` },
	];
}
