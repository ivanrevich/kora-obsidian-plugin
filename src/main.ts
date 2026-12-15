import { MarkdownView, Notice, Platform, Plugin, requestUrl, type TAbstractFile, Menu } from "obsidian";
import type { EditorView } from "@codemirror/view";
import { boxExtension, setBoxOpen, type BoxHost } from "./ui/editorExtension";
import { KoraBox } from "./ui/box";
import { BuyModal } from "./ui/buyModal";
import { AuthModal } from "./ui/authModal";
import { KoraSettingTab } from "./ui/settingsTab";
import { defaultData, DEFAULT_SETTINGS, type KoraData, type KoraSettings } from "./settings";
import { getDeviceInfo } from "./device";
import { BACKEND_URL, RELAY_URL, KoraBackend, type DeviceInfo } from "./api/backend";
import { AnthropicClient, GeminiClient, KoraClient, OpenAICompatibleClient, type ChatOptions, type ChatResult, type LlmClient } from "./llm/providers";
import { describeError, HttpError, withFallback, withRoutes, withTimeout, type HttpFn } from "./llm/http";
import { formatTokens, type ChatMessage } from "./core/tokens";
import { dueCards } from "./core/srs";
import { setLanguage, t } from "./i18n";
import { KORA_ICON_ID, registerKoraIcon } from "./ui/logo";

/** Obsidian's requestUrl bypasses CORS, so any provider endpoint works. */
const requestUrlHttp: HttpFn = async (req) => {
	const res = await requestUrl({ url: req.url, method: req.method, headers: req.headers, body: req.body, throw: false });
	let json: unknown = undefined;
	try {
		json = res.json;
	} catch {
		json = undefined;
	}
	return { status: res.status, json, text: res.text };
};

/** Fallback transport: the renderer's own fetch (needs CORS, which the Kora server allows for app://obsidian.md). */
const fetchHttp: HttpFn = async (req) => {
	// deliberate fallback when requestUrl cannot reach the server
	const res = await window.fetch(req.url, { method: req.method, headers: req.headers, body: req.body });
	const text = await res.text();
	let json: unknown = undefined;
	try {
		json = JSON.parse(text);
	} catch {
		json = undefined;
	}
	return { status: res.status, json, text };
};

/** requestUrl first; if it cannot get any response, try fetch; if both fail the error carries both raw messages. */
const longAiRequest = (req: { url: string }) => req.url.endsWith("/v1/chat/completions");
const directHttp: HttpFn = withFallback(withTimeout(requestUrlHttp, 12_000, longAiRequest), withTimeout(fetchHttp, 12_000, longAiRequest));
/** api.koramind.space first; if there is no network path to it, the same request goes through the Cloudflare relay (remembered for the session). */
const routedHttp = withRoutes(directHttp, BACKEND_URL, [RELAY_URL]);
const obsidianHttp: HttpFn = routedHttp;

export default class KoraPlugin extends Plugin {
	data: KoraData = defaultData();
	device: DeviceInfo = { installationId: "", deviceHash: "" };
	private boxes = new WeakMap<EditorView, KoraBox>();
	private statusEl?: HTMLElement;
	private boxState?: ReturnType<typeof boxExtension>["field"];

	get cfg(): KoraSettings {
		return this.data.settings;
	}

