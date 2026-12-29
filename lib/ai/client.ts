import { google } from "@ai-sdk/google";
import { APICallError, generateObject } from "ai";
import type { z } from "zod";
import type { AiFailure, AiResult } from "./result";

/** The whole call, both tries included, never takes longer than this. */
const TOTAL_MS = 20_000;
/** How long the first model may take before the next one gets the remaining time. */
const FIRST_TRY_MS = 11_000;
/** With less time than this left, another try could not finish. */
const MIN_TRY_MS = 2_000;
/** How long a model is left alone after a failure that asking again at once would not cure. */
const REST_MS = { overloaded: 10_000, slow: 60_000, limit: 30_000, day: 3_600_000 };

const DEFAULT_MODEL = "gemini-3.8-flash";
/** Every model has its own free limit, so a second backup keeps a busy night going. */
const DEFAULT_FALLBACK_MODELS = "gemini-3.5-flash-lite,gemini-3.1-flash-lite";

/**
 * Which models may answer, and in which order.
 * light: easy work, weakest model first, to save the strong ones' free requests for the briefs.
 * strong: only the main model and the first backup. all: the weaker backups too, after those.
 */
export type ModelChoice = "light" | "strong" | "all";

function chooseModels(choice: ModelChoice): string[] {
  const main = process.env.AI_MODEL || DEFAULT_MODEL;
  const backups = (process.env.AI_FALLBACK_MODEL || DEFAULT_FALLBACK_MODELS).split(",");
  const models = [...new Set([main, ...backups].map((model) => model.trim()).filter(Boolean))];
  if (choice === "light") return models.reverse();
  return choice === "strong" ? models.slice(0, 2) : models;
}

/** Until when each model is skipped. Kept per server instance, so it is only a shortcut. */
const restingUntil = new Map<string, number>();

/** A failure of one model. restMs: how long to leave that model alone. */
type ModelFailure = AiFailure & { restMs?: number };

/**
 * Asks the AI for JSON that fits `schema`. Never throws. When a model fails or answers with
 * something invalid, the next one is asked, as long as there is time.
 */
export async function callJSON<T>(
  name: string,
  system: string,
  user: string,
  schema: z.ZodType<T>,
  thinkingLevel: "low" | "medium",
  choice: ModelChoice,
): Promise<AiResult<T>> {
  const started = Date.now();
  const models = chooseModels(choice);
  const restLeft = (model: string) => (restingUntil.get(model) ?? 0) - started;
  const ready = models.filter((model) => restLeft(model) <= 0);

  if (ready.length === 0) {
    const retryAfterMs = Math.min(...models.map(restLeft));
    return retryAfterMs > REST_MS.slow
      ? { ok: false, kind: "failed", error: "The daily AI limit is used up" }
      : { ok: false, kind: "busy", error: "The AI service is overloaded", retryAfterMs };
  }

  const failures: ModelFailure[] = [];
  // With a single model left, an invalid answer still gets its one retry.
  for (const [i, model] of (ready.length === 1 ? [ready[0], ready[0]] : ready).entries()) {
    const timeLeft = TOTAL_MS - (Date.now() - started);
    if (timeLeft < MIN_TRY_MS || (restingUntil.get(model) ?? 0) > Date.now()) break;
    try {
      const { object, usage } = await generateObject({
        model: google(model),
        schema,
        system,
        prompt: user,
        maxRetries: 0,
        abortSignal: AbortSignal.timeout(i === 0 ? Math.min(FIRST_TRY_MS, timeLeft) : timeLeft),
        providerOptions: { google: { thinkingConfig: { thinkingLevel } } },
      });
      return {
        ok: true,
        data: object,
        model,
        ms: Date.now() - started,
        usage: { inputTokens: usage.inputTokens ?? 0, outputTokens: usage.outputTokens ?? 0 },
      };
    } catch (error) {
      const failure = describeFailure(error);
      failures.push(failure);
      console.warn(`AI ${name}: ${model} gave no usable answer (${failure.error})`);
      if (failure.kind === "setup") break; // the other models use the same key
      if (failure.restMs) restingUntil.set(model, Date.now() + failure.restMs);
    }
  }
  const last = failures.at(-1)!;
  if (last.kind === "setup") return { ok: false, kind: "setup", error: last.error };
  // Waiting is worth it when a model was only busy, or when one we skipped is back soon.
  const waits = [
    ...failures.filter(({ kind }) => kind === "busy").map(({ restMs }) => restMs!),
    ...models.map(restLeft).filter((rest) => rest > 0 && rest <= REST_MS.slow),
  ];
  if (waits.length === 0) return { ok: false, kind: "failed", error: last.error };
  return { ok: false, kind: "busy", error: last.error, retryAfterMs: Math.min(...waits) };
}

const isTimeout = (error: unknown) => error instanceof Error && error.name === "TimeoutError";

function describeFailure(error: unknown): ModelFailure {
  if (isTimeout(error)) {
    return { ok: false, kind: "failed", error: "The AI took too long", restMs: REST_MS.slow };
  }
  if (!APICallError.isInstance(error)) {
    const name = error instanceof Error ? error.name : "Unknown error";
    if (name === "AI_LoadAPIKeyError") return { ok: false, kind: "setup", error: "No API key is set" };
    return { ok: false, kind: "failed", error: `Invalid answer (${name})` };
  }

  const body = error.responseBody ?? "";
  switch (error.statusCode) {
    case 429:
      // The daily limit does not come back in time to be worth waiting for.
      if (/PerDay/i.test(body)) {
        const error = "The daily AI limit is used up";
        return { ok: false, kind: "failed", error, restMs: retryDelay(body) ?? REST_MS.day };
      }
      return {
        ok: false,
        kind: "busy",
        error: "Too many AI requests",
        restMs: retryDelay(body) ?? REST_MS.limit,
      };
    case 400:
      if (!/API.?key/i.test(body)) return { ok: false, kind: "failed", error: "Request refused (400)" };
      return { ok: false, kind: "setup", error: "The API key was refused" };
    case 401:
    case 403:
      return { ok: false, kind: "setup", error: "The API key was refused" };
    case 500:
    case 503:
      return {
        ok: false,
        kind: "busy",
        error: "The AI service is overloaded",
        restMs: REST_MS.overloaded,
      };
    default:
      return { ok: false, kind: "failed", error: `AI service error ${error.statusCode ?? ""}`.trim() };
  }
}

/** Google says how long to wait, for example "retryDelay": "17s". */
function retryDelay(body: string): number | undefined {
  const seconds = /"retryDelay":\s*"([\d.]+)s"/.exec(body);
  return seconds ? Math.ceil(Number(seconds[1]) * 1000) : undefined;
}
