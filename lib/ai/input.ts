import { z } from "zod";
import { getCaseFile } from "../cases";
import { memoOf } from "../describe";
import { getMask } from "../mask";
import type { CaseAi } from "../store";
import { briefSchema, memoReadingSchema, type MemoReading, type Night, type NightEvent } from "../types";

/** Raise this whenever a prompt or an input changes, so saved answers are asked for again. */
const VERSION = 5;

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

/** A first answer with what the claim checker found in it, sent back once to be corrected. */
export const reviewSchema = z.strictObject({
  your_brief: briefSchema,
  problems: z.array(z.string().max(2000)).min(1).max(50),
});

export type Review = z.infer<typeof reviewSchema>;

export const briefRequestSchema = z.strictObject({
  input: briefInputSchema,
  review: reviewSchema.optional(),
  /** True when the stronger models had their chance and any model may answer. */
  any_model: z.boolean().optional(),
});

/**
 * Builds the input of a brief from computed facts, already masked: this is exactly what is sent.
 * `memoReading` is the AI's own answer, still masked.
 */
export function buildBriefInput(
  night: Night,
  caseId: string,
  memoReading: MemoReading | null,
): BriefInput | null {
  const file = getCaseFile(night, caseId);
  if (!file) return null;
  return getMask(night).hide({
    held_event: compact(file.event),
    held_by_rules: file.rules.map(({ id, text }) => text ?? id),
    customer: { ...file.event.customer, name: file.customer.name },
    timeline: file.timeline.map(compact),
    related_events: file.related.map(compact),
    signals: file.signals,
    memo_reading: memoReading,
    linked_cases: file.linked.map(({ caseId: case_id, reasons }) => ({ case_id, reasons })),
  });
}

/** The memo of a case's held transaction as the AI may see it, or null when there is none. */
export function maskedMemo(night: Night, caseId: string): string | null {
  const held = night.held.find(({ case_id }) => case_id === caseId);
  const event = night.events.find(({ seq }) => seq === held?.seq);
  const memo = event ? memoOf(event) : null;
  return memo && getMask(night).hide({ memo }).memo;
}

/** The saved answers that still match what we would ask today, and the input of the brief. */
export function currentAnswers(night: Night, caseId: string, saved: CaseAi = {}) {
  const text = maskedMemo(night, caseId);
  const memo = text && saved.memo?.input === fingerprint(text) ? saved.memo : undefined;
  const input = buildBriefInput(night, caseId, memo?.data ?? null);
  const brief = input && saved.brief?.input === fingerprint(input) ? saved.brief : undefined;
  return { text, memo, input, brief };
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
  const simple = (text: string) => text.normalize("NFC").trim().replace(/\s+/g, " ");
  const text = simple(memo).toLowerCase();
  return {
    ...reading,
    signals: reading.signals
      .map((signal) => ({ ...signal, phrase: simple(signal.phrase) }))
      .filter(({ phrase }) => phrase !== "" && text.includes(phrase.toLowerCase())),
  };
}
