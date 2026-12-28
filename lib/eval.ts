import { useTruthStore } from "./truth-store";
import type { Truth } from "./types";

/** Puts a night's answer key into quarantine, replacing the previous night's. */
export function quarantineTruth(truth: Truth | null): void {
  useTruthStore.setState({ truth });
}
