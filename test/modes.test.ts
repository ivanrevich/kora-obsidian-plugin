import { test } from "node:test";
import assert from "node:assert/strict";
import { pretestGradeMessages, pretestMessages, qgenFragmentMessages, qgenGradeMessages } from "../src/core/prompts";
import { checkGuessLocal, guessText, parseGuessGrade, parsePretest, pretestToMarkdown } from "../src/core/pretest";
import { cleanQuestions, goodQuestions, parseFragment, parseQgenGrade, qgenToMarkdown } from "../src/core/qgen";
import type { StudyPlan } from "../src/core/plan";

const plan: StudyPlan = {
	topic: "induction",
	title: "Electromagnetic induction",
	steps: [
		{ title: "Flux", goal: "define flux" },
		{ title: "Faraday's law", goal: "EMF from flux change" },
	],
	done: 1,
	createdAt: 0,
};

test("prompts for the new modes carry task markers and the right context", () => {
	const p = pretestMessages(plan, 1, "note text", "Russian");
	assert.match(p[0]!.content, /^KORA_TASK: pretest\n/);
	assert.match(p[0]!.content, /Answer in Russian/);
	assert.match(p[1]!.content, /Next step 2: Faraday's law \(EMF from flux change\)/);
	assert.match(p[1]!.content, /note text/);
	const g = pretestGradeMessages({ prompt: "Q?", answer: "A" }, "my guess", "auto");
	assert.match(g[0]!.content, /^KORA_TASK: pretest_grade/);
	assert.match(g[1]!.content, /Guess: my guess/);
	const f = qgenFragmentMessages("", "Optics", "auto");
	assert.match(f[0]!.content, /^KORA_TASK: qgen_fragment/);
	assert.match(f[1]!.content, /Topic: Optics/);
	const r = qgenGradeMessages("Fragment text", ["Why?", "How?"], "auto");
	assert.match(r[0]!.content, /^KORA_TASK: qgen_grade/);
	assert.match(r[1]!.content, /1\. Why\?\n2\. How\?/);
});

test("parsePretest: open and single questions, fences, validation", () => {
	const open = parsePretest('```json\n{"type":"open","prompt":"What happens?","answer":"It doubles","explanation":"Because."}\n```');
	assert.deepEqual(open, { type: "open", prompt: "What happens?", answer: "It doubles", explanation: "Because." });
	const single = parsePretest('{"type":"single","prompt":"Which?","options":["a","b","c"],"correct":2,"explanation":"c is right"}');
	assert.equal(single.type, "single");
	assert.equal(single.correct, 2);
	assert.equal(single.answer, "c", "answer falls back to the correct option");
	const badIndex = parsePretest('{"type":"single","prompt":"Which?","options":["a","b"],"correct":5,"answer":"b"}');
	assert.equal(badIndex.type, "open", "invalid option index degrades to an open question");
	assert.throws(() => parsePretest('{"prompt":"no answer"}'));
	assert.throws(() => parsePretest('{"answer":"x"}'));
});

test("guess checking: closed locally, open needs the model; grader reply parsed", () => {
	const single = parsePretest('{"type":"single","prompt":"Which?","options":["a","b"],"correct":1,"answer":"b"}');
	assert.equal(checkGuessLocal(single, { kind: "option", index: 1 }).status, "correct");
	assert.equal(checkGuessLocal(single, { kind: "option", index: 0 }).status, "incorrect");
	const open = parsePretest('{"prompt":"Q","answer":"A"}');
	assert.equal(checkGuessLocal(open, { kind: "text", text: "maybe A" }).status, "needs-ai");
	assert.equal(checkGuessLocal(open, { kind: "text", text: "  " }).status, "incorrect");
	assert.deepEqual(parseGuessGrade('{"score":0.6,"feedback":"close"}'), { status: "partial", score: 0.6, feedback: "close" });
	assert.equal(guessText(single, { kind: "option", index: 0 }), "a");
});

test("guess callout Markdown", () => {
	const q = parsePretest('{"type":"single","prompt":"Which\\nline?","options":["a","b"],"correct":1,"explanation":"b wins"}');
	const md = pretestToMarkdown(q, { kind: "option", index: 0 }, { status: "incorrect", score: 0, feedback: "Not quite" }, { title: "Guess first", yourGuess: "Your guess", answer: "Answer", noGuess: "no guess" });
	assert.equal(
		md,
		"> [!question] Guess first: Which line? ✗\n> - (•) a\n> - ( ) b\n>\n> **Your guess:** a\n>\n> **Answer:** b\n> b wins\n>\n> *Not quite*\n",
	);
	const none = pretestToMarkdown(parsePretest('{"prompt":"Q","answer":"A"}'), undefined, undefined, { title: "G", yourGuess: "Y", answer: "A", noGuess: "no guess" });
	assert.match(none, /\*\*Y:\*\* no guess/);
});

test("qgen: fragment and question cleaning", () => {
	assert.deepEqual(parseFragment('{"title":"Law","fragment":"E = -dΦ/dt"}'), { title: "Law", fragment: "E = -dΦ/dt" });
	assert.throws(() => parseFragment('{"title":"x"}'));
	assert.deepEqual(cleanQuestions([" a ", "", "b", "c", "d"]), ["a", "b", "c"]);
});

test("qgen grading: scores clamped, computed when missing, 0-100 scale handled, order kept", () => {
	const reply = JSON.stringify({
		ratings: [
			{ depth: 5, precision: 4, relevance: 5, score: 9, comment: "deep", improved: "Why X?", answer: "Because Y" },
			{ depth: 9, precision: 0, relevance: "3" },
			{ depth: 3, precision: 3, relevance: 3, score: 80, answer: "z" },
		],
		examples: ["Plain example?", { question: "Ex 2?", answer: "A2" }, { answer: "no question" }],
	});
	const res = parseQgenGrade(reply, ["my q1", "my q2", "my q3"]);
	assert.equal(res.ratings.length, 3);
	assert.equal(res.ratings[0]!.question, "my q1", "learner text is kept");
	assert.equal(res.ratings[0]!.score, 9);
	assert.deepEqual([res.ratings[1]!.depth, res.ratings[1]!.precision, res.ratings[1]!.relevance], [5, 1, 3]);
	assert.equal(res.ratings[1]!.score, 6, "(5+1+3)/15*10");
	assert.equal(res.ratings[2]!.score, 8, "80 on a 100 scale -> 8");
	assert.deepEqual(res.examples, [
		{ question: "Plain example?", answer: "" },
		{ question: "Ex 2?", answer: "A2" },
	]);
	const missing = parseQgenGrade('{"ratings":[]}', ["q"]);
	assert.equal(missing.ratings[0]!.score, 2, "no rating -> minimum scores");
	assert.deepEqual(goodQuestions(res), [
		{ question: "Why X?", answer: "Because Y" },
		{ question: "my q3", answer: "z" },
		{ question: "Ex 2?", answer: "A2" },
	]);
});

test("qgen callout Markdown", () => {
	const res = parseQgenGrade('{"ratings":[{"depth":4,"precision":5,"relevance":5,"score":8.5,"comment":"good","improved":"Better?"}],"examples":["E?"]}', ["Mine?"]);
	const md = qgenToMarkdown({ title: "Law", fragment: "Text\nmore" }, res, {
		title: "Ask your own question",
		fragment: "Fragment",
		yourQuestions: "Your questions",
		stronger: "Stronger",
		examples: "Examples",
		depth: "depth",
		precision: "precision",
		relevance: "relevance",
	});
	assert.equal(
		md,
		"> [!example] Ask your own question: Law\n> **Fragment:** Text more\n>\n> **Your questions**\n> 1. Mine? — **8.5/10** (depth 4/5 · precision 5/5 · relevance 5/5)\n>    - good\n>    - Stronger: *Better?*\n>\n> **Examples**\n> - E?\n",
	);
});
