import type { CallScript, CallScriptInput } from "../call-script";
import { buildQueue } from "../cases";
import { correctionsFor, useDecisionStore, verdictsOf } from "../decisions";
import { caseKey, memoRisks, useNightStore, type CaseAi } from "../store";
import type { Brief, MemoReading, Night } from "../types";
import { verifyBrief, type Issue } from "../verify";
import { ask, isReplaced, post, setStatus } from "./ask";
import { buildBriefInput, currentAnswers, fingerprint, type BriefInput, type Review } from "./input";
import { translateRules } from "./network";
import type { AiResult, AiSuccess } from "./result";

/*
 * Reads every case in the background, a few at a time.
 * Everything sent is masked, and answers are saved as they come back, still masked, with a
 * fingerprint of their input, so nothing is asked twice.
 */

const CASES_AT_ONCE = 3;
/** How often a brief waits for the stronger models before any model may write it. */
const STRONG_WAITS = 2;
/** An analyst is watching, and the standard script is a good answer too. */
const SCRIPT_WAITS = 1;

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
    const order = currentQueue(night);
    const ordered = order.map(({ caseId }) => caseId);
    await forEachCase(ordered, isStopped, (caseId) => writeBrief(night, caseId, isStopped));
    // Last, because the cases are what the analysts are waiting for.
    await translateRules(night, isStopped);
  };
  // Starting a moment later lets React's development double-mount cancel the first start for free.
  const timer = setTimeout(() => void run(), 0);

  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

/** Open cases first, in the order the queue shows them. */
function currentQueue(night: Night) {
  const verdicts = verdictsOf(night, useDecisionStore.getState().decisions);
  return buildQueue(night, verdicts, memoRisks(night, useNightStore.getState().ai));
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
  const isStopped = isReplaced(night);
  setStatus(caseKey(night, caseId), "working");
  await readMemo(night, caseId, isStopped);
  await writeBrief(night, caseId, isStopped);
}

/** Writes briefs again, with tonight's corrections. The old ones stay until the new ones arrive. */
export async function rerunCases(night: Night, caseIds: string[]): Promise<void> {
  const isStopped = isReplaced(night);
  for (const caseId of caseIds) setStatus(caseKey(night, caseId), "working");
  await forEachCase(caseIds, isStopped, (caseId) => writeBrief(night, caseId, isStopped, true));
}

/** Drafts the call script of one case, unless a saved one still fits. */
export async function draftCallScript(
  night: Night,
  caseId: string,
  input: CallScriptInput,
): Promise<AiResult<CallScript>> {
  const key = caseKey(night, caseId);
  const print = fingerprint(input);
  const saved = useNightStore.getState().ai[key]?.script;
  if (saved?.input === print) return saved;
  const result = await ask<CallScript>("/api/call-script", input, isReplaced(night), SCRIPT_WAITS);
  if (result.ok) update(key, (old) => ({ ...old, script: { ...result, input: print } }));
  return result;
}

/** Drops answers that belong to a different input, and marks the case unless it is already done. */
function prepare(night: Night, caseId: string): void {
  const key = caseKey(night, caseId);
  const { memo, brief } = finalAnswers(night, caseId);
  update(key, ({ script }) => ({ memo, brief, script }));
  setStatus(key, brief ? undefined : "working");
}

/** Saved answers worth keeping. A brief written without the memo reading is not final. */
function finalAnswers(night: Night, caseId: string) {
  const saved = useNightStore.getState().ai[caseKey(night, caseId)];
  const { text, memo, brief } = currentAnswers(night, caseId, saved);
  return { text, memo, brief: memo || !text ? brief : undefined };
}

async function readMemo(night: Night, caseId: string, isStopped: () => boolean): Promise<void> {
  const { text, memo: known } = finalAnswers(night, caseId);
  if (!text || known) return;
  const result = await ask<MemoReading>("/api/memo", { memo: text }, isStopped);
  if (!result.ok) return; // the brief still gets the memo itself
  const memo = { ...result, input: fingerprint(text) };
  update(caseKey(night, caseId), (saved) => ({ ...saved, memo }));
}

async function writeBrief(
  night: Night,
  caseId: string,
  isStopped: () => boolean,
  again = false,
): Promise<void> {
  const key = caseKey(night, caseId);
  const { memo, brief } = finalAnswers(night, caseId);
  if (brief && !again) return;
  const corrections = correctionsFor(night, caseId, useDecisionStore.getState().decisions);
  const input = buildBriefInput(night, caseId, memo?.data ?? null, corrections);
  if (!input) return;
  const result = await askBrief(input, isStopped);
  if (result.ok) {
    const checked = await reviewOnce(result, input);
    update(key, (saved) => ({
      ...saved,
      brief: {
        ...checked,
        corrections,
        input: fingerprint(input),
        writtenAt: new Date().toISOString(),
      },
    }));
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

function update(key: string, change: (saved: CaseAi) => CaseAi): void {
  useNightStore.setState(({ ai }) => ({ ai: { ...ai, [key]: change(ai[key] ?? {}) } }));
}
