/**
 * Upstream AI providers. Both return an OpenAI-style chat completion object.
 * - mock: deterministic, offline; understands the plugin's "KORA_TASK: <task>" marker so the whole
 *   plugin can be tried locally without any API key.
 * - openai: any OpenAI-compatible endpoint (DeepSeek, OpenAI, OpenRouter…), key from UPSTREAM_API_KEY.
 */

const MOCK = {
  plan: () =>
    JSON.stringify({
      title: "Демо-курс (mock)",
      steps: [
        { title: "Интуиция", goal: "понять идею" },
        { title: "Определения", goal: "точные термины" },
        { title: "Пример", goal: "разобрать задачу" },
      ],
    }),
  step: () => "### Шаг (mock)\n\nЭто ответ **mock-провайдера**: теория шага с формулой $E = mc^2$.\n\n- пункт 1\n- пункт 2\n\n**Итог:** mock работает.",
  questions: () =>
    JSON.stringify([
      { type: "single", prompt: "2 + 2 = ?", options: ["3", "4", "5"], correct: [1], explanation: "Сложение." },
      { type: "multiple", prompt: "Чётные числа", options: ["1", "2", "3", "4"], correct: [1, 3] },
      { type: "truefalse", prompt: "Земля вращается вокруг Солнца", answer: true },
      { type: "numeric", prompt: "Сколько будет 7 × 6?", answer: 42, tolerance: 0 },
      { type: "short", prompt: "Столица Франции?", answer: "Париж", accepted: ["Paris"] },
      { type: "open", prompt: "Объясните, зачем нужно интервальное повторение.", answer: "Чтобы закреплять память к моменту забывания." },
    ]),
  grade: () => JSON.stringify({ score: 0.75, feedback: "Mock-оценка: в целом верно, не хватает деталей." }),
};

export function createProvider(config) {
  if (config.provider === "mock") {
    return {
      name: "mock",
      async chat({ model, messages, max_tokens }) {
        const sys = messages.find((m) => m.role === "system")?.content ?? "";
        const task = /KORA_TASK:\s*(\w+)/.exec(String(sys))?.[1] ?? "ask";
        const last = String(messages[messages.length - 1]?.content ?? "");
        let content = MOCK[task] ? MOCK[task]() : `### Ответ (mock)\n\nВы спросили: ${last.slice(0, 200)}`;
        // the mock "obeys" max_tokens roughly (4 chars per token)
        if (max_tokens && content.length > max_tokens * 4 && !MOCK[task]) content = content.slice(0, max_tokens * 4);
        const omitUsage = last.includes("[[no-usage]]");
        return {
          id: "mock-" + Date.now(),
          object: "chat.completion",
          model,
          choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
          ...(omitUsage ? {} : { usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 } }),
        };
      },
    };
  }
  if (config.provider === "openai") {
    if (!config.upstreamApiKey) throw new Error("PROVIDER=openai needs UPSTREAM_API_KEY");
    const base = config.upstreamBaseUrl.replace(/\/+$/, "");
    return {
      name: "openai",
      async chat(body) {
        const res = await fetch(`${base}/chat/completions`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.upstreamApiKey}` },
          body: JSON.stringify({ ...body, stream: false }),
          signal: AbortSignal.timeout(120_000),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          const err = new Error(json?.error?.message || `Upstream HTTP ${res.status}`);
          err.status = 502;
          throw err;
        }
        return json;
      },
    };
  }
  throw new Error(`Unknown PROVIDER=${config.provider}`);
}
