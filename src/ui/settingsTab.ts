import { App, Notice, PluginSettingTab, Setting } from "obsidian";
import type KoraPlugin from "../main";
import { PROVIDER_PRESETS, type Provider } from "../settings";
import { QUESTION_TYPES, type QuestionType } from "../core/questions";
import { formatTokens } from "../core/tokens";
import { setLanguage } from "../i18n";

export class KoraSettingTab extends PluginSettingTab {
	constructor(
		app: App,
		private plugin: KoraPlugin,
	) {
		super(app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		const s = this.plugin.cfg;
		const save = async () => {
			await this.plugin.save();
			this.plugin.refreshStatus();
		};
		containerEl.empty();

		new Setting(containerEl)
			.setName("Access mode")
			.setDesc("Kora account: we pay the AI provider, you get 20000 free tokens, then paid access. Own API key: requests go straight from Obsidian to your provider, nothing goes through Kora.")
			.addDropdown((d) =>
				d
					.addOption("kora", "Kora account")
					.addOption("own", "Own API key")
					.setValue(s.mode)
					.onChange(async (v) => {
						s.mode = v as "kora" | "own";
						await save();
						this.display();
					}),
			);

		if (s.mode === "kora") {
			new Setting(containerEl).setName("Kora account").setHeading();
			const sess = this.plugin.data.session;
			const acc = new Setting(containerEl)
				.setName(sess ? sess.email : "Not signed in")
				.setDesc(sess ? `Balance: ${formatTokens(sess.balance ?? 0)} tokens` : "Email + confirmation code + password. One free start (20000 tokens) per device.");
			if (sess) {
				acc.addButton((b) =>
					b.setButtonText("Refresh").onClick(async () => {
						await this.plugin.refreshAccount(true);
						this.display();
					}),
				);
				acc.addButton((b) => b.setButtonText("Buy tokens").onClick(() => this.plugin.openBuy()));
				acc.addButton((b) =>
					b.setButtonText("Sign out").onClick(async () => {
						await this.plugin.signOut();
						this.display();
					}),
				);
			} else {
				acc.addButton((b) => b.setButtonText("Sign in / create account").setCta().onClick(() => this.plugin.openAuth(() => this.display())));
			}
			new Setting(containerEl)
				.setName("Model")
				.setDesc("Optional model id offered by the Kora server; empty = server default. Pricier models cost more tokens per token (see /v1/models).")
				.addText((tx) =>
					tx.setValue(s.koraModel).onChange(async (v) => {
						s.koraModel = v.trim();
						await save();
					}),
				);
		} else {
			new Setting(containerEl).setName("Own API key").setHeading();
			new Setting(containerEl).setName("Preset").setDesc("Fills provider, endpoint and model.").addDropdown((d) => {
				d.addOption("", "Choose…");
				for (const p of PROVIDER_PRESETS) d.addOption(p.id, p.label);
				d.onChange((id) => {
					const p = PROVIDER_PRESETS.find((x) => x.id === id);
					if (!p) return;
					s.provider = p.provider;
					s.baseUrl = p.baseUrl;
					s.model = p.model;
					void save().then(() => this.display());
				});
			});
			new Setting(containerEl).setName("API format").addDropdown((d) =>
				d
					.addOption("openai", "OpenAI-compatible")
					.addOption("anthropic", "Anthropic")
					.addOption("gemini", "Google Gemini")
					.setValue(s.provider)
					.onChange(async (v) => {
						s.provider = v as Provider;
						await save();
					}),
			);
			new Setting(containerEl)
				.setName("Base URL")
				.setDesc("For OpenAI-compatible endpoints: everything before /chat/completions.")
				.addText((tx) =>
					tx.setValue(s.baseUrl).onChange(async (v) => {
						s.baseUrl = v.trim();
						await save();
					}),
				);
			new Setting(containerEl)
				.setName("API key")
				.setDesc(`Stored in plain text in this vault's plugin data (${this.app.vault.configDir}/plugins/kora-learning/data.json). Do not publish or share that file.`)
				.addText((tx) => {
					tx.inputEl.type = "password";
					tx.setValue(s.apiKey).onChange(async (v) => {
						s.apiKey = v.trim();
						await save();
					});
				});
			new Setting(containerEl).setName("Model").addText((tx) =>
				tx.setValue(s.model).onChange(async (v) => {
					s.model = v.trim();
					await save();
				}),
			);
			const usage = Object.entries(this.plugin.data.usage);
			if (usage.length) {
				const desc = usage.map(([m, u]) => `${m}: ${formatTokens(u.inputTokens)} in + ${formatTokens(u.outputTokens)} out, ${u.calls} calls${u.estimatedCalls ? ` (${u.estimatedCalls} estimated)` : ""}`).join("; ");
				new Setting(containerEl)
					.setName("Usage with your key")
					.setDesc(desc)
					.addButton((b) =>
						b.setButtonText("Reset").onClick(async () => {
							this.plugin.data.usage = {};
							await save();
							this.display();
						}),
					);
			}
		}

		new Setting(containerEl).setName("Learning").setHeading();
		new Setting(containerEl)
			.setName("Content language")
			.setDesc('Language of generated theory and questions, e.g. "Russian", "English". "auto" follows the note.')
			.addText((tx) =>
				tx.setValue(s.language).onChange(async (v) => {
					s.language = v.trim() || "auto";
					await save();
				}),
			);
		new Setting(containerEl).setName("Interface language").addDropdown((d) =>
			d
				.addOption("auto", "Auto")
				.addOption("en", "English")
				.addOption("ru", "Русский")
				.setValue(s.uiLanguage)
				.onChange(async (v) => {
					s.uiLanguage = v as "auto" | "en" | "ru";
					setLanguage(s.uiLanguage);
					await save();
				}),
		);
		new Setting(containerEl).setName("Steps per plan").addSlider((sl) =>
			sl
				.setLimits(2, 12, 1)
				.setValue(s.planSteps)
				.setDynamicTooltip()
				.onChange(async (v) => {
					s.planSteps = v;
					await save();
				}),
		);
		new Setting(containerEl).setName("Questions per set").addSlider((sl) =>
			sl
				.setLimits(1, 10, 1)
				.setValue(s.questionCount)
				.setDynamicTooltip()
				.onChange(async (v) => {
					s.questionCount = v;
					await save();
				}),
		);
		const typeNames: Record<QuestionType, string> = {
			single: "Single choice",
			multiple: "Multiple choice",
			truefalse: "True / false",
			numeric: "Numeric answer",
			short: "Short answer",
			open: "Open answer (AI-graded)",
		};
		for (const qt of QUESTION_TYPES) {
			new Setting(containerEl).setName(typeNames[qt]).addToggle((tg) => {
				tg.setValue(s.questionTypes.includes(qt));
				tg.onChange((on) => {
					const set = new Set(s.questionTypes);
					if (on) set.add(qt);
					else set.delete(qt);
					if (set.size === 0) {
						new Notice("Keep at least one question type");
						tg.setValue(true);
						return;
					}
					s.questionTypes = QUESTION_TYPES.filter((x) => set.has(x));
					void save();
				});
			});
		}
		new Setting(containerEl)
			.setName("Max output tokens per request")
			.setDesc("Upper bound for one answer. Lower = cheaper.")
			.addSlider((sl) =>
				sl
					.setLimits(300, 4000, 100)
					.setValue(s.maxOutputTokens)
					.setDynamicTooltip()
					.onChange(async (v) => {
						s.maxOutputTokens = v;
						await save();
					}),
			);
		new Setting(containerEl)
			.setName("Guess first")
			.setDesc("Before each theory step, ask a prediction question and show the answer and feedback before the step (pretesting).")
			.addToggle((tg) =>
				tg.setValue(s.guessFirst).onChange(async (v) => {
					s.guessFirst = v;
					await save();
				}),
			);
		new Setting(containerEl)
			.setName("Show the Kora panel under notes")
			.setDesc("Open the Kora panel (ask, plan, questions, review) under every note automatically. You can close it with ×; the status bar item and the ribbon icon bring it back.")
			.addToggle((tg) =>
				tg.setValue(s.autoOpenBox).onChange(async (v) => {
					s.autoOpenBox = v;
					await save();
				}),
			);
		new Setting(containerEl)
			.setName("Add checked questions to review automatically")
			.addToggle((tg) =>
				tg.setValue(s.autoAddCards).onChange(async (v) => {
					s.autoAddCards = v;
					await save();
				}),
			);

		new Setting(containerEl).setName("Data").setHeading();
		new Setting(containerEl)
			.setName("Review cards and progress")
			.setDesc(`${this.plugin.data.cards.length} cards, ${Object.keys(this.plugin.data.plans).length} plans. Stored locally in plugin data.`)
			.addButton((b) =>
				b
					.setButtonText("Reset all learning data")
					.setWarning()
					.onClick(async () => {
						this.plugin.data.cards = [];
						this.plugin.data.plans = {};
						this.plugin.data.progress = {};
						await save();
						this.display();
					}),
			);
	}
}
