import { test } from "node:test";
import assert from "node:assert/strict";
import { estimateTokens, normalizeUsage } from "../src/core/tokens";
import { DAY, dueCards, newCard, review } from "../src/core/srs";
import { checkLocal, parseGrade, parseQuestions, questionsToMarkdown } from "../src/core/questions";
import { extractJson } from "../src/core/json";
import { normalizeStepMarkdown, parsePlan, planToMarkdown } from "../src/core/plan";
import { appendSeparator, noteContext } from "../src/core/note";

test("token estimate and provider usage", () => {
	assert.equal(estimateTokens(""), 0);
	assert.equal(estimateTokens("abcd"), 1);
	assert.equal(estimateTokens("привет"), 3);
	assert.deepEqual(normalizeUsage({ prompt_tokens: 5, completion_tokens: 2 }, { messages: [], outputText: "" }), { inputTokens: 5, outputTokens: 2, estimated: false });
	assert.equal(normalizeUsage(null, { messages: [{ role: "user", content: "hi" }], outputText: "abcdefgh" }).estimated, true);
});

test("extractJson handles fences, prose, trailing commas, and unescaped LaTeX", () => {
	assert.deepEqual(extractJson('Sure!\n```json\n{"a":1}\n```'), { a: 1 });
	assert.deepEqual(extractJson('Here: [1,2,3] done'), [1, 2, 3]);
	assert.deepEqual(extractJson('{"a": 1, "b": [2, 3,],}'), { a: 1, b: [2, 3] });
	assert.deepEqual(
		extractJson('Sure:\n```json\n{"type":"single","prompt":"Compute $\\sum_{i=1}^n \\alpha_i$","options":["$\\sqrt{x}$","$\\lambda \\cdot T$"],}\n```'),
		{ type: "single", prompt: "Compute $\\sum_{i=1}^n \\alpha_i$", options: ["$\\sqrt{x}$", "$\\lambda \\cdot T$"] },
	);
	assert.deepEqual(
		extractJson('{"prompt":"Line 1\nLine 2","latex":"$\\alpha + \\sigma$"}'),
		{ prompt: "Line 1\nLine 2", latex: "$\\alpha + \\sigma$" },
	);
	assert.throws(() => extractJson("no json here"));
});

test("spaced repetition: 1 -> 2 -> 4 days, again resets", () => {
	const t0 = 1_000_000;
	let c = newCard("a.md", "Q", "A", t0, "id");
	assert.equal(dueCards([c], t0).length, 1);
	c = review(c, "good", t0);
	assert.equal(c.intervalDays, 1);
	c = review(c, "good", t0);
	assert.equal(c.intervalDays, 2);
	c = review(c, "good", t0);
	assert.equal(c.intervalDays, 4);
	assert.equal(c.dueAt, t0 + 4 * DAY);
	assert.equal(dueCards([c], t0).length, 0);
	c = review(c, "again", t0);
	assert.equal(c.intervalDays, 0);
	assert.equal(c.lapses, 1);
	assert.equal(review(newCard("a.md", "Q", "A", t0), "easy", t0).intervalDays, 3);
});

const QUIZ = JSON.stringify([
	{ type: "single", prompt: "2+2", options: ["3", "4"], correct: [1] },
	{ type: "multiple", prompt: "even", options: ["1", "2", "3", "4"], correct: [1, 3] },
	{ type: "truefalse", prompt: "sky is blue", answer: true },
	{ type: "numeric", prompt: "pi", answer: "3,14", tolerance: 0.01 },
	{ type: "short", prompt: "capital of France", answer: "Париж", accepted: ["Paris"] },
	{ type: "open", prompt: "why", answer: "because" },
	{ type: "single", prompt: "broken", options: ["x"] },
	{ type: "weird", prompt: "?" },
]);

test("questions: parse, validate and check locally", () => {
	const qs = parseQuestions(QUIZ);
	assert.equal(qs.length, 6, "invalid items dropped");
	const [single, multi, tf, numeric, short, open] = qs;
	assert.equal(checkLocal(single!, { kind: "options", selected: [1] }).status, "correct");
	assert.equal(checkLocal(single!, { kind: "options", selected: [0] }).status, "incorrect");
	assert.equal(checkLocal(multi!, { kind: "options", selected: [1, 3] }).status, "correct");
	const partial = checkLocal(multi!, { kind: "options", selected: [1] });
	assert.equal(partial.status, "partial");
	assert.equal(partial.score, 0.5);
	assert.equal(checkLocal(tf!, { kind: "options", selected: [0] }).status, "correct");
	assert.equal(checkLocal(numeric!, { kind: "text", text: "3.141" }).status, "correct");
	assert.equal(checkLocal(numeric!, { kind: "text", text: "3.3" }).status, "incorrect");
	assert.equal(checkLocal(short!, { kind: "text", text: " paris " }).status, "correct");
	assert.equal(checkLocal(short!, { kind: "text", text: "Лион" }).status, "needs-ai");
	assert.equal(checkLocal(open!, { kind: "text", text: "some answer" }).status, "needs-ai");
	assert.equal(checkLocal(open!, { kind: "text", text: "" }).status, "incorrect");
});

test("grader reply parsing", () => {
	assert.deepEqual(parseGrade('{"score":0.9,"feedback":"good"}'), { status: "correct", score: 0.9, feedback: "good" });
	assert.equal(parseGrade('{"score":55}').status, "partial");
	assert.equal(parseGrade('{"score":"0.1"}').status, "incorrect");
});

test("questions render as clean Markdown callouts", () => {
	const qs = parseQuestions(QUIZ).slice(0, 2);
	const md = questionsToMarkdown(qs, { heading: "Self-check", responses: [{ kind: "options", selected: [1] }, { kind: "options", selected: [1] }], results: [{ status: "correct", score: 1 }, { status: "partial", score: 0.5 }] });
	assert.match(md, /^### Self-check/);
	assert.match(md, /> \[!question\] 1\. 2\+2 ✓/);
	assert.match(md, /> - \(•\) 4/);
	assert.match(md, /> - \[x\] 2/);
	assert.match(md, /> > \[!success\]- Answer\n> > 2; 4/);
});

test("plan parsing and step normalisation", () => {
	const plan = parsePlan('{"title":"Derivatives","steps":[{"title":"Limits","goal":"idea"},"Rules"]}', "calc", 1);
	assert.equal(plan.steps.length, 2);
	assert.match(planToMarkdown(plan), /1\. \[ \] Limits — idea/);
	assert.match(normalizeStepMarkdown("Text only", 0, plan.steps[0]!), /^### Step 1\. Limits/);
	assert.equal(normalizeStepMarkdown("```markdown\n### H\nx\n```", 0, plan.steps[0]!), "### H\nx\n");
	assert.throws(() => parsePlan('{"steps":[]}', "x", 1));
});

test("note helpers", () => {
	assert.equal(noteContext("---\ntags: [a]\n---\nBody"), "Body");
	assert.ok(noteContext("x".repeat(20000), 1000).length < 1100);
	assert.equal(appendSeparator(""), "");
	assert.equal(appendSeparator("a"), "\n\n");
	assert.equal(appendSeparator("a\n"), "\n");
	assert.equal(appendSeparator("a\n\n"), "");
});
