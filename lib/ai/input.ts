import { z } from "zod";
import { getCaseFile } from "../cases";
import { memoReadingSchema, type MemoReading, type Night, type NightEvent } from "../types";

/** Raise this whenever a prompt or an input changes, so saved answers are asked for again. */
const VERSION = 3;

const compactEvent = z.looseObject({ seq: z.number(), type: z.string(), ts: z.string() });

/** Everything the brief may rely on. The server refuses anything else. */
export const briefInputSchema = z.strictObject({
  held_event: compactEvent,
  held_by_rules: z.array(z.string()),
  customer: z.looseObject({ id: z.string() }),
  timeline: z.array(compactEvent),
  related_events: z.array(compactEvent),
  signals: z.array(
    z.strictObject({
      id: z.string(),
      label: z.string(),
      value: z.union([z.string(), z.number(), z.boolean()]),
      severity: z.string(),
      evidence_seqs: z.array(z.number()),
    }),
  ),
  /** Null when the transaction has no memo or the AI could not read it. */
  memo_reading: memoReadingSchema.nullable(),
  linked_cases: z.array(z.strictObject({ case_id: z.string(), reasons: z.array(z.string()) })),
});

export type BriefInput = z.infer<typeof briefInputSchema>;

/**
 * Builds the input of a brief from computed facts. The profile has no name, but a transfer between
 * two customers still names the payee: lib/mask.ts (Phase 5) replaces those.
 */
export function buildBriefInput(
  night: Night,
  caseId: string,
  memoReading: MemoReading | null,
): BriefInput | null {
  const file = getCaseFile(night, caseId);
  if (!file) return null;
  return {
    held_event: compact(file.event),
    held_by_rules: file.rules.map(({ id, text }) => text ?? id),
    customer: file.event.customer,
    timeline: file.timeline.map(compact),
    related_events: file.related.map(compact),
    signals: file.signals,
    memo_reading: memoReading,
    linked_cases: file.linked.map(({ caseId: case_id, reasons }) => ({ case_id, reasons })),
  };
}

/** An event without the customer's full profile, which the input gives once. */
function compact({ customer, ...event }: NightEvent) {
  return { ...event, customer_id: customer.id };
}

/** A short fingerprint: the same input always gives the same one. */
export function fingerprint(input: unknown): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (const char of JSON.stringify([VERSION, input])) {
    const code = char.codePointAt(0)!;
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

/** Drops flagged phrases the memo does not contain, so an invented quote is never shown. */
export function keepRealPhrases(memo: string, reading: MemoReading): MemoReading {
  const text = memo.toLowerCase();
  return {
    ...reading,
    signals: reading.signals.filter(
      ({ phrase }) => phrase.trim() !== "" && text.includes(phrase.trim().toLowerCase()),
    ),
  };
}
