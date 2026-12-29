import { readFileSync } from "node:fs";
import { parseNightText } from "@/lib/night";
import type { Night } from "@/lib/types";

export const NIGHTS = ["night-42", "night-43"];

/** Loads a sample night, optionally with its JSON changed first. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function loadNight(name: string, change: (raw: any) => void = () => {}): Night {
  const raw = JSON.parse(readFileSync(`data/${name}.json`, "utf8"));
  change(raw);
  const result = parseNightText(JSON.stringify(raw));
  if (!result.ok) throw new Error(result.problems.join("\n"));
  return result.night;
}
