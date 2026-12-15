/**
 * Spaced repetition, Kora style: intervals grow 1 -> 2 -> 4 -> 8 ... days
 * on "good", faster on "easy", slower on "hard", and reset on "again".
 */

export type Grade = "again" | "hard" | "good" | "easy";

export interface Card {
	id: string;
	notePath: string;
	front: string;
	back: string;
	createdAt: number;
	dueAt: number;
	/** current interval in days (0 = learning) */
	intervalDays: number;
	reps: number;
	lapses: number;
	lastReviewedAt?: number;
}

export const DAY = 24 * 60 * 60 * 1000;
const RELEARN_DELAY = 10 * 60 * 1000;
const MAX_INTERVAL = 365;

export function newCard(notePath: string, front: string, back: string, now: number, id?: string): Card {
	return {
		id: id ?? `${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
		notePath,
		front,
		back,
		createdAt: now,
		dueAt: now,
		intervalDays: 0,
		reps: 0,
		lapses: 0,
	};
}

export function review(card: Card, grade: Grade, now: number): Card {
	const next: Card = { ...card, reps: card.reps + 1, lastReviewedAt: now };
	const cur = card.intervalDays;
	let interval: number;
	switch (grade) {
		case "again":
			next.lapses = card.lapses + 1;
			next.intervalDays = 0;
			next.dueAt = now + RELEARN_DELAY;
			return next;
		case "hard":
			interval = cur < 1 ? 1 : Math.max(cur + 1, Math.round(cur * 1.2));
			break;
		case "good":
			interval = cur < 1 ? 1 : cur * 2;
			break;
		case "easy":
			interval = cur < 1 ? 3 : cur * 3;
			break;
	}
	interval = Math.min(MAX_INTERVAL, interval);
	next.intervalDays = interval;
	next.dueAt = now + interval * DAY;
	return next;
}

export function dueCards(cards: Card[], now: number, notePath?: string): Card[] {
	return cards
		.filter((c) => c.dueAt <= now && (!notePath || c.notePath === notePath))
		.sort((a, b) => a.dueAt - b.dueAt);
}

/** Human readable "in 2 d" style label for the next due date. */
export function describeInterval(card: Card, now: number): string {
	const ms = card.dueAt - now;
	if (ms <= 0) return "now";
	if (ms < 60 * 60 * 1000) return `${Math.round(ms / 60000)} min`;
	if (ms < DAY) return `${Math.round(ms / 3600000)} h`;
	return `${Math.round(ms / DAY)} d`;
}
