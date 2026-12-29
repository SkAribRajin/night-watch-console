import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { buildQueue } from "./cases";
import { hash } from "./hash";
import { getMask } from "./mask";
import { caseSignals } from "./signals";
import { safeLocalStorage } from "./storage";
import type { Correction, MemoRisk, Night, Verdict } from "./types";

/*
 * What the analysts decided. The log only grows: changing a decision adds a line, and the latest
 * line of a case counts. It has its own place in the browser's storage, so that a huge night,
 * which may not fit, can never push the decisions out.
 */

export type Decision = {
  /** nightId(): two files that share a name but not their content keep separate decisions. */
  night: string;
  caseId: string;
  analyst: string;
  /** What the AI suggested at that moment, or null when there was no brief. */
  aiVerdict: Verdict | null;
  verdict: Verdict;
  secondsToDecide: number;
  note: string;
  /** ISO time. */
  decidedAt: string;
};

/** The confirmation shown after a decision. */
export type Notice = { caseId: string; text: string };

type DecisionStore = {
  decisions: Decision[];
  analyst: string;
  notice: Notice | null;
  setAnalyst: (name: string) => void;
  record: (decision: Decision) => void;
  /** Forgets every decision of one night. */
  reset: (night: Night) => void;
};

const STORAGE_KEY = "night-watch-decisions";

export const useDecisionStore = create<DecisionStore>()(
  persist(
    (set): DecisionStore => ({
      decisions: [],
      analyst: "",
      notice: null,
      setAnalyst: (name) => set({ analyst: name.trim().replace(/\s+/g, " ") }),
      record: (decision) => set(({ decisions }) => ({ decisions: [...decisions, decision] })),
      reset: (night) =>
        set(({ decisions }) => ({
          decisions: decisions.filter((decision) => decision.night !== nightId(night)),
          notice: null,
        })),
    }),
    {
      name: STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() => safeLocalStorage),
      partialize: ({ decisions, analyst }) => ({ decisions, analyst }),
    },
  ),
);

// Another tab saved a decision: take it over, or this tab would later overwrite it.
if (typeof window !== "undefined") {
  window.addEventListener("storage", ({ key }) => {
    if (key === STORAGE_KEY) void useDecisionStore.persist.rehydrate();
  });
}

const nightIds = new WeakMap<Night, string>();

export function nightId(night: Night): string {
  let id = nightIds.get(night);
  if (!id) nightIds.set(night, (id = `${night.night}#${hash(JSON.stringify(night))}`));
  return id;
}

/** The decisions of one night, oldest first. */
export const decisionsOf = (night: Night, all: Decision[]): Decision[] =>
  all.filter((decision) => decision.night === nightId(night));

/** The decision that counts for each case: its latest one. */
export function latestDecisions(night: Night, all: Decision[]): Map<string, Decision> {
  return new Map(decisionsOf(night, all).map((decision) => [decision.caseId, decision]));
}

/** The verdict of every decided case, for buildQueue(). */
export function verdictsOf(night: Night, all: Decision[]): Record<string, Verdict> {
  return Object.fromEntries(
    [...latestDecisions(night, all)].map(([caseId, { verdict }]) => [caseId, verdict]),
  );
}

/** The first open case of the queue, or null when every case is decided. */
export function nextOpenCase(
  night: Night,
  all: Decision[],
  memoRisks: Record<string, MemoRisk>,
): string | null {
  const [first] = buildQueue(night, verdictsOf(night, all), memoRisks);
  return first?.status === "OPEN" ? first.caseId : null;
}

/**
 * agreed / overridden: compared with the AI. resolved: the AI and an analyst first agreed that
 * more information was needed, and this is the outcome. no-ai: there was no brief.
 */
export type Outcome = "agreed" | "overridden" | "resolved" | "no-ai";

/** `log`: decisions of one night, oldest first. */
export function outcomeOf(decision: Decision, log: Decision[]): Outcome {
  if (decision.aiVerdict === null) return "no-ai";
  if (decision.aiVerdict === decision.verdict) return "agreed";
  const wasPending = log
    .slice(0, log.indexOf(decision))
    .some(({ caseId, verdict }) => caseId === decision.caseId && verdict === "NEED_MORE_INFO");
  return decision.aiVerdict === "NEED_MORE_INFO" && wasPending ? "resolved" : "overridden";
}

/** How long a case takes by hand today (docs/problem.md). */
export const BASELINE_SECONDS = 360;

export type DecisionStats = {
  decided: number;
  /** Percent of the cases with an AI brief, or null when there are none. */
  agreement: number | null;
  averageSeconds: number | null;
};

export function decisionStats(night: Night, all: Decision[]): DecisionStats {
  const log = decisionsOf(night, all);
  const latest = [...latestDecisions(night, all).values()];
  const outcomes = latest.map((decision) => outcomeOf(decision, log));
  const compared = outcomes.filter((outcome) => outcome !== "no-ai");
  const agreed = compared.filter((outcome) => outcome !== "overridden").length;
  const seconds = log.reduce((sum, { secondsToDecide }) => sum + secondsToDecide, 0);
  return {
    decided: latest.length,
    agreement: compared.length > 0 ? Math.round((agreed * 100) / compared.length) : null,
    averageSeconds: log.length > 0 ? Math.round(seconds / log.length) : null,
  };
}

const MAX_CORRECTIONS = 3;

/**
 * The latest overrides of tonight, newest first and masked, for the briefs of other cases. A case
 * never gets its own correction: that would tell the AI the answer.
 */
export function correctionsFor(night: Night, caseId: string, all: Decision[]): Correction[] {
  const log = decisionsOf(night, all);
  const overrides = [...latestDecisions(night, all).values()]
    .filter((decision) => decision.caseId !== caseId && outcomeOf(decision, log) === "overridden")
    .sort((a, b) => log.indexOf(b) - log.indexOf(a))
    .slice(0, MAX_CORRECTIONS);
  return getMask(night).hide(
    overrides.map(({ caseId: id, aiVerdict, verdict, note }) => ({
      signals: caseSignals(night, id).map(({ severity, label }) => `${severity}: ${label}`),
      ai_verdict: aiVerdict!,
      human_verdict: verdict,
      note,
    })),
  );
}

const CSV_COLUMNS = [
  "time", "case", "analyst", "ai_verdict", "human_verdict", "outcome", "seconds_to_decide", "note",
];

/** The log as a spreadsheet file, newest first. */
export function toCsv(log: Decision[]): string {
  const rows = log.toReversed().map((decision) => [
    decision.decidedAt,
    decision.caseId,
    decision.analyst,
    decision.aiVerdict ?? "",
    decision.verdict,
    outcomeOf(decision, log),
    String(decision.secondsToDecide),
    decision.note,
  ]);
  // The byte order mark makes Excel read Bangla correctly.
  return "\uFEFF" + [CSV_COLUMNS, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
}

/** Quoted, and never read as a formula: a note such as "=1+1" stays text. */
function csvCell(text: string): string {
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}
