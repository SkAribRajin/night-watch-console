import { buildQueue } from "../cases";
import { caseKey, memoRisks, useNightStore, type AiHealth, type CaseAi, type CaseAiStatus } from "../store";
import type { Brief, MemoReading, Night } from "../types";
import { verifyBrief, type Issue } from "../verify";
import { currentAnswers, fingerprint, type BriefInput, type Review } from "./input";
import type { AiResult, AiSuccess } from "./result";

/*
 * Reads every case in the background, a few at a time.
 * Everything sent is masked, and answers are saved as they come back, still masked, with a
 * fingerprint of their input, so nothing is asked twice.
 */

const CASES_AT_ONCE = 3;
const MAX_WAITS = 6;
/** How often a brief waits for the stronger models before any model may write it. */
const STRONG_WAITS = 2;
const DEFAULT_WAIT_MS = 15_000;
const MAX_WAIT_MS = 60_000;
/** A little longer than the server's own limit, so that the server answers first. */
const REQUEST_LIMIT_MS = 28_000;
const SLOW_MS = 10_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Shared by all workers: when one is told to wait, they all do. */
let pausedUntil = 0;

/**
 * Reads all memos first, because they decide who to call first, and then writes the briefs in
 * queue order. Returns a function that stops the work.
 */
export function startPrefetch(night: Night): () => void {
  let stopped = false;
  const isStopped = () => stopped;
  const caseIds = night.held.map(({ case_id }) => case_id);
  for (const caseId of caseIds) prepare(night, caseId);

  const run = async () => {
    await forEachCase(caseIds, isStopped, (caseId) => readMemo(night, caseId, isStopped));
    const order = buildQueue(night, {}, memoRisks(night, useNightStore.getState().ai));
    const ordered = order.map(({ caseId }) => caseId);
    await forEachCase(ordered, isStopped, (caseId) => writeBrief(night, caseId, isStopped));
  };
  // Starting a moment later lets React's development double-mount cancel the first start for free.
  const timer = setTimeout(() => void run(), 0);

  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

/** Runs a job for every case, a few at a time. */
async function forEachCase(
  caseIds: string[],
  isStopped: () => boolean,
  job: (caseId: string) => Promise<void>,
): Promise<void> {
  const waiting = [...caseIds];
  const worker = async () => {
    while (waiting.length > 0 && !isStopped()) await job(waiting.shift()!);
  };
  await Promise.all(Array.from({ length: CASES_AT_ONCE }, worker));
}

/** Tries one case again, after a failure. */
export async function retryCase(night: Night, caseId: string): Promise<void> {
  const goOn = () => false;
  setStatus(caseKey(night, caseId), "working");
  await readMemo(night, caseId, goOn);
  await writeBrief(night, caseId, goOn);
}

/** Drops answers that belong to a different input, and marks the case unless it is already done. */
function prepare(night: Night, caseId: string): void {
  const key = caseKey(night, caseId);
  const { memo, brief } = finalAnswers(night, caseId);
  update(key, () => ({ memo, brief }));
  setStatus(key, brief ? undefined : "working");
}

/** Saved answers worth keeping. A brief written without the memo reading is not final. */
function finalAnswers(night: Night, caseId: string) {
  const saved = useNightStore.getState().ai[caseKey(night, caseId)];
  const { text, memo, input, brief } = currentAnswers(night, caseId, saved);
  return { text, memo, input, brief: memo || !text ? brief : undefined };
}

async function readMemo(night: Night, caseId: string, isStopped: () => boolean): Promise<void> {
  const { text, memo: known } = finalAnswers(night, caseId);
  if (!text || known) return;
  const result = await ask<MemoReading>("/api/memo", { memo: text }, isStopped);
  if (!result.ok) return; // the brief still gets the memo itself
  const memo = { ...result, input: fingerprint(text) };
  update(caseKey(night, caseId), (saved) => ({ ...saved, memo }));
}

async function writeBrief(night: Night, caseId: string, isStopped: () => boolean): Promise<void> {
  const key = caseKey(night, caseId);
  const { input, brief } = finalAnswers(night, caseId);
  if (brief) return;
  if (!input) return;
  const result = await askBrief(input, isStopped);
  if (result.ok) {
    const checked = await reviewOnce(result, input);
    update(key, (saved) => ({ ...saved, brief: { ...checked, input: fingerprint(input) } }));
  }
  if (!isStopped()) setStatus(key, result.ok ? undefined : "failed");
}

/** A brief is hard work: weaker models only write it when the stronger ones cannot. */
async function askBrief(input: BriefInput, isStopped: () => boolean): Promise<AiResult<Brief>> {
  const result = await ask<Brief>("/api/brief", { input }, isStopped, STRONG_WAITS);
  if (result.ok || result.kind === "setup" || isStopped()) return result;
  return ask<Brief>("/api/brief", { input, any_model: true }, isStopped);
}

/** Sends a brief with unsupported claims back once, and keeps the better of the two answers. */
async function reviewOnce(
  first: AiSuccess<Brief>,
  input: BriefInput,
): Promise<AiSuccess<Brief> & { review?: Review }> {
  const { issues } = verifyBrief(first.data, input);
  if (issues.length === 0) return first;
  const problems = issues.map(({ where, text, problem }) =>
    text ? `${where}: "${text}": ${problem}` : problem,
  );
  const review = { your_brief: first.data, problems };
  const second = await post<Brief>("/api/brief", { input, review, any_model: true });
  if (!second.ok) return first;
  const better = isImproved(first.data, issues, second.data, input) ? second : first;
  return {
    ...better,
    review,
    ms: first.ms + second.ms,
    usage: {
      inputTokens: first.usage.inputTokens + second.usage.inputTokens,
      outputTokens: first.usage.outputTokens + second.usage.outputTokens,
    },
  };
}

/** Fewer problems, and the same verdict unless the verdict itself was one of them. */
export function isImproved(first: Brief, issues: Issue[], second: Brief, input: BriefInput): boolean {
  const sameVerdict = first.verdict === second.verdict && first.family === second.family;
  if (!sameVerdict && !issues.some(({ where }) => where === "verdict")) return false;
  return verifyBrief(second, input).issues.length < issues.length;
}

/** Calls one AI route. When the AI is busy, waits as long as it asks and tries again. */
async function ask<T>(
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

async function post<T>(url: string, body: unknown): Promise<AiResult<T>> {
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

function update(key: string, change: (saved: CaseAi) => CaseAi): void {
  useNightStore.setState(({ ai }) => ({ ai: { ...ai, [key]: change(ai[key] ?? {}) } }));
}

function setStatus(key: string, status: CaseAiStatus | undefined): void {
  useNightStore.setState(({ aiStatus }) => ({ aiStatus: { ...aiStatus, [key]: status } }));
}

function setHealth(aiHealth: AiHealth): void {
  useNightStore.setState({ aiHealth });
}
