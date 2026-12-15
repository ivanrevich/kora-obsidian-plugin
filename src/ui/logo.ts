import { addIcon } from "obsidian";

/**
 * Kora logo: a white brain with a thick black outline and two tilted capsule eyes.
 * Inline SVG so CSS can animate the parts (blink, bob, "thinking"); see styles.css (.kora-logo).
 */
export const KORA_ICON_ID = "kora-brain";

const FULL = `<svg class="kora-logo" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false"><g class="kora-art"><g transform="translate(6 6) scale(.88)"><g class="kora-halo"><circle cx="83.3" cy="49.4" r="19"/><circle cx="74.4" cy="62.8" r="19"/><circle cx="57.7" cy="70.3" r="19"/><circle cx="38.6" cy="69.4" r="19"/><circle cx="23.1" cy="60.5" r="19"/><circle cx="16.1" cy="46.3" r="19"/><circle cx="19.9" cy="31.4" r="19"/><circle cx="33.3" cy="20.5" r="19"/><circle cx="51.9" cy="17" r="19"/><circle cx="70" cy="22.2" r="19"/><circle cx="81.7" cy="34.2" r="19"/><circle cx="50" cy="44" r="33"/><circle cx="33" cy="84" r="16"/><path d="M56 62 L58 90" stroke-width="24" stroke-linecap="round"/></g><g class="kora-outline"><circle cx="83.3" cy="49.4" r="16"/><circle cx="74.4" cy="62.8" r="16"/><circle cx="57.7" cy="70.3" r="16"/><circle cx="38.6" cy="69.4" r="16"/><circle cx="23.1" cy="60.5" r="16"/><circle cx="16.1" cy="46.3" r="16"/><circle cx="19.9" cy="31.4" r="16"/><circle cx="33.3" cy="20.5" r="16"/><circle cx="51.9" cy="17" r="16"/><circle cx="70" cy="22.2" r="16"/><circle cx="81.7" cy="34.2" r="16"/><circle cx="50" cy="44" r="30"/><circle cx="33" cy="84" r="13"/><path d="M56 62 L58 90" stroke-width="18" stroke-linecap="round"/></g><g class="kora-fill"><circle cx="83.3" cy="49.4" r="12"/><circle cx="74.4" cy="62.8" r="12"/><circle cx="57.7" cy="70.3" r="12"/><circle cx="38.6" cy="69.4" r="12"/><circle cx="23.1" cy="60.5" r="12"/><circle cx="16.1" cy="46.3" r="12"/><circle cx="19.9" cy="31.4" r="12"/><circle cx="33.3" cy="20.5" r="12"/><circle cx="51.9" cy="17" r="12"/><circle cx="70" cy="22.2" r="12"/><circle cx="81.7" cy="34.2" r="12"/><circle cx="50" cy="44" r="26"/><circle cx="33" cy="84" r="9"/><path d="M56 62 L58 90" stroke-width="10" stroke-linecap="round"/></g><g class="kora-folds"><path d="M33 20 Q43 27 34 35 Q27 42 35 49"/><path d="M17 44 Q23 50 15 56"/><path d="M70 55 Q76 62 70 69"/><path d="M49 58 Q56 64 50 71"/></g><g class="kora-eyes"><g transform="translate(58 36) rotate(-33)"><rect class="kora-eye" x="-4.5" y="-11" width="9" height="22" rx="4.5"/></g><g transform="translate(77 26) rotate(-33)"><rect class="kora-eye" x="-4.5" y="-11" width="9" height="22" rx="4.5"/></g></g></g></g></svg>`;

/** Monochrome (currentColor) version for the ribbon; viewBox 0 0 100 100 as addIcon expects. */
const MONO = `<defs><mask id="kora-brain-hole" maskUnits="userSpaceOnUse" x="-20" y="-20" width="140" height="140"><rect x="-20" y="-20" width="140" height="140" fill="#fff"/><g fill="#000" stroke="none"><circle cx="83.3" cy="49.4" r="12"/><circle cx="74.4" cy="62.8" r="12"/><circle cx="57.7" cy="70.3" r="12"/><circle cx="38.6" cy="69.4" r="12"/><circle cx="23.1" cy="60.5" r="12"/><circle cx="16.1" cy="46.3" r="12"/><circle cx="19.9" cy="31.4" r="12"/><circle cx="33.3" cy="20.5" r="12"/><circle cx="51.9" cy="17" r="12"/><circle cx="70" cy="22.2" r="12"/><circle cx="81.7" cy="34.2" r="12"/><circle cx="50" cy="44" r="26"/><circle cx="33" cy="84" r="9"/></g><path d="M56 62 L58 90" stroke="#000" stroke-width="10" stroke-linecap="round" fill="none"/></mask></defs><g transform="translate(3 3) scale(.94)"><g mask="url(#kora-brain-hole)" fill="currentColor" stroke="none"><circle cx="83.3" cy="49.4" r="16"/><circle cx="74.4" cy="62.8" r="16"/><circle cx="57.7" cy="70.3" r="16"/><circle cx="38.6" cy="69.4" r="16"/><circle cx="23.1" cy="60.5" r="16"/><circle cx="16.1" cy="46.3" r="16"/><circle cx="19.9" cy="31.4" r="16"/><circle cx="33.3" cy="20.5" r="16"/><circle cx="51.9" cy="17" r="16"/><circle cx="70" cy="22.2" r="16"/><circle cx="81.7" cy="34.2" r="16"/><circle cx="50" cy="44" r="30"/><circle cx="33" cy="84" r="13"/></g><path d="M56 62 L58 90" stroke="currentColor" stroke-width="18" stroke-linecap="round" fill="none" mask="url(#kora-brain-hole)"/><g fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"><path d="M33 20 Q43 27 34 35 Q27 42 35 49"/><path d="M17 44 Q23 50 15 56"/><path d="M70 55 Q76 62 70 69"/><path d="M49 58 Q56 64 50 71"/></g><g fill="currentColor" stroke="none"><g transform="translate(58 36) rotate(-33)"><rect  x="-4.5" y="-11" width="9" height="22" rx="4.5"/></g><g transform="translate(77 26) rotate(-33)"><rect  x="-4.5" y="-11" width="9" height="22" rx="4.5"/></g></g></g>`;

export function registerKoraIcon(): void {
	addIcon(KORA_ICON_ID, MONO);
}

/** Create the animated logo inside `parent`. `thinking` switches on the "waiting for the AI" animation. */
export function createKoraLogo(parent: HTMLElement, opts: { size?: number; thinking?: boolean; cls?: string } = {}): SVGElement {
	const wrap = parent.createSpan({ cls: `kora-logo-wrap ${opts.cls ?? ""}`.trim() });
	const size = opts.size ?? 20;
	wrap.style.setProperty("--kora-logo-size", `${size}px`);
	const doc = new DOMParser().parseFromString(FULL, "image/svg+xml");
	const svg = document.importNode(doc.documentElement, true) as unknown as SVGElement;
	svg.classList.toggle("is-thinking", !!opts.thinking);
	wrap.appendChild(svg);
	return svg;
}
