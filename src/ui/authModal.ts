import { Modal, Notice, Setting, type App } from "obsidian";
import type KoraPlugin from "../main";
import { t } from "../i18n";
import { authErrorKey } from "../api/errors";
import { createKoraLogo } from "./logo";
import { describeError } from "../llm/http";

/** Sign in / create account (email + 6-digit code + password). */
export class AuthModal extends Modal {
	private mode: "login" | "register" | "code" | "forgot" | "reset" = "login";
	private email = "";
	private password = "";
	private code = "";
	private info = "";
	private error = "";
	private details = "";
	private canDiagnose = false;

	constructor(
		app: App,
		private plugin: KoraPlugin,
	) {
		super(app);
	}

	onOpen(): void {
		this.setTitle(t("authTitle"));
		this.draw();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private draw(): void {
		const el = this.contentEl;
		el.empty();
		el.addClass("kora-auth");
		createKoraLogo(el, { size: 72, cls: "is-hero kora-auth-hero" });
		el.createEl("p", { cls: "kora-muted", text: t("accountDisclosure") });
		if (this.info) el.createEl("p", { cls: "kora-info", text: this.info });
		if (this.error) {
			el.createEl("p", { cls: "kora-error", text: this.error });
			if (this.canDiagnose) {
				new Setting(el).addButton((b) =>
					b.setButtonText(t("diagnose")).onClick(async () => {
						b.setDisabled(true).setButtonText(t("diagRunning"));
						this.details = await this.plugin.diagnose();
						this.draw();
					}),
				);
			}
			if (this.details) {
				const d = el.createEl("details", { cls: "kora-details" });
				d.setAttr("open", "");
				d.createEl("summary", { text: t("details") });
				d.createEl("pre", { cls: "kora-details-text", text: this.details });
			}
		}

		if (this.mode === "code" || this.mode === "reset") {
			new Setting(el).setName(t("code")).addText((tx) => {
				tx.setPlaceholder("123456").setValue(this.code).onChange((v) => (this.code = v.trim()));
				tx.inputEl.inputMode = "numeric";
				tx.inputEl.focus();
			});
			if (this.mode === "reset") {
				new Setting(el).setName(t("password")).addText((tx) => {
					tx.setValue(this.password).onChange((v) => (this.password = v));
					tx.inputEl.type = "password";
				});
			}
			new Setting(el)
				.addButton((b) => b.setButtonText(this.mode === "reset" ? t("resetPassword") : t("confirm")).setCta().onClick(() => void this.submit()))
				.addButton((b) => b.setButtonText(t("resend")).onClick(() => void this.resend()));
			return;
		}
		if (this.mode === "forgot") {
			new Setting(el).setName(t("email")).addText((tx) => {
				tx.setPlaceholder("you@example.com").setValue(this.email).onChange((v) => (this.email = v.trim()));
				tx.inputEl.type = "email";
			});
			new Setting(el)
				.addButton((b) => b.setButtonText(t("sendResetCode")).setCta().onClick(() => void this.submit()))
				.addButton((b) =>
					b.setButtonText(t("back")).onClick(() => {
						this.mode = "login";
						this.error = "";
						this.draw();
					}),
				);
			return;
		}
		new Setting(el).setName(t("email")).addText((tx) => {
			tx.setPlaceholder("you@example.com").setValue(this.email).onChange((v) => (this.email = v.trim()));
			tx.inputEl.type = "email";
		});
		new Setting(el).setName(t("password")).addText((tx) => {
			tx.setValue(this.password).onChange((v) => (this.password = v));
			tx.inputEl.type = "password";
		});
		new Setting(el)
			.addButton((b) =>
				b
					.setButtonText(this.mode === "login" ? t("signIn") : t("createAccount"))
					.setCta()
					.onClick(() => void this.submit()),
			)
			.addButton((b) =>
				b.setButtonText(this.mode === "login" ? t("noAccount") : t("haveAccount")).onClick(() => {
					this.mode = this.mode === "login" ? "register" : "login";
					this.error = "";
					this.draw();
				}),
			);
		if (this.mode === "login") {
			new Setting(el).addButton((b) =>
				b.setButtonText(t("forgotPassword")).onClick(() => {
					this.mode = "forgot";
					this.error = "";
					this.draw();
				}),
			);
		}
	}

	private sentInfo(devCode?: string): string {
		return t("codeSent", { email: this.email }) + " " + t("checkSpam") + (devCode ? " " + t("devCode", { code: devCode }) : "");
	}

	/** Clear message in the UI language instead of a raw HTTP / network error. */
	private friendly(e: unknown): string {
		const key = authErrorKey(e);
		const unexpected = key === null || key === "errNetwork" || key === "errServer";
		this.details = unexpected ? ((e as { details?: string }).details ?? describeError(e)) : "";
		this.canDiagnose = key === "errNetwork";
		return t(key ?? "errUnknown");
	}

	private async submit(): Promise<void> {
		const api = this.plugin.backend();
		this.error = "";
		this.details = "";
		this.canDiagnose = false;
		try {
			if (this.mode === "register") {
				const r = await api.register(this.email, this.password);
				this.mode = "code";
				this.info = this.sentInfo(r.devCode);
			} else if (this.mode === "code") {
				const r = await api.verify(this.email, this.code);
				await this.plugin.setSession(r.token, r.email, r.balance);
				new Notice(t("welcome", { email: r.email, n: r.balance }));
				this.close();
				return;
			} else if (this.mode === "forgot") {
				const r = await api.forgot(this.email);
				this.mode = "reset";
				this.info = this.sentInfo(r.devCode);
			} else if (this.mode === "reset") {
				await api.reset(this.email, this.code, this.password);
				new Notice(t("passwordReset"));
				this.mode = "login";
				this.password = "";
				this.code = "";
				this.info = "";
			} else {
				const r = await api.login(this.email, this.password);
				await this.plugin.setSession(r.token, r.email, r.balance);
				new Notice(t("welcome", { email: r.email, n: r.balance }));
				this.close();
				return;
			}
		} catch (e) {
			const err = e as { status?: number; message?: string; body?: { needsVerification?: boolean } };
			if (err.body?.needsVerification) {
				this.mode = "code";
				this.info = this.sentInfo();
				this.error = "";
			} else {
				this.error = this.friendly(e);
			}
		}
		this.draw();
	}

	private async resend(): Promise<void> {
		try {
			const r = await this.plugin.backend().resend(this.email);
			this.info = this.sentInfo(r.devCode);
			this.error = "";
		} catch (e) {
			this.error = this.friendly(e);
		}
		this.draw();
	}
}
