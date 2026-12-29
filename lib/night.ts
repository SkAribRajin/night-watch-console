import { z } from "zod";
import {
  nightSchema,
  truthSchema,
  type EventType,
  type HeldCase,
  type Night,
  type NightEvent,
  type Truth,
} from "./types";

export type LoadResult =
  | { ok: true; night: Night; truth: Truth | null }
  | { ok: false; problems: string[] };

/** Reads the text of a night file. Never throws: problems come back as readable lines. */
export function parseNightText(text: string): LoadResult {
  let raw: unknown;
  try {
    // NFC: the same Bangla letter can be typed in two ways, and must compare as equal.
    raw = JSON.parse(text.normalize("NFC"));
  } catch (error) {
    return { ok: false, problems: [describeSyntaxError(error, text)] };
  }
  return validateNight(raw);
}

/** Validates a night, sorts its events by seq, and splits the answer key off. */
export function validateNight(raw: unknown): LoadResult {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, problems: ["The file must contain one JSON object describing a night."] };
  }

  // nightSchema drops fields it does not know, so `truth` and `truth_note` never enter the night.
  const night = nightSchema.safeParse(raw);
  const truth = truthSchema.nullish().safeParse((raw as { truth?: unknown }).truth);

  const problems = [
    ...(night.success ? findBrokenLinks(night.data) : describeIssues(night.error, raw)),
    ...(truth.success ? [] : describeIssues(truth.error, raw, ["truth"])),
  ];
  if (!night.success || !truth.success || problems.length > 0) return { ok: false, problems };

  return {
    ok: true,
    night: { ...night.data, events: night.data.events.toSorted((a, b) => a.seq - b.seq) },
    truth: truth.data ?? null,
  };
}

/** Problems a schema cannot see: duplicates, and cases pointing at events that do not exist. */
function findBrokenLinks(night: Night): string[] {
  const problems: string[] = [];
  const seqs = new Set<number>();
  night.events.forEach(({ seq }, i) => {
    if (seqs.has(seq)) problems.push(`events[${i}].seq: ${seq} is used by more than one event`);
    seqs.add(seq);
  });
  const caseIds = new Set<string>();
  night.held.forEach(({ case_id, seq }, i) => {
    if (caseIds.has(case_id)) {
      problems.push(`held[${i}].case_id: "${case_id}" is used by more than one case`);
    }
    caseIds.add(case_id);
    if (!seqs.has(seq)) problems.push(`held[${i}].seq: there is no event with seq ${seq}`);
  });
  return problems;
}

/** Turns zod issues into lines such as `events[12].amount: expected a number, found "abc"`. */
function describeIssues(error: z.ZodError, raw: unknown, prefix: PropertyKey[] = []): string[] {
  return error.issues.map((issue) => {
    const path = [...prefix, ...issue.path];
    const value = path.reduce<unknown>(
      (at, key) => (at as Record<PropertyKey, unknown> | null | undefined)?.[key],
      raw,
    );
    return `${formatPath(path)}: ${describeIssue(issue, value)}`;
  });
}

function describeIssue(issue: z.core.$ZodIssue, value: unknown): string {
  if (value === undefined) return "is missing";
  const found = `found ${preview(value)}`;
  switch (issue.code) {
    case "invalid_type":
      return `expected ${withArticle(issue.expected)}, ${found}`;
    case "invalid_union":
      return `unknown event type, ${found}`;
    case "invalid_value":
      return `expected one of ${issue.values.map(String).join(", ")}, ${found}`;
    case "invalid_format":
      if (issue.format === "datetime") {
        return `expected a date and time like 2026-12-31T21:00:00+06:00, ${found}`;
      }
      if (issue.format === "date") return `expected a date like 2026-12-31, ${found}`;
  }
  return `${issue.message}, ${found}`;
}

function withArticle(type: string): string {
  if (type === "int") return "a whole number";
  if (type === "string") return "text";
  if (type === "boolean") return "true or false";
  if (type === "array") return "a list";
  return /^[aeiou]/.test(type) ? `an ${type}` : `a ${type}`;
}

function preview(value: unknown): string {
  const text = JSON.stringify(value);
  return text.length > 40 ? `${text.slice(0, 40)}…` : text;
}

function formatPath(path: PropertyKey[]): string {
  return path.reduce<string>((text, key) => {
    if (typeof key === "number") return `${text}[${key}]`;
    return text ? `${text}.${String(key)}` : String(key);
  }, "");
}

function describeSyntaxError(error: unknown, text: string): string {
  const message = error instanceof Error ? error.message : String(error);
  // Browsers word this differently; some give only a position, so work out the line from it.
  const position = /position (\d+)/.exec(message);
  const line = position && text.slice(0, Number(position[1])).split("\n").length;
  const where = line && !/line \d+/.test(message) ? ` (line ${line})` : "";
  return `This is not valid JSON: ${message}${where}. Look for a missing comma, quote or bracket just before that point.`;
}

const bankAccounts = new WeakMap<Night, Set<string>>();

/** True for accounts at this bank: its customers' own, and payees reached without another bank. */
export function isBankAccount(night: Night, accountId: string): boolean {
  let accounts = bankAccounts.get(night);
  if (!accounts) {
    accounts = new Set(night.customers.map(({ account_id }) => account_id));
    for (const event of night.events) {
      if ("account_id" in event) accounts.add(event.account_id);
      if (event.type === "TRANSFER" && event.rail === "INTERNAL") {
        accounts.add(event.counterparty.account_id);
      }
    }
    bankAccounts.set(night, accounts);
  }
  return accounts.has(accountId) || /^A-/i.test(accountId);
}

/** Number of events of each type, most common first. */
export function countEventsByType(night: Night): [EventType, number][] {
  const counts = new Map<EventType, number>();
  for (const { type } of night.events) counts.set(type, (counts.get(type) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

/**
 * The events that tell a case's story: the customer's own events before the held one, earlier
 * transfers into the customer's account, and the held event itself.
 */
export function caseTimeline(night: Night, { seq }: HeldCase): NightEvent[] {
  const held = night.events.find((event) => event.seq === seq);
  if (!held) return [];
  const customerId = held.customer.id;
  const accountId =
    "account_id" in held
      ? held.account_id
      : night.customers.find((customer) => customer.id === customerId)?.account_id;

  return night.events.filter(
    (event) =>
      event.seq === seq ||
      (event.seq < seq &&
        (event.customer.id === customerId ||
          (event.type === "TRANSFER" && event.counterparty.account_id === accountId))),
  );
}
