import { Modal, Notice, Setting, type App } from "obsidian";
import type KoraPlugin from "../main";
import { t } from "../i18n";
import { authErrorKey } from "../api/errors";
import { PRIVACY_URL, TERMS_URL, type PayMethod, type TokenPackage } from "../api/backend";
import { formatTokens } from "../core/tokens";

/** "Buy tokens": pick a package, pay by card (Prodamus) or with Telegram Stars; the checkout URL opens in the browser / Telegram. */
export class BuyModal extends Modal {
	private packages: TokenPackage[] = [];
	private methods = { card: true, stars: true };
	private error = "";
	private loading = true;

	constructor(
		app: App,
		private plugin: KoraPlugin,
	) {
		super(app);
	}

	onOpen(): void {
		this.setTitle(t("buyTitle"));
		this.draw();
		void this.load();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private async load(): Promise<void> {
		try {
			const r = await this.plugin.backend().packages();
			this.packages = r.packages;
			this.methods = r.methods;
		} catch (e) {
			this.error = authErrorKey(e) === "errNetwork" ? t("errNetwork") : (e as Error).message;
		}
		this.loading = false;
		this.draw();
	}

	private fail(e: unknown): void {
		const err = e as Error & { status?: number };
		this.error = err.status === 503 ? t("payNotConfigured") : authErrorKey(e) === "errNetwork" ? t("errNetwork") : err.message;
		this.draw();
	}

	private async pay(pkg: TokenPackage, method: PayMethod): Promise<void> {
		const s = this.plugin.data.session;
		if (!s) return;
		try {
			const co = await this.plugin.backend().checkout(s.token, pkg.id, method);
			window.open(co.url);
			new Notice(t(method === "stars" ? "payOpenedStars" : "payOpened"), 10000);
			this.close();
		} catch (e) {
			this.fail(e);
		}
	}

	private async linkTelegram(): Promise<void> {
		const s = this.plugin.data.session;
		if (!s) return;
		try {
			const l = await this.plugin.backend().telegramLink(s.token);
			if (l.deepLink) window.open(l.deepLink);
		} catch (e) {
			this.fail(e);
		}
	}

	private draw(): void {
		const el = this.contentEl;
		el.empty();
		el.addClass("kora-auth");
		el.createEl("p", { cls: "kora-muted", text: t("buyIntro") });
		if (this.error) el.createEl("p", { cls: "kora-error", text: this.error });
		if (this.loading) el.createEl("p", { cls: "kora-muted", text: t("loading") });
		for (const p of this.packages) {
			const row = new Setting(el).setName(formatTokens(p.tokens)).setDesc(`${p.priceRub} ₽ · $${p.priceUsd} · ${p.priceStars} ⭐`);
			if (this.methods.card) row.addButton((b) => b.setButtonText(t("payCard")).setCta().onClick(() => void this.pay(p, "card")));
			if (this.methods.stars) row.addButton((b) => b.setButtonText(t("payStars")).onClick(() => void this.pay(p, "stars")));
		}
		if (this.methods.stars) {
			new Setting(el)
				.setName(t("linkTelegram"))
				.setDesc(t("linkTelegramHint"))
				.addButton((b) => b.setButtonText(t("linkTelegram")).onClick(() => void this.linkTelegram()));
		}
		const foot = el.createEl("p", { cls: "kora-muted" });
		foot.createEl("a", { text: t("privacy"), href: PRIVACY_URL });
		foot.appendText(" · ");
		foot.createEl("a", { text: t("terms"), href: TERMS_URL });
	}
}
