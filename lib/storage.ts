import type { StateStorage } from "zustand/middleware";

/**
 * localStorage that never breaks the app. If the browser refuses to save (storage full or
 * blocked), the night still works in memory and only a page reload loses it.
 */
export const safeLocalStorage: StateStorage = {
  getItem: (name) => {
    try {
      return localStorage.getItem(name);
    } catch {
      return null;
    }
  },
  setItem: (name, value) => {
    try {
      localStorage.setItem(name, value);
    } catch (error) {
      console.warn(`Could not save "${name}" in this browser`, error);
      // Do not leave an older night behind to reappear after a reload.
      safeLocalStorage.removeItem(name);
    }
  },
  removeItem: (name) => {
    try {
      localStorage.removeItem(name);
    } catch {
      // Nothing was saved, so there is nothing to remove.
    }
  },
};
