import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { nightId } from "./decisions";
import { safeLocalStorage } from "./storage";
import type { Night } from "./types";

/*
 * Settings of the evaluation, without any answer: whether it is shown, and since when each night
 * is being measured. The answer key itself stays in lib/truth-store.ts.
 */

type EvaluationStore = {
  isShown: boolean;
  /** By nightId(): when "Re-run all briefs" was last pressed. Older briefs do not count. */
  runs: Record<string, string>;
  setShown: (isShown: boolean) => void;
  startRun: (night: Night) => void;
};

export const useEvaluationStore = create<EvaluationStore>()(
  persist(
    (set): EvaluationStore => ({
      isShown: false,
      runs: {},
      setShown: (isShown) => set({ isShown }),
      startRun: (night) =>
        set(({ runs }) => ({ runs: { ...runs, [nightId(night)]: new Date().toISOString() } })),
    }),
    {
      name: "night-watch-evaluation",
      version: 1,
      storage: createJSONStorage(() => safeLocalStorage),
      partialize: ({ isShown, runs }) => ({ isShown, runs }),
    },
  ),
);
