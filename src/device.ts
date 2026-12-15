import { Platform } from "obsidian";
import type { DeviceInfo } from "./api/backend";

const LS_KEY = "kora-learning-installation-id";

function uuid(): string {
	return typeof crypto !== "undefined" && "randomUUID" in crypto
		? crypto.randomUUID()
		: `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}-${Math.random().toString(16).slice(2)}`;
}

async function sha256(text: string): Promise<string> {
	const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
	return Array.from(new Uint8Array(buf))
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("");
}

/**
 * Installation id: a random UUID kept in app-wide localStorage (shared by all
 * vaults of this Obsidian install) and mirrored in plugin data.
 * Device hash (desktop only): sha256 of hostname + OS user + CPU model + platform,
 * so reinstalling the plugin or creating a new vault does not give a new
 * free start. Raw values never leave the device, only the hash.
 */
export async function getDeviceInfo(storedId: string): Promise<DeviceInfo> {
	let id = "";
	try {
		id = window.localStorage.getItem(LS_KEY) ?? "";
	} catch {
		/* storage unavailable */
	}
	if (!id) id = storedId || uuid();
	try {
		window.localStorage.setItem(LS_KEY, id);
	} catch {
		/* ignore */
	}
	let deviceHash = "";
	if (Platform.isDesktopApp) {
		try {
			const req = (window as unknown as { require?: (m: string) => unknown }).require;
			const os = req?.("os") as
				| { hostname(): string; userInfo(): { username: string }; cpus(): { model: string }[]; platform(): string; arch(): string }
				| undefined;
			if (os) {
				deviceHash = await sha256(["kora", os.hostname(), os.userInfo().username, os.cpus()[0]?.model ?? "", os.platform(), os.arch()].join("|"));
			}
		} catch {
			deviceHash = "";
		}
	}
	return { installationId: id, deviceHash };
}
