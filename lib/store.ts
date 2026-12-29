import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { Review } from "./ai/input";
import type { AiSuccess } from "./ai/result";
import { safeLocalStorage } from "./storage";
import type { CallScript } from "./call-script";
import type { ChainStory } from "./chain-story";
import type { CompiledRule } from "./rules";
import type { Brief, Correction, MemoReading, MemoRisk, Night } from "./types";

/** An AI answer with the fingerprint of the input it was given. */
export type Saved<T> = AiSuccess<T> & { input: string };

/** What the AI has said about one case, still masked: restore it with lib/mask.ts to show it. */
export type CaseAi = {
  memo?: Saved<MemoReading>;
  brief?: Saved<Brief> & {
    review?: Review;
    /** The analyst corrections it was written with. */
    corrections?: Correction[];
    /** ISO time, so that the scorecard can tell a new answer from an old one. */
    writtenAt?: string;
  };
  script?: Saved<CallScript>;
};

/** working: being read now or waiting its turn. failed: the last try gave no brief. */
export type CaseAiStatus = "working" | "failed";

/** How the most recent AI call went, for the dot in the top bar. */
export type AiHealth = "unknown" | "working" | "slow" | "unavailable";

type NightStore = {
  /** The loaded night, without its answer key, or null before one is loaded. */
  night: Night | null;
  /** AI answers by caseKey(), kept across reloads and nights so none is paid for twice. */
  ai: Record<string, CaseAi>;
  /** The night's own rules, translated, by ruleKey(). */
  rules: Record<string, Saved<CompiledRule>>;
  /** Chain stories by chainKey(), still masked. */
  stories: Record<string, Saved<ChainStory>>;
  aiStatus: Record<string, CaseAiStatus | undefined>;
  aiHealth: AiHealth;
  setNight: (night: Night) => void;
};

export const caseKey = (night: Night, caseId: string) => `${night.night}/${caseId}`;
export const ruleKey = (night: Night, ruleId: string) => `${night.night}#rule#${ruleId}`;
export const chainKey = (night: Night, chainId: string) => `${night.night}#chain#${chainId}`;

/** The memo risks known so far, by case id, for buildQueue(). */
export function memoRisks(night: Night, ai: Record<string, CaseAi>): Record<string, MemoRisk> {
  const risks: Record<string, MemoRisk> = {};
  for (const { case_id } of night.held) {
    const risk = ai[caseKey(night, case_id)]?.memo?.data.risk;
    if (risk) risks[case_id] = risk;
  }
  return risks;
}

/** The brief was written with analyst corrections. */
export const hasFeedback = (brief: NonNullable<CaseAi["brief"]>): boolean =>
  (brief.corrections ?? []).length > 0;

/** A new brief would be written with other corrections than this one was. */
export const isOutdated = (brief: NonNullable<CaseAi["brief"]>, now: Correction[]): boolean =>
  JSON.stringify(brief.corrections ?? []) !== JSON.stringify(now);

export const useNightStore = create<NightStore>()(
  persist(
    (set): NightStore => ({
      night: null,
      ai: {},
      rules: {},
      stories: {},
      aiStatus: {},
      aiHealth: "unknown",
      setNight: (night) => set({ night }),
    }),
    {
      name: "night-watch",
      version: 1,
      storage: createJSONStorage(() => safeLocalStorage),
      partialize: ({ night, ai, rules, stories }) => ({ night, ai, rules, stories }),
    },
  ),
);
