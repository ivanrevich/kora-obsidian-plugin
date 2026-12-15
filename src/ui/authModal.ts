import { Modal, Notice, Setting, type App } from "obsidian";
import type KoraPlugin from "../main";
import { t } from "../i18n";
import { authErrorKey } from "../api/errors";

/** Sign in / create account (email + 6-digit code + password). */
export class AuthModal extends Modal {
	private mode: "login" | "register" | "code" = "login";
	private email = "";
	private password = "";
	private code = "";
	private info = "";
	private error = "";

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
		el.createEl("p", { cls: "kora-muted", text: t("accountDisclosure") });
		if (this.info) el.createEl("p", { cls: "kora-info", text: this.info });
		if (this.error) el.createEl("p", { cls: "kora-error", text: this.error });

		if (this.mode === "code") {
			new Setting(el).setName(t("code")).addText((tx) => {
				tx.setPlaceholder("123456").setValue(this.code).onChange((v) => (this.code = v.trim()));
				tx.inputEl.inputMode = "numeric";
				tx.inputEl.focus();
			});
			new Setting(el)
				.addButton((b) => b.setButtonText(t("confirm")).setCta().onClick(() => void this.submit()))
				.addButton((b) => b.setButtonText(t("resend")).onClick(() => void this.resend()));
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
	}

	private sentInfo(devCode?: string): string {
		return t("codeSent", { email: this.email }) + " " + t("checkSpam") + (devCode ? " " + t("devCode", { code: devCode }) : "");
	}

	/** Clear message in the UI language instead of a raw HTTP / network error. */
	private friendly(e: unknown): string {
		const key = authErrorKey(e);
		return key ? t(key) : ((e as Error).message ?? String(e));
	}

	private async submit(): Promise<void> {
		const api = this.plugin.backend();
		this.error = "";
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
