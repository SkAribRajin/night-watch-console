import { useNightStore, type AiHealth, type CaseAiStatus } from "../store";
import type { Night } from "../types";
import type { AiResult } from "./result";

/* How the browser talks to the app's AI routes: one shared queue for waiting, and one status. */

const MAX_WAITS = 6;
const DEFAULT_WAIT_MS = 15_000;
const MAX_WAIT_MS = 60_000;
/** A little longer than the server's own limit, so that the server answers first. */
const REQUEST_LIMIT_MS = 28_000;
const SLOW_MS = 10_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Shared by all workers: when one is told to wait, they all do. */
let pausedUntil = 0;

/** Another night was loaded, so answers about this one are no longer wanted. */
export const isReplaced = (night: Night) => () => useNightStore.getState().night !== night;

/** Calls one AI route. When the AI is busy, waits as long as it asks and tries again. */
export async function ask<T>(
  url: string,
  body: unknown,
  isStopped: () => boolean,
  maxWaits = MAX_WAITS,
): Promise<AiResult<T>> {
  for (let waits = 0; ; waits++) {
    while (pausedUntil > Date.now() && !isStopped()) {
      await sleep(Math.min(1000, pausedUntil - Date.now()));
    }
    if (isStopped()) return { ok: false, kind: "failed", error: "Stopped" };

    const result = await post<T>(url, body);
    if (result.ok) {
      setHealth(result.ms > SLOW_MS ? "slow" : "working");
      return result;
    }
    if (result.kind !== "busy" || waits === maxWaits) {
      setHealth("unavailable");
      return result;
    }
    setHealth("slow");
    const wait = Math.min(result.retryAfterMs ?? DEFAULT_WAIT_MS, MAX_WAIT_MS);
    pausedUntil = Math.max(pausedUntil, Date.now() + wait);
  }
}

export async function post<T>(url: string, body: unknown): Promise<AiResult<T>> {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_LIMIT_MS),
    });
    return (await response.json()) as AiResult<T>;
  } catch {
    return { ok: false, kind: "failed", error: "The server could not be reached" };
  }
}

export function setStatus(key: string, status: CaseAiStatus | undefined): void {
  useNightStore.setState(({ aiStatus }) => ({ aiStatus: { ...aiStatus, [key]: status } }));
}

function setHealth(aiHealth: AiHealth): void {
  useNightStore.setState({ aiHealth });
}