	async onload(): Promise<void> {
		const loaded = ((await this.loadData()) ?? {}) as Partial<KoraData>;
		this.data = { ...defaultData(), ...loaded, settings: { ...DEFAULT_SETTINGS, ...(loaded.settings ?? {}) } };
		// the server address is no longer a setting: drop any old saved value (older versions saved http://localhost:8787 here)
		const hadBackendUrl = "backendUrl" in (this.data.settings as object);
		delete (this.data.settings as unknown as Record<string, unknown>).backendUrl;
		setLanguage(this.cfg.uiLanguage);
		this.device = await getDeviceInfo(this.data.installationId);
		if (this.data.installationId !== this.device.installationId || hadBackendUrl) {
			this.data.installationId = this.device.installationId;
			await this.save();
		}

		const host: BoxHost = {
			mount: (view) => this.boxFor(view).dom,
			unmount: () => undefined,
		};
		const ext = boxExtension(host);
		this.boxState = ext.field;
		this.registerEditorExtension(ext.extension);

		registerKoraIcon();
		this.addRibbonIcon(KORA_ICON_ID, t("cmdToggle"), () => this.toggleBox());
		this.addCommand({ id: "toggle-box", name: t("cmdToggle"), editorCallback: () => this.toggleBox() });
		this.addCommand({
			id: "generate-questions",
			name: t("cmdQuestions"),
			editorCallback: () => void this.toggleBox(true)?.runQuestions(),
		});
		this.addCommand({ id: "review-cards", name: t("cmdReview"), editorCallback: () => this.toggleBox(true)?.openReview() });
		this.addCommand({ id: "explain-selection", name: t("cmdExplain"), editorCallback: () => void this.toggleBox(true)?.runExplain() });
		this.addCommand({ id: "ask-own-question", name: t("cmdQgen"), editorCallback: () => void this.toggleBox(true)?.runQgen() });
		this.addCommand({ id: "sign-in", name: t("cmdSignIn"), callback: () => this.openAuth() });

		this.addSettingTab(new KoraSettingTab(this.app, this));
		this.statusEl = this.addStatusBarItem();
		this.statusEl.addClass("kora-status");
		this.statusEl.setAttr("aria-label", t("cmdToggle"));
		this.statusEl.onclick = () => {
			if (this.cfg.mode === "kora" && !this.data.session) this.openAuth();
			else if (!this.toggleBox(true)) new Notice(t("openNoteFirst"));
		};
		this.refreshStatus();

		// keep plans / progress / cards attached to notes when they are renamed or deleted
		this.registerEvent(this.app.vault.on("rename", (file, oldPath) => this.onRename(file, oldPath)));
		this.registerEvent(
			this.app.vault.on("delete", (file) => {
				delete this.data.plans[file.path];
				delete this.data.progress[file.path];
				void this.save();
			}),
		);
		this.registerInterval(window.setInterval(() => this.refreshStatus(), 60_000));

		// show the panel under notes without having to find the command first
		this.app.workspace.onLayoutReady(() => this.autoOpenBox());
		this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.autoOpenBox()));
		this.registerEvent(
			this.app.workspace.on("file-open", () => {
				const v = this.activeEditorView();
				if (v) this.dismissed.delete(v);
				this.autoOpenBox();
			}),
		);
		this.registerEvent(
			this.app.workspace.on("editor-menu", (menu: Menu, editor) => {
				menu.addItem((item) => {
					item.setTitle(t("cmdCallKora"))
						.setIcon(KORA_ICON_ID)
						.onClick(() => {
							const view = this.activeEditorView();
							if (view) {
								this.toggleBox(true);
								this.boxFor(view).focus();
							}
						});
				});
			}),
		);
		this.registerEvent(
			this.app.workspace.on("file-menu", (menu: Menu, file) => {
				if (file instanceof TAbstractFile && "extension" in file && (file as any).extension === "md") {
					menu.addItem((item) => {
						item.setTitle(t("cmdCallKora"))
							.setIcon(KORA_ICON_ID)
							.onClick(() => {
								void this.app.workspace.getLeaf().openFile(file as any).then(() => {
									window.setTimeout(() => this.toggleBox(true), 300);
								});
							});
					});
				}
			}),
		);

	onunload(): void {
		/* editor extensions, commands and events are cleaned up by Obsidian */
	}

	async save(): Promise<void> {
		await this.saveData(this.data);
	}

	// ---------- box

	private boxFor(view: EditorView): KoraBox {
		let box = this.boxes.get(view);
		if (!box) {
			box = new KoraBox(this, view);
			this.boxes.set(view, box);
		}
		return box;
	}

	/** editors where the user closed the panel with × (do not reopen automatically until another note is opened) */
	dismissed = new WeakSet<EditorView>();

	/** Open the panel under the note in the active editor (setting "Show the Kora panel under notes"). */
	autoOpenBox(attempt = 0): void {
		if (!this.cfg.autoOpenBox) return;
		const view = this.activeEditorView();
		if (!view) {
			if (attempt < 5) window.setTimeout(() => this.autoOpenBox(attempt + 1), 200);
			return;
		}
		if (this.dismissed.has(view)) return;
		const isOpen = this.boxState ? (view.state.field(this.boxState, false)?.open ?? false) : false;
		if (isOpen) return;
		view.dispatch({ effects: setBoxOpen.of(true) });
		this.boxFor(view).render();
	}

	private activeEditorView(): EditorView | null {
		const mv = this.app.workspace.getActiveViewOfType(MarkdownView);
		return ((mv?.editor as unknown as { cm?: EditorView } | undefined)?.cm) ?? null;
	}

	/** Toggle (or force open/close) the box in the active editor and return its controller. */
	toggleBox(force?: boolean): KoraBox | null {
		const view = this.activeEditorView();
		if (!view) return null;
		const box = this.boxFor(view);
		const isOpen = this.boxState ? (view.state.field(this.boxState, false)?.open ?? false) : box.dom.isConnected;
		const open = force ?? !isOpen;
		if (open) this.dismissed.delete(view);
		else this.dismissed.add(view);
		view.dispatch({ effects: setBoxOpen.of(open) });
		if (open) {
			box.render();
			box.reveal();
			box.focus();
		}
		return box;
	}

	// ---------- AI

	private client(): LlmClient {
		const s = this.cfg;
		if (s.mode === "kora") {
			if (!this.data.session) throw Object.assign(new Error(t("notSignedIn")), { koraAction: "signin" });
			return new KoraClient(obsidianHttp, {
				backendUrl: BACKEND_URL,
				sessionToken: this.data.session.token,
				deviceId: this.device.installationId,
				model: s.koraModel || undefined,
			});
		}
		if (!s.apiKey && !/localhost|127\.0\.0\.1/.test(s.baseUrl)) throw Object.assign(new Error(t("noKey")), { koraAction: "settings" });
		if (s.provider === "anthropic") return new AnthropicClient(obsidianHttp, { baseUrl: s.baseUrl, apiKey: s.apiKey, model: s.model });
		if (s.provider === "gemini") return new GeminiClient(obsidianHttp, { baseUrl: s.baseUrl, apiKey: s.apiKey, model: s.model });
		return new OpenAICompatibleClient(obsidianHttp, { baseUrl: s.baseUrl, apiKey: s.apiKey, model: s.model });
	}

	async chat(messages: ChatMessage[], opts: ChatOptions): Promise<ChatResult> {
		const res = await this.client().chat(messages, opts);
		if (this.cfg.mode === "kora") {
			if (this.data.session && res.balance !== undefined) this.data.session.balance = res.balance;
		} else {
			const u = (this.data.usage[res.model] ??= { inputTokens: 0, outputTokens: 0, calls: 0, estimatedCalls: 0 });
			u.inputTokens += res.usage.inputTokens;
			u.outputTokens += res.usage.outputTokens;
			u.calls += 1;
			if (res.usage.estimated) u.estimatedCalls += 1;
		}
		await this.save();
		this.refreshStatus();
		return res;
	}

	describeError(e: unknown): { kind: "error"; message: string; action?: "settings" | "signin" | "buy" } {
		const err = e as Error & { koraAction?: "settings" | "signin" | "buy" };
		if (err.koraAction) return { kind: "error", message: err.message, action: err.koraAction };
		if (e instanceof HttpError) {
			if (e.status === 402) return { kind: "error", message: t("outOfTokens"), action: "buy" };
			if (e.status === 401 && this.cfg.mode === "kora") {
				this.data.session = undefined;
				void this.save();
				return { kind: "error", message: t("notSignedIn"), action: "signin" };
			}
			if (e.status === 401 || e.status === 403) return { kind: "error", message: e.message, action: "settings" };
		}
		return { kind: "error", message: err.message || String(e) };
	}

	// ---------- account

	backend(): KoraBackend {
		return new KoraBackend(obsidianHttp, BACKEND_URL, this.device);
	}

	async setSession(token: string, email: string, balance: number): Promise<void> {
		this.data.session = { token, email, balance };
		await this.save();
		this.refreshStatus();
	}

	async signOut(): Promise<void> {
		const s = this.data.session;
		this.data.session = undefined;
		await this.save();
		this.refreshStatus();
		if (s) await this.backend().logout(s.token).catch(() => undefined);
	}

	async refreshAccount(notify: boolean): Promise<void> {
		const s = this.data.session;
		if (!s) return;
		try {
			const acc = await this.backend().account(s.token);
			s.balance = acc.balance;
			await this.save();
			this.refreshStatus();
			if (notify) new Notice(t("balance", { n: formatTokens(acc.balance) }));
		} catch (e) {
			if (e instanceof HttpError && e.status === 401) {
				this.data.session = undefined;
				await this.save();
				this.refreshStatus();
			}
			if (notify) new Notice((e as Error).message);
		}
	}

	/** Connection check shown in the sign-in window: tries both transports against the server and the website. */
	async diagnose(): Promise<string> {
		const probe = async (name: string, http: HttpFn, url: string) => {
			const t0 = Date.now();
			try {
				const r = await withTimeout(http, 15_000)({ url, method: "GET" });
				return `${name} ${url}: HTTP ${r.status} ${r.text.slice(0, 40).replace(/\s+/g, " ")} (${Date.now() - t0} ms)`;
			} catch (e) {
				return `${name} ${url}: FAIL ${describeError(e)}`;
			}
		};
		const lines = await Promise.all([
			probe("requestUrl", requestUrlHttp, BACKEND_URL + "/health"),
			probe("fetch", fetchHttp, BACKEND_URL + "/health"),
			probe("requestUrl", requestUrlHttp, RELAY_URL + "/health"),
			probe("fetch", fetchHttp, RELAY_URL + "/health"),
			probe("requestUrl", requestUrlHttp, "https://koramind.space/"),
			probe("requestUrl", requestUrlHttp, "https://example.com/"),
		]);
		return [`Kora ${this.manifest.version}`, `route in use: ${routedHttp.active()}`, `Platform: ${Platform.isMobile ? "mobile" : "desktop"}${Platform.isWin ? " windows" : Platform.isMacOS ? " mac" : Platform.isLinux ? " linux" : ""}`, ...lines].join("\n");
	}

	openAuth(onDone?: () => void): void {
		const m = new AuthModal(this.app, this);
		if (onDone) m.onClose = () => onDone();
		m.open();
	}

	openBuy(): void {
		if (!this.data.session) {
			this.openAuth(() => {
				if (this.data.session) new BuyModal(this.app, this).open();
			});
			return;
		}
		new BuyModal(this.app, this).open();
	}

	openSettings(): void {
		const setting = (this.app as unknown as { setting?: { open(): void; openTabById(id: string): void } }).setting;
		setting?.open();
		setting?.openTabById(this.manifest.id);
	}

	statusText(): string {
		if (this.cfg.mode === "own") {
			const total = Object.values(this.data.usage).reduce((a, u) => a + u.inputTokens + u.outputTokens, 0);
			return t("usedOwn", { n: formatTokens(total) });
		}
		const s = this.data.session;
		return s ? t("balance", { n: formatTokens(s.balance ?? 0) }) : t("signedOut");
	}

	refreshStatus(): void {
		if (!this.statusEl) return;
		const due = dueCards(this.data.cards, Date.now()).length;
		this.statusEl.setText(`Kora: ${this.statusText()}${due ? " · " + t("due", { n: due }) : ""}`);
	}

	private onRename(file: TAbstractFile, oldPath: string): void {
		const move = <T>(rec: Record<string, T>) => {
			const value = rec[oldPath];
			if (value !== undefined) {
				rec[file.path] = value;
				delete rec[oldPath];
			}
		};
		move(this.data.plans);
		move(this.data.progress);
		for (const c of this.data.cards) if (c.notePath === oldPath) c.notePath = file.path;
		void this.save();
	}
}
