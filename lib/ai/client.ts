import { google } from "@ai-sdk/google";
import { APICallError, generateObject } from "ai";
import type { z } from "zod";
import type { AiFailure, AiResult } from "./result";

/** The whole call, both tries included, never takes longer than this. */
const TOTAL_MS = 20_000;
/** How long the main model may take before the backup model gets the remaining time. */
const FIRST_TRY_MS = 11_000;
/** After the main model fails, go straight to the backup for this long instead of waiting again. */
const REST_MS = 60_000;

const DEFAULT_MODEL = "gemini-3.8-flash";
const DEFAULT_FALLBACK_MODEL = "gemini-3.5-flash-lite";

/** Until when each model is skipped. Kept per server instance, so it is only a shortcut. */
const restingUntil = new Map<string, number>();

/**
 * Asks the AI for JSON that fits `schema`. Never throws. A failed or invalid first answer gets one
 * more try, on the backup model.
 */
export async function callJSON<T>(
  name: string,
  system: string,
  user: string,
  schema: z.ZodType<T>,
  thinkingLevel: "low" | "medium",
): Promise<AiResult<T>> {
  const started = Date.now();
  const main = process.env.AI_MODEL || DEFAULT_MODEL;
  const backup = process.env.AI_FALLBACK_MODEL || DEFAULT_FALLBACK_MODEL;
  const mainRests = (restingUntil.get(main) ?? 0) > started;
  const tries = [mainRests ? backup : main, backup];

  let failure: AiFailure = { ok: false, kind: "failed", error: "No answer" };
  for (const [i, model] of tries.entries()) {
    const timeLeft = TOTAL_MS - (Date.now() - started);
    const limit = i === 0 ? Math.min(FIRST_TRY_MS, timeLeft) : timeLeft;
    try {
      const { object, usage } = await generateObject({
        model: google(model),
        schema,
        system,
        prompt: user,
        maxRetries: 0,
        abortSignal: AbortSignal.timeout(limit),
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
      failure = describeFailure(error);
      console.warn(`AI ${name}: ${model} gave no usable answer (${failure.error})`);
      if (failure.kind === "setup") break; // the backup uses the same key
      if (failure.kind === "busy" && tries[i + 1] === model) break; // asking again at once only uses up the limit
      if (model !== backup && isOverloaded(error)) restingUntil.set(model, Date.now() + REST_MS);
    }
  }
  return failure;
}

const isTimeout = (error: unknown) => error instanceof Error && error.name === "TimeoutError";

function isOverloaded(error: unknown): boolean {
  if (isTimeout(error)) return true;
  return APICallError.isInstance(error) && [429, 500, 503].includes(error.statusCode ?? 0);
}

function describeFailure(error: unknown): AiFailure {
  if (isTimeout(error)) return { ok: false, kind: "failed", error: "The AI took too long" };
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
        return { ok: false, kind: "failed", error: "The daily AI limit is used up" };
      }
      return { ok: false, kind: "busy", error: "Too many AI requests", retryAfterMs: retryDelay(body) };
    case 400:
      if (!/API.?key/i.test(body)) return { ok: false, kind: "failed", error: "Request refused (400)" };
      return { ok: false, kind: "setup", error: "The API key was refused" };
    case 401:
    case 403:
      return { ok: false, kind: "setup", error: "The API key was refused" };
    case 503:
      return { ok: false, kind: "busy", error: "The AI service is overloaded" };
    default:
      return { ok: false, kind: "failed", error: `AI service error ${error.statusCode ?? ""}`.trim() };
  }
}

/** Google says how long to wait, for example "retryDelay": "17s". */
function retryDelay(body: string): number | undefined {
  const seconds = /"retryDelay":\s*"([\d.]+)s"/.exec(body);
  return seconds ? Math.ceil(Number(seconds[1]) * 1000) : undefined;
}
