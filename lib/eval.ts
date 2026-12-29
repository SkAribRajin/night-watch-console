import { useMemo } from "react";
import { currentAnswers } from "./ai/input";
import { nightId } from "./decisions";
import { useEvaluationStore } from "./evaluation";
import { caseKey, hasFeedback, useNightStore, type CaseAi } from "./store";
import { useTruthStore } from "./truth-store";
import type { Brief, Night, Truth, Verdict } from "./types";
import { verifyBrief } from "./verify";

/** Puts a night's answer key into quarantine, replacing the previous night's. */
export function quarantineTruth(truth: Truth | null): void {
  useTruthStore.setState({ truth });
}

export type CaseScore = {
  caseId: string;
  /** Null when this run has no brief of the case. */
  ai: Pick<Brief, "verdict" | "family" | "confidence"> | null;
  /** The answer key's entry, or null when the key leaves this case out. */
  truth: Truth[string] | null;
  /** Null when there is nothing to compare. */
  isMatch: boolean | null;
  isFamilyMatch: boolean | null;
  /** Unsupported claims in the brief. */
  issues: number;
};

export type Score = {
  hasKey: boolean;
  cases: CaseScore[];
  /** Cases with both a brief and an answer. */
  compared: number;
  correct: number;
  familyCorrect: number;
  /** matrix[answer key][AI] */
  matrix: Record<Verdict, Record<Verdict, number>>;
  /** Briefs measured, with or without an answer in the key. */
  briefs: number;
  /** Briefs that an earlier run wrote, so they do not count. */
  tooOld: number;
  /** Briefs that were written with analyst corrections. */
  withFeedback: number;
  issues: number;
  /** Averages per case, or null without briefs. Tokens include the reading of the memo. */
  average: { briefMs: number; inputTokens: number; outputTokens: number } | null;
  /** How many of the briefs each model wrote, most first. */
  models: [string, number][];
};

const VERDICTS: Verdict[] = ["FRAUD", "LEGIT", "NEED_MORE_INFO"];

/** `since`: when the current run began. Briefs written before then are not part of it. */
export function scoreNight(
  night: Night,
  truth: Truth | null,
  ai: Record<string, CaseAi>,
  since?: string,
): Score {
  const matrix = Object.fromEntries(
    VERDICTS.map((row) => [row, Object.fromEntries(VERDICTS.map((column) => [column, 0]))]),
  ) as Score["matrix"];
  const models = new Map<string, number>();
  const total = { briefMs: 0, inputTokens: 0, outputTokens: 0 };
  let [briefs, tooOld, withFeedback] = [0, 0, 0];

  const cases = night.held.map(({ case_id: caseId }): CaseScore => {
    const answer = truth && Object.hasOwn(truth, caseId) ? truth[caseId] : null;
    const { brief, memo, input } = currentAnswers(night, caseId, ai[caseKey(night, caseId)]);
    const isOld = since !== undefined && (brief?.writtenAt ?? "") < since;
    if (brief && isOld) tooOld++;
    if (!brief || !input || isOld) {
      return { caseId, ai: null, truth: answer, isMatch: null, isFamilyMatch: null, issues: 0 };
    }

    briefs++;
    if (hasFeedback(brief)) withFeedback++;
    models.set(brief.model, (models.get(brief.model) ?? 0) + 1);
    total.briefMs += brief.ms;
    for (const { usage } of memo ? [brief, memo] : [brief]) {
      total.inputTokens += usage.inputTokens;
      total.outputTokens += usage.outputTokens;
    }
    const { verdict, family, confidence } = brief.data;
    if (answer) matrix[answer.verdict][verdict]++;
    return {
      caseId,
      ai: { verdict, family, confidence },
      truth: answer,
      isMatch: answer && answer.verdict === verdict,
      isFamilyMatch: answer && answer.family === family,
      issues: verifyBrief(brief.data, input).issues.length,
    };
  });

  return {
    hasKey: cases.some((item) => item.truth !== null),
    cases,
    compared: cases.filter(({ isMatch }) => isMatch !== null).length,
    correct: cases.filter(({ isMatch }) => isMatch).length,
    familyCorrect: cases.filter(({ isFamilyMatch }) => isFamilyMatch).length,
    matrix,
    briefs,
    tooOld,
    withFeedback,
    issues: cases.reduce((sum, { issues }) => sum + issues, 0),
    average:
      briefs === 0
        ? null
        : {
            briefMs: Math.round(total.briefMs / briefs),
            inputTokens: Math.round(total.inputTokens / briefs),
            outputTokens: Math.round(total.outputTokens / briefs),
          },
    models: [...models].sort((a, b) => b[1] - a[1]),
  };
}

/** US dollars per million tokens. */
export type Prices = { input: number; output: number };

/** Both prices as set on the server, or null when one is missing or not a price. */
export function readPrices(input: string | undefined, output: string | undefined): Prices | null {
  const [first, second] = [input, output].map((text) => (text?.trim() ? Number(text) : NaN));
  const isPrice = (value: number) => Number.isFinite(value) && value >= 0;
  return isPrice(first) && isPrice(second) ? { input: first, output: second } : null;
}

/** US dollars per case. */
export const costOf = (average: NonNullable<Score["average"]>, prices: Prices): number =>
  (average.inputTokens * prices.input + average.outputTokens * prices.output) / 1e6;

/** The score of the loaded night's current run. */
export function useScore(night: Night): Score {
  const truth = useTruthStore((state) => state.truth);
  const ai = useNightStore((state) => state.ai);
  const since = useEvaluationStore((state) => state.runs[nightId(night)]);
  return useMemo(() => scoreNight(night, truth, ai, since), [night, truth, ai, since]);
}
