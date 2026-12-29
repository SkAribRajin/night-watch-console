import { useMemo } from "react";
import { ruleStates, type RuleState } from "@/lib/ai/network";
import { findMissed, type Missed } from "@/lib/rules";
import { ruleKey, useNightStore } from "@/lib/store";
import type { Night } from "@/lib/types";

export type MissedCheck = {
  rules: RuleState[];
  missed: Missed[];
  seqs: Set<number>;
  /** Rules that were translated and passed the checks. */
  usable: number;
  /**
   * working: rules are being translated, or wait until the cases have been read. incomplete: some
   * rule could not be used, so more payments may have been missed.
   */
  state: "working" | "incomplete" | "complete";
};

/** The payments that the live rules missed, and whether every rule has been checked. */
export function useMissed(night: Night): MissedCheck {
  const saved = useNightStore((state) => state.rules);
  const status = useNightStore((state) => state.aiStatus);
  const found = useMemo(() => {
    const rules = ruleStates(night, saved);
    const ready = rules.flatMap(({ id, state, compiled }) =>
      state === "ready" && compiled ? [[id, compiled] as const] : [],
    );
    const missed = findMissed(night, new Map(ready));
    return { rules, missed, seqs: new Set(missed.map(({ event }) => event.seq)), usable: ready.length };
  }, [night, saved]);
  const isWorking = found.rules.some(({ id, state }) => {
    const now = status[ruleKey(night, id)];
    return now === "working" || (state === "missing" && now !== "failed");
  });
  const isComplete = found.usable === found.rules.length;
  return { ...found, state: isWorking ? "working" : isComplete ? "complete" : "incomplete" };
}
