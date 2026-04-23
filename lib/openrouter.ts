import { createOpenAI } from "@ai-sdk/openai";
import type { ModelOption } from "./types";

/**
 * Fallback chain used by `openrouter` below. When the user picks a model
 * and OpenRouter's upstream provider fails (rate limit, 5xx, "Provider
 * returned error"), OpenRouter will automatically try these in order via
 * the `models` field in the request body.
 */
const FALLBACK_CHAIN: string[] = [
  "meta-llama/llama-3.3-70b-instruct:free",
  "deepseek/deepseek-chat-v3-0324:free",
  "deepseek/deepseek-r1:free",
  "meta-llama/llama-3.1-8b-instruct:free",
];

/**
 * OpenRouter exposes an OpenAI-compatible API. We reuse the official
 * @ai-sdk/openai provider and point it at OpenRouter's base URL.
 *
 * The custom `fetch` intercepts the outgoing chat-completions request and
 * injects a `models` fallback list. OpenRouter routes transparently — so
 * if the primary model's provider errors, the call still succeeds.
 *
 * Docs: https://openrouter.ai/docs/model-routing
 */
export const openrouter = createOpenAI({
  baseURL: "https://openrouter.ai/api/v1",
  apiKey: process.env.OPENROUTER_API_KEY ?? "",
  headers: {
    "HTTP-Referer": process.env.OPENROUTER_SITE_URL ?? "http://localhost:3000",
    "X-Title": process.env.OPENROUTER_APP_NAME ?? "Wishit!",
  },
  compatibility: "compatible",
  fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : (input as Request).url;

    // Only patch chat-completion calls with a JSON body.
    if (
      url.includes("/chat/completions") &&
      init?.body &&
      typeof init.body === "string"
    ) {
      try {
        const body = JSON.parse(init.body);
        const primary = typeof body.model === "string" ? body.model : null;
        if (primary) {
          // OpenRouter hard-caps the `models` array at 3 entries.
          const chain = [
            primary,
            ...FALLBACK_CHAIN.filter((m) => m !== primary),
          ].slice(0, 3);
          body.models = chain;
          // "fallback" route: if the first model's provider errors,
          // OpenRouter will try the next entry in `models` automatically.
          body.route = "fallback";
        }
        return fetch(input, { ...init, body: JSON.stringify(body) });
      } catch {
        /* fall through */
      }
    }
    return fetch(input, init);
  }) as typeof fetch,
});

/**
 * Default model — a strong general-purpose FREE model on OpenRouter.
 * Llama 3.3 70B Instruct is multilingual (handles Thai well), strong at code,
 * summarization, and general chat — a good all-rounder for this app.
 * Set DEFAULT_MODEL in .env.local to override.
 */
export const DEFAULT_MODEL =
  process.env.DEFAULT_MODEL || "meta-llama/llama-3.3-70b-instruct:free";

/**
 * Priority list used to sort the free-model dropdown. Earlier entries win.
 * Substring matching on the model id — case-insensitive — so newer variants
 * (e.g. `deepseek-chat-v3.1`) are still caught by the `deepseek/deepseek-chat-v3`
 * prefix without code changes.
 */
export const MODEL_PRIORITY: string[] = [
  "deepseek/deepseek-chat-v3",          // strongest free general-purpose
  "deepseek/deepseek-r1",               // strong reasoning
  "meta-llama/llama-3.3-70b",           // 🟢 our default — great all-rounder
  "nousresearch/hermes-3",              // 405B capable
  "nous-research/hermes-3",
  "meta-llama/llama-3.1-405b",
  "minimax",                            // MiniMax M2.5 etc
  "qwen/qwen-2.5-72b",
  "nvidia/nemotron",                    // Nemotron Super / Nano
  "google/gemini-2.0-flash",
  "meta-llama/llama-3.1-70b",
  "google/gemma-3-27b",
  "meta-llama/llama-3.3",
  "meta-llama/llama-3.1",
  "meta-llama",
  "google/gemma",
];

export function modelPriority(id: string): number {
  const lower = id.toLowerCase();
  for (let i = 0; i < MODEL_PRIORITY.length; i++) {
    if (lower.includes(MODEL_PRIORITY[i])) return i;
  }
  return MODEL_PRIORITY.length;
}

/**
 * Curated list (used as offline fallback). Ordered by the same priority —
 * top item is the recommended default.
 */
export const CURATED_MODELS: ModelOption[] = [
  {
    id: "meta-llama/llama-3.3-70b-instruct:free",
    label: "Meta: Llama 3.3 70B Instruct  (free · recommended)",
    free: true,
  },
  {
    id: "deepseek/deepseek-chat-v3-0324:free",
    label: "DeepSeek Chat v3  (free)",
    free: true,
  },
  {
    id: "deepseek/deepseek-r1:free",
    label: "DeepSeek R1  (free)",
    free: true,
  },
  {
    id: "nousresearch/hermes-3-llama-3.1-405b:free",
    label: "Nous: Hermes 3 405B  (free)",
    free: true,
  },
  {
    id: "qwen/qwen-2.5-72b-instruct:free",
    label: "Qwen 2.5 72B Instruct  (free)",
    free: true,
  },
  {
    id: "google/gemini-2.0-flash-exp:free",
    label: "Google: Gemini 2.0 Flash  (free)",
    free: true,
  },
  {
    id: "meta-llama/llama-3.1-8b-instruct:free",
    label: "Meta: Llama 3.1 8B Instruct  (free)",
    free: true,
  },
];

export function pickModel(id?: string | null) {
  return openrouter(id || DEFAULT_MODEL);
}
