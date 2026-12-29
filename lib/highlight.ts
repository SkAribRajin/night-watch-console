export const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Cuts a text into parts, marking every place where one of the phrases occurs. */
export function splitByPhrases(
  text: string,
  phrases: string[],
): { part: string; marked: boolean }[] {
  const wanted = phrases
    .map((phrase) => phrase.trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length) // the longest match wins when phrases overlap
    .map((phrase) => phrase.split(/\s+/).map(escapeRegExp).join("\\s+"));
  if (wanted.length === 0) return [{ part: text, marked: false }];
  // With one capture group, split() puts the matches at the odd positions.
  return text
    .split(new RegExp(`(${wanted.join("|")})`, "gi"))
    .map((part, i) => ({ part, marked: i % 2 === 1 }))
    .filter(({ part }) => part !== "");
}
