import type { Verdict } from "./types";

/** ACCEPT takes over the AI's verdict. */
export type Choice = Verdict | "ACCEPT";

const CHOICE_BY_LETTER: Record<string, Choice> = {
  a: "ACCEPT", f: "FRAUD", l: "LEGIT", m: "NEED_MORE_INFO",
};

type KeyPress = Pick<
  KeyboardEvent,
  "key" | "code" | "repeat" | "ctrlKey" | "metaKey" | "altKey" | "isComposing" | "defaultPrevented"
>;

/** The decision a key stands for, or null. Held-down keys and Cmd+F do not decide anything. */
export function choiceFor(event: KeyPress): Choice | null {
  if (event.repeat || event.isComposing || event.defaultPrevented) return null;
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  // On a Bangla keyboard the F key types another letter, so go by its place instead.
  const letter = /^[a-z]$/i.test(event.key) ? event.key : event.code.replace(/^Key/, "");
  return CHOICE_BY_LETTER[letter.toLowerCase()] ?? null;
}
