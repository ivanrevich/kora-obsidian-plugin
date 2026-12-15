import { Component, MarkdownRenderer, Notice, setIcon, editorInfoField, type TFile } from "obsidian";
import type { EditorView } from "@codemirror/view";
import { EditorView as CMEditorView } from "@codemirror/view";
import type KoraPlugin from "../main";
import { t } from "../i18n";
import { setBoxOpen } from "./editorExtension";
import { appendSeparator, noteContext, noteTitleFromPath } from "../core/note";
import { normalizeStepMarkdown, parsePlan, planToMarkdown } from "../core/plan";
import { checkLocal, parseGrade, parseQuestions, questionsToMarkdown, correctAnswerText, type CheckResult, type Question, type Response } from "../core/questions";
import { askMessages, explainMessages, gradeMessages, planMessages, questionsMessages, stepMessages, summaryMessages } from "../core/prompts";
import { describeInterval, dueCards, newCard, review, type Card, type Grade } from "../core/srs";
import type { StudyPlan } from "../core/plan";

type ViewState =
	| { kind: "home" }
	| { kind: "result"; markdown: string; onInsert?: () => void; again?: () => void }
	| { kind: "quiz"; questions: Question[]; responses: (Response | undefined)[]; results: (CheckResult | undefined)[]; checked: boolean; topic: string }
	| { kind: "review"; scope: "note" | "all"; card?: Card; revealed: boolean }
	| { kind: "error"; message: string; action?: "settings" | "signin" | "buy" };

/** One controller per editor: owns the box DOM and its state. */
export class KoraBox {
	readonly dom: HTMLElement;
	private state: ViewState = { kind: "home" };
	private busy = false;
	private draft = "";
	private md = new Component();
	private inputEl?: HTMLTextAreaElement;

	constructor(
		private plugin: KoraPlugin,
		private view: EditorView,
	) {
		this.dom = createDiv({ cls: "kora-box" });
		// keep keystrokes inside the box away from the editor and global hotkeys like Enter handling
		this.dom.addEventListener("keydown", (e) => e.stopPropagation());
		this.md.load();
		this.render();
	}

	get file(): TFile | null {
		return this.view.state.field(editorInfoField, false)?.file ?? null;
	}
	private get path(): string {
		return this.file?.path ?? "";
	}
	private noteText(): string {
		return this.view.state.doc.toString();
	}

	destroy(): void {
		this.md.unload();
	}

	close(): void {
		this.view.dispatch({ effects: setBoxOpen.of(false) });
	}

	/** Scroll the editor so the box (which sits after the last line) is visible. */
	reveal(): void {
		window.setTimeout(() => {
			if (this.dom.isConnected) this.dom.scrollIntoView({ block: "nearest" });
			else this.view.dispatch({ effects: CMEditorView.scrollIntoView(this.view.state.doc.length, { y: "end" }) });
		}, 0);
	}

	focus(): void {
		window.setTimeout(() => this.inputEl?.focus(), 30);
	}

	// ---------- actions

	openReview(): void {
		this.state = { kind: "review", scope: "note", revealed: false, card: this.nextCard("note") };
		if (!this.state.card) this.state = { kind: "review", scope: "all", revealed: false, card: this.nextCard("all") };
		this.render();
	}

	async runQuestions(topicOverride?: string): Promise<void> {
		const topic = topicOverride ?? this.draft.trim();
		const note = noteContext(this.noteText());
		if (!note && !topic) return this.toast(t("emptyNote"));
		const s = this.plugin.cfg;
		await this.withAi(async () => {
			const res = await this.plugin.chat(questionsMessages(note, topic, s.questionCount, s.questionTypes, s.language), { maxTokens: s.maxOutputTokens, json: true });
			const questions = parseQuestions(res.text);
			if (questions.length === 0) throw new Error("No valid questions in the reply");
			this.state = { kind: "quiz", questions, responses: [], results: [], checked: false, topic };
		});
	}

