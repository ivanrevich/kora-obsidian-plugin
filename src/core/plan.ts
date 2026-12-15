import { extractJson } from "./json";

const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

export interface PlanStep {
	title: string;
	goal: string;
}

export interface StudyPlan {
	topic: string;
	title: string;
	steps: PlanStep[];
	/** number of steps already generated */
	done: number;
	createdAt: number;
}

export function parsePlan(text: string, topic: string, now: number): StudyPlan {
	const o = extractJson<Record<string, unknown>>(text);
	const steps = (Array.isArray(o.steps) ? o.steps : [])
		.map((s) => {
			if (typeof s === "string") return { title: s, goal: "" };
			const r = (s ?? {}) as Record<string, unknown>;
			return { title: str(r.title).trim(), goal: str(r.goal).trim() };
		})
		.filter((s) => s.title);
	if (steps.length === 0) throw new Error("The model returned an empty plan");
	return { topic, title: str(o.title).trim() || topic, steps, done: 0, createdAt: now };
}

export function planToMarkdown(plan: StudyPlan, heading = "Plan"): string {
	const lines = [`## ${plan.title}`, "", `**${heading}**`, ""];
	plan.steps.forEach((s, i) => lines.push(`${i + 1}. [${i < plan.done ? "x" : " "}] ${s.title}${s.goal ? ` — ${s.goal}` : ""}`));
	return lines.join("\n") + "\n";
}

/** Make sure a generated step starts with a proper heading. */
export function normalizeStepMarkdown(md: string, index: number, step: PlanStep, label = "Step"): string {
	let body = md.trim();
	body = body.replace(/^```(?:markdown|md)?\s*/i, "").replace(/```\s*$/, "").trim();
	if (!/^#{1,6}\s/.test(body)) body = `### ${label} ${index + 1}. ${step.title}\n\n${body}`;
	return body + "\n";
}
