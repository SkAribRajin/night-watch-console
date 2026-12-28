import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { safeLocalStorage } from "./storage";
import type { Truth } from "./types";

/** QUARANTINED: only lib/eval.ts may import this file (tests/quarantine.test.ts checks it). */
export const useTruthStore = create<{ truth: Truth | null }>()(
  persist((): { truth: Truth | null } => ({ truth: null }), {
    name: "night-watch-truth",
    version: 1,
    storage: createJSONStorage(() => safeLocalStorage),
  }),
);
