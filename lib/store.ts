import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { safeLocalStorage } from "./storage";
import type { Night } from "./types";

type NightStore = {
  /** The loaded night, without its answer key, or null before one is loaded. */
  night: Night | null;
  setNight: (night: Night) => void;
};

export const useNightStore = create<NightStore>()(
  persist(
    (set) => ({
      night: null,
      setNight: (night) => set({ night }),
    }),
    {
      name: "night-watch",
      version: 1,
      storage: createJSONStorage(() => safeLocalStorage),
    },
  ),
);