	async runExplain(): Promise<void> {
		const sel = this.view.state.selection.main;
		const text = this.view.state.sliceDoc(sel.from, sel.to).trim();
		if (!text) return this.toast(t("noSelection"));
		await this.aiResult(() => explainMessages(text, noteContext(this.noteText(), 6000), this.plugin.cfg.language));
	}

	private async runAsk(): Promise<void> {
		const q = this.draft.trim();
		if (!q) return this.toast(t("needTopic"));
		await this.aiResult(() => askMessages(q, noteContext(this.noteText()), this.plugin.cfg.language), () => (this.draft = ""));
	}

	private async runSummary(): Promise<void> {
		const note = noteContext(this.noteText());
		if (!note) return this.toast(t("emptyNote"));
		await this.aiResult(() => summaryMessages(note, this.plugin.cfg.language));
	}

	private async runPlan(): Promise<void> {
		const topic = this.draft.trim() || noteTitleFromPath(this.path);
		if (!topic) return this.toast(t("needTopic"));
		const s = this.plugin.cfg;
		await this.withAi(async () => {
			const res = await this.plugin.chat(planMessages(topic, noteContext(this.noteText(), 4000), s.planSteps, s.language), { maxTokens: 800, json: true });
			const plan = parsePlan(res.text, topic, Date.now());
			this.state = {
				kind: "result",
				markdown: planToMarkdown(plan, t("planHeading")),
				onInsert: () => {
					this.plugin.data.plans[this.path] = plan;
					void this.plugin.save();
					this.draft = "";
				},
				again: () => void this.runPlan(),
			};
		});
	}

	private async runStep(plan: StudyPlan): Promise<void> {
		const index = plan.done;
		const step = plan.steps[index];
		if (!step) return;
		const s = this.plugin.cfg;
		await this.aiResult(
			() => stepMessages(plan, index, noteContext(this.noteText()), s.language),
			() => {
				plan.done = Math.max(plan.done, index + 1);
				this.touchProgress();
				void this.plugin.save();
			},
			(md) => normalizeStepMarkdown(md, index, step, t("stepLabel")),
		);
	}

	private async checkQuiz(): Promise<void> {
		const st = this.state;
		if (st.kind !== "quiz") return;
		const lang = this.plugin.cfg.language;
		await this.withAi(async () => {
			for (let i = 0; i < st.questions.length; i++) {
				const q = st.questions[i] as Question;
				const r = st.responses[i] ?? (q.options ? { kind: "options", selected: [] } : { kind: "text", text: "" });
				let res = checkLocal(q, r);
				if (res.status === "needs-ai" && r.kind === "text") {
					const g = await this.plugin.chat(gradeMessages(q, r.text, lang), { maxTokens: 300, json: true });
					res = parseGrade(g.text);
				}
				st.results[i] = res;
			}
			st.checked = true;
			const total = st.results.reduce((a, r) => a + (r?.score ?? 0), 0);
			const p = this.touchProgress();
			p.answered += st.questions.length;
			p.scoreSum += total;
			await this.plugin.save();
			if (this.plugin.cfg.autoAddCards) this.addCards(st.questions, true);
			this.state = st;
		});
	}

	private addCards(qs: Question[], silent = false): void {
		const now = Date.now();
		for (const q of qs) {
			const front = q.options ? `${q.prompt}\n\n${q.options.map((o) => `- ${o}`).join("\n")}` : q.prompt;
			const back = `**${correctAnswerText(q)}**${q.explanation ? `\n\n${q.explanation}` : ""}`;
			const id = `${this.path}::${q.prompt}`.slice(0, 300);
			if (this.plugin.data.cards.some((c) => c.id === id)) continue;
			this.plugin.data.cards.push(newCard(this.path, front, back, now, id));
		}
		void this.plugin.save();
		if (!silent) new Notice(t("cardsAdded"));
		this.plugin.refreshStatus();
	}

	private nextCard(scope: "note" | "all"): Card | undefined {
		return dueCards(this.plugin.data.cards, Date.now(), scope === "note" ? this.path : undefined)[0];
	}

