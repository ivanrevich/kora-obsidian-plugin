import type { QuestionType } from "./core/questions";
import type { Card } from "./core/srs";
import type { StudyPlan } from "./core/plan";

export type AccessMode = "kora" | "own";
export type Provider = "openai" | "anthropic" | "gemini";

export interface KoraSettings {
	mode: AccessMode;
	/** Kora backend. Default is a locally running backend (see backend/). */
	backendUrl: string;
	/** optional model id on the Kora backend (empty = server default) */
	koraModel: string;
	provider: Provider;
	baseUrl: string;
	apiKey: string;
	model: string;
	/** language of generated content; "auto" = language of the note */
	language: string;
	uiLanguage: "auto" | "en" | "ru";
	planSteps: number;
	questionCount: number;
	questionTypes: QuestionType[];
	maxOutputTokens: number;
	autoAddCards: boolean;
	/** "Guess first": ask a prediction question before each theory step */
	guessFirst: boolean;
}

export const DEFAULT_SETTINGS: KoraSettings = {
	mode: "kora",
	backendUrl: "https://api.koramind.space",
	koraModel: "",
	provider: "openai",
	baseUrl: "https://api.openai.com/v1",
	apiKey: "",
	model: "gpt-4o-mini",
	language: "auto",
	uiLanguage: "auto",
	planSteps: 5,
	questionCount: 4,
	questionTypes: ["single", "multiple", "truefalse", "numeric", "short", "open"],
	maxOutputTokens: 1200,
	autoAddCards: false,
	guessFirst: true,
};

export const PROVIDER_PRESETS: { id: string; label: string; provider: Provider; baseUrl: string; model: string }[] = [
	{ id: "openai", label: "OpenAI", provider: "openai", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
	{ id: "deepseek", label: "DeepSeek", provider: "openai", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat" },
	{ id: "openrouter", label: "OpenRouter", provider: "openai", baseUrl: "https://openrouter.ai/api/v1", model: "openai/gpt-4o-mini" },
	{ id: "groq", label: "Groq", provider: "openai", baseUrl: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile" },
	{ id: "ollama", label: "Ollama (local)", provider: "openai", baseUrl: "http://localhost:11434/v1", model: "llama3.1" },
	{ id: "anthropic", label: "Anthropic", provider: "anthropic", baseUrl: "https://api.anthropic.com", model: "claude-3-5-haiku-latest" },
	{ id: "gemini", label: "Google Gemini", provider: "gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta", model: "gemini-2.0-flash" },
];

export interface NoteProgress {
	answered: number;
	/** sum of scores (0..1 per question) */
	scoreSum: number;
	lastStudied: number;
}

export interface UsageTally {
	inputTokens: number;
	outputTokens: number;
	calls: number;
	estimatedCalls: number;
}

export interface KoraData {
	settings: KoraSettings;
	installationId: string;
	session?: { token: string; email: string; balance?: number };
	plans: Record<string, StudyPlan>;
	cards: Card[];
	progress: Record<string, NoteProgress>;
	/** local usage with your own key, per model */
	usage: Record<string, UsageTally>;
}

export function defaultData(): KoraData {
	return { settings: { ...DEFAULT_SETTINGS }, installationId: "", plans: {}, cards: [], progress: {}, usage: {} };
}