	private grade(card: Card, g: Grade): void {
		const cards = this.plugin.data.cards;
		const i = cards.findIndex((c) => c.id === card.id);
		if (i >= 0) cards[i] = review(card, g, Date.now());
		void this.plugin.save();
		const st = this.state;
		if (st.kind === "review") this.state = { kind: "review", scope: st.scope, revealed: false, card: this.nextCard(st.scope) };
		this.plugin.refreshStatus();
		this.render();
	}

	private touchProgress() {
		const p = (this.plugin.data.progress[this.path] ??= { answered: 0, scoreSum: 0, lastStudied: 0 });
		p.lastStudied = Date.now();
		return p;
	}

	insert(markdown: string): void {
		const doc = this.view.state.doc;
		const sep = appendSeparator(doc.toString());
		const text = sep + markdown.trimEnd() + "\n";
		this.view.dispatch({
			changes: { from: doc.length, insert: text },
			effects: CMEditorView.scrollIntoView(doc.length + text.length, { y: "end" }),
		});
	}

	// ---------- AI plumbing

	private async aiResult(build: () => import("../core/tokens").ChatMessage[], onInsert?: () => void, post?: (md: string) => string): Promise<void> {
		const s = this.plugin.cfg;
		await this.withAi(async () => {
			const res = await this.plugin.chat(build(), { maxTokens: s.maxOutputTokens });
			this.state = { kind: "result", markdown: post ? post(res.text) : res.text.trim() + "\n", onInsert, again: () => void this.aiResult(build, onInsert, post) };
		});
	}

	private async withAi(fn: () => Promise<void>): Promise<void> {
		if (this.busy) return;
		this.busy = true;
		this.render();
		try {
			await fn();
		} catch (e) {
			this.state = this.plugin.describeError(e);
		} finally {
			this.busy = false;
			this.render();
			// e.g. "Explain selection" started from the middle of a long note: bring the answer into view
			this.reveal();
		}
	}

	private toast(msg: string): void {
		new Notice(msg);
	}

	// ---------- rendering

	render(): void {
		this.md.unload();
		this.md = new Component();
		this.md.load();
		const root = this.dom;
		root.empty();
		root.toggleClass("is-busy", this.busy);
		this.renderHeader(root);
		const body = root.createDiv({ cls: "kora-box-body" });
		if (this.busy) {
			body.createDiv({ cls: "kora-box-thinking", text: t("thinking") });
			return;
		}
		switch (this.state.kind) {
			case "home":
				return this.renderHome(body);
			case "result":
				return this.renderResult(body, this.state);
			case "quiz":
				return this.renderQuiz(body, this.state);
			case "review":
				return this.renderReview(body, this.state);
			case "error":
				return this.renderError(body, this.state);
		}
	}

	private renderHeader(root: HTMLElement): void {
		const h = root.createDiv({ cls: "kora-box-header" });
		h.createSpan({ cls: "kora-box-title", text: t("boxTitle") });
		const meta = h.createSpan({ cls: "kora-box-meta" });
		const parts = [this.plugin.statusText()];
		const plan = this.plugin.data.plans[this.path];
		if (plan) parts.push(plan.done >= plan.steps.length ? t("planDone") : t("stepOf", { n: plan.done, m: plan.steps.length }));
		const due = dueCards(this.plugin.data.cards, Date.now()).length;
		if (due) parts.push(t("due", { n: due }));
		const p = this.plugin.data.progress[this.path];
		if (p && p.answered) parts.push(t("progress", { a: p.answered, p: Math.round((100 * p.scoreSum) / p.answered) }));
		meta.setText(parts.join(" · "));
		const x = h.createEl("button", { cls: "kora-icon-btn clickable-icon", attr: { "aria-label": t("close") } });
		setIcon(x, "x");
		x.onclick = () => this.close();
	}

	private btn(parent: HTMLElement, text: string, onClick: () => void, cls = ""): HTMLButtonElement {
		const b = parent.createEl("button", { cls: `kora-btn ${cls}`.trim(), text });
		b.onclick = (e) => {
			e.preventDefault();
			onClick();
		};
		return b;
	}

	private renderHome(body: HTMLElement): void {
		const ta = body.createEl("textarea", { cls: "kora-input", attr: { rows: "2", placeholder: t("placeholder") } });
		ta.value = this.draft;
		ta.oninput = () => (this.draft = ta.value);
		ta.onkeydown = (e) => {
			if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
				e.preventDefault();
				void this.runAsk();
			}
			if (e.key === "Escape") this.close();
		};
		this.inputEl = ta;
		const row = body.createDiv({ cls: "kora-actions" });
		const plan = this.plugin.data.plans[this.path];
		if (plan && plan.done < plan.steps.length) {
			this.btn(row, `${t("nextStep")} (${plan.done + 1}/${plan.steps.length})`, () => void this.runStep(plan), "mod-cta");
		} else {
			this.btn(row, t("plan"), () => void this.runPlan(), plan ? "" : "mod-cta");
		}
		this.btn(row, t("questions"), () => void this.runQuestions());
		this.btn(row, t("explain"), () => void this.runExplain());
		this.btn(row, t("summary"), () => void this.runSummary());
		const due = dueCards(this.plugin.data.cards, Date.now()).length;
		this.btn(row, due ? `${t("review")} (${due})` : t("review"), () => this.openReview());
		this.btn(row, t("ask"), () => void this.runAsk());
	}

	private renderMarkdown(el: HTMLElement, md: string): void {
		void MarkdownRenderer.render(this.plugin.app, md, el, this.path, this.md);
	}

	private renderResult(body: HTMLElement, st: Extract<ViewState, { kind: "result" }>): void {
		const preview = body.createDiv({ cls: "kora-preview markdown-rendered" });
		this.renderMarkdown(preview, st.markdown);
		const row = body.createDiv({ cls: "kora-actions" });
		this.btn(
			row,
			t("insert"),
			() => {
				this.insert(st.markdown);
				st.onInsert?.();
				this.state = { kind: "home" };
				this.render();
			},
			"mod-cta",
		);
		this.btn(row, t("copy"), () => void navigator.clipboard.writeText(st.markdown));
		if (st.again) this.btn(row, t("retry"), st.again);
		this.btn(row, t("discard"), () => {
			this.state = { kind: "home" };
			this.render();
		});
	}

	private renderQuiz(body: HTMLElement, st: Extract<ViewState, { kind: "quiz" }>): void {
		st.questions.forEach((q, i) => {
			const card = body.createDiv({ cls: "kora-q" });
			const res = st.results[i];
			if (res) card.addClass(`is-${res.status}`);
			const head = card.createDiv({ cls: "kora-q-prompt" });
			this.renderMarkdown(head, `**${i + 1}.** ${q.prompt}`);
			if (q.options) {
				const r = st.responses[i];
				const selected = r?.kind === "options" ? r.selected : [];
				q.options.forEach((opt, j) => {
					const label = card.createEl("label", { cls: "kora-opt" });
					const input = label.createEl("input", { attr: { type: q.type === "multiple" ? "checkbox" : "radio", name: `kora-${i}` } });
					input.checked = selected.includes(j);
					input.disabled = st.checked;
					input.onchange = () => {
						const cur = st.responses[i];
						const sel = cur?.kind === "options" ? [...cur.selected] : [];
						const next = q.type === "multiple" ? (input.checked ? [...sel, j] : sel.filter((x) => x !== j)) : [j];
						st.responses[i] = { kind: "options", selected: next };
					};
					label.createSpan({ text: opt });
					if (st.checked && q.correct?.includes(j)) label.addClass("is-answer");
				});
			} else {
				const r = st.responses[i];
				const input = card.createEl(q.type === "open" ? "textarea" : "input", { cls: "kora-answer", attr: { placeholder: t("yourAnswer") } }) as HTMLInputElement;
				input.value = r?.kind === "text" ? r.text : "";
				input.disabled = st.checked;
				input.oninput = () => (st.responses[i] = { kind: "text", text: input.value });
			}
			if (st.checked && res) {
				const fb = card.createDiv({ cls: "kora-feedback" });
				const lines = [`${t("answerLabel")}: **${correctAnswerText(q)}**`];
				if (res.feedback) lines.push(res.feedback);
				if (q.explanation) lines.push(q.explanation);
				this.renderMarkdown(fb, lines.join("\n\n"));
			}
		});
		const row = body.createDiv({ cls: "kora-actions" });
		if (!st.checked) {
			this.btn(row, t("check"), () => void this.checkQuiz(), "mod-cta");
		} else {
			const total = st.results.reduce((a, r) => a + (r?.score ?? 0), 0);
			row.createSpan({ cls: "kora-score", text: t("score", { s: `${Math.round(total * 10) / 10}/${st.questions.length}` }) });
		}
		this.btn(row, t("insert"), () => {
			this.insert(
				questionsToMarkdown(st.questions, {
					heading: t("quizHeading"),
					results: st.checked ? st.results : undefined,
					responses: st.checked ? st.responses : undefined,
					answerLabel: t("answerLabel"),
				}),
			);
			this.state = { kind: "home" };
			this.render();
		});
		this.btn(row, t("addCards"), () => this.addCards(st.questions));
		this.btn(row, t("retry"), () => void this.runQuestions(st.topic));
		this.btn(row, t("back"), () => {
			this.state = { kind: "home" };
			this.render();
		});
	}

	private renderReview(body: HTMLElement, st: Extract<ViewState, { kind: "review" }>): void {
		const scopeRow = body.createDiv({ cls: "kora-actions kora-scope" });
		const setScope = (scope: "note" | "all") => {
			this.state = { kind: "review", scope, revealed: false, card: this.nextCard(scope) };
			this.render();
		};
		this.btn(scopeRow, t("thisNote"), () => setScope("note"), st.scope === "note" ? "is-active" : "");
		this.btn(scopeRow, t("allNotes"), () => setScope("all"), st.scope === "all" ? "is-active" : "");
		const card = st.card;
		if (!card) {
			body.createDiv({ cls: "kora-empty", text: t("noDue") });
			const row = body.createDiv({ cls: "kora-actions" });
			this.btn(row, t("back"), () => {
				this.state = { kind: "home" };
				this.render();
			});
			return;
		}
		const front = body.createDiv({ cls: "kora-card markdown-rendered" });
		this.renderMarkdown(front, card.front);
		const row = body.createDiv({ cls: "kora-actions" });
		if (!st.revealed) {
			this.btn(
				row,
				t("showAnswer"),
				() => {
					st.revealed = true;
					this.render();
				},
				"mod-cta",
			);
		} else {
			const back = body.createDiv({ cls: "kora-card kora-card-back markdown-rendered" });
			this.renderMarkdown(back, card.back);
			body.appendChild(row);
			const now = Date.now();
			(["again", "hard", "good", "easy"] as Grade[]).forEach((g) => {
				const preview = describeInterval(review(card, g, now), now);
				this.btn(row, `${t(g)} · ${preview}`, () => this.grade(card, g), g === "good" ? "mod-cta" : "");
			});
		}
		this.btn(row, t("back"), () => {
			this.state = { kind: "home" };
			this.render();
		});
	}

	private renderError(body: HTMLElement, st: Extract<ViewState, { kind: "error" }>): void {
		body.createDiv({ cls: "kora-error", text: st.message });
		const row = body.createDiv({ cls: "kora-actions" });
		if (st.action === "signin") this.btn(row, t("signIn"), () => this.plugin.openAuth(), "mod-cta");
		if (st.action === "buy") this.btn(row, t("buy"), () => this.plugin.openBuy(), "mod-cta");
		if (st.action) this.btn(row, t("openSettings"), () => this.plugin.openSettings());
		this.btn(row, t("back"), () => {
			this.state = { kind: "home" };
			this.render();
		});
	}
}
