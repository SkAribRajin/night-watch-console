import { z } from "zod";
import { computeFacts, isMoneyOut, type Facts, type MoneyOut } from "./signals";
import { isBankAccount } from "./night";
import type { Night } from "./types";

/*
 * The condition language of the bank's rules (spec section 10). The AI translates English into it;
 * code checks the translation against the English text, and code alone evaluates it.
 */

/* ---- What a rule may use ---- */

type FactInfo = {
  type: "number" | "string" | "boolean";
  meaning: string;
  /** Figures built into the fact, such as the 90 of "in the last 90 minutes". */
  builtIn?: number[];
};

export const RULE_FACTS: Record<string, FactInfo> = {
  "event.type": { type: "string", meaning: "kind of event: TRANSFER, MFS_CASHOUT or CARD_TXN" },
  "event.amount": { type: "number", meaning: "amount in Taka" },
  "event.rail": { type: "string", meaning: "how a transfer is sent" },
  "event.memo": { type: "string", meaning: "text the customer wrote on the payment" },
  "event.geo": { type: "string", meaning: "city of the event" },
  "event.agent_id": { type: "string", meaning: "MFS agent of a cash-out" },
  "event.entry_mode": { type: "string", meaning: "how a card was read" },
  "event.merchant.country": { type: "string", meaning: "country code of a card merchant" },
  "event.merchant.category": { type: "string", meaning: "kind of card merchant" },
  "event.customer.segment": { type: "string", meaning: "customer group; an elderly customer is ELDERLY" },
  "event.customer.age_band": { type: "string", meaning: "customer's age band" },
  "event.customer.last_active_days": { type: "number", meaning: "days before tonight the customer was last active" },
  "event.customer.account_age_days": { type: "number", meaning: "age of the account in days" },
  "event.customer.avg_monthly_out": { type: "number", meaning: "customer's average monthly spending in Taka" },
  "f.mins_since_sim_swap": { type: "number", meaning: "minutes since the customer's latest SIM swap; missing if none" },
  "f.failed_logins_60m": { type: "number", meaning: "failed logins of the customer in the 60 minutes before", builtIn: [60] },
  "f.mins_since_password_reset": { type: "number", meaning: "minutes since the latest password reset; missing if none" },
  "f.mins_since_device_change": { type: "number", meaning: "minutes since the latest device change; missing if none" },
  "f.mins_since_beneficiary_add": { type: "number", meaning: "minutes since the customer added this payee as a beneficiary; missing if none" },
  "f.payee_is_new": { type: "boolean", meaning: "transfers only: the customer has never paid this payee before" },
  "f.amount_pct_of_avg": { type: "number", meaning: "amount as a percentage of the customer's monthly average" },
  "f.mfs_agents_90m": { type: "number", meaning: "different MFS agents this account used in the 90 minutes before, counting this one", builtIn: [90] },
  "f.small_card_tests_10m": { type: "number", meaning: "payments of 100 Taka or less by the same card in the 10 minutes before", builtIn: [100, 10] },
  "f.away_from_home": { type: "boolean", meaning: "the event is in another city than the customer's home" },
  "f.pass_through": { type: "boolean", meaning: "money received within the last 60 minutes is being sent on (80% to 150% of it)", builtIn: [60, 80, 150] },
  "f.payee_shared": { type: "boolean", meaning: "another customer also paid this payee tonight" },
};

const OPERATORS = [
  "eq", "neq", "gt", "gte", "lt", "lte", "in", "not_in", "contains_any", "is_missing",
] as const;
type Operator = (typeof OPERATORS)[number];

const UNKNOWN = "unknown.";

export type Leaf = {
  fact: string;
  op: Operator;
  value: number | string | boolean | string[] | number[];
};
export type Condition =
  | Leaf
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition };

const leafSchema = z.strictObject({
  fact: z.string(),
  op: z.enum(OPERATORS),
  value: z.union([z.number(), z.string(), z.boolean(), z.array(z.string()), z.array(z.number())]),
});

/** Written out level by level, because the AI service does not accept a schema that contains itself. */
const nest = (inner: z.ZodType<Condition>): z.ZodType<Condition> =>
  z.union([
    leafSchema,
    z.strictObject({ all: z.array(inner).min(1) }),
    z.strictObject({ any: z.array(inner).min(1) }),
    z.strictObject({ not: inner }),
  ]);
const conditionSchema = nest(nest(nest(leafSchema)));

export const compiledRuleSchema = z.object({
  rule: z.object({
    when: conditionSchema,
    then: z.object({
      decision: z.enum(["HOLD", "BLOCK", "APPROVE"]),
      reason: z.string().describe("Kind of fraud in capitals such as MULE_ACTIVITY, or NONE"),
      keep_checking: z.boolean().describe("False only if the rule says to stop checking the rest"),
    }),
  }),
  unknown_terms: z.array(z.string()),
});

export type CompiledRule = z.infer<typeof compiledRuleSchema>;

/** What the AI gets: one rule, and the words this night uses, so that it can spell them right. */
export const ruleInputSchema = z.strictObject({
  rule: z.string().trim().min(1).max(2000),
  values_seen: z.record(z.string(), z.array(z.string()).max(60)),
});

export type RuleInput = z.infer<typeof ruleInputSchema>;

/** The different values of a fact that is a choice from a list, such as the customer groups. */
export function valuesSeen(night: Night): RuleInput["values_seen"] {
  const seen: Record<string, string[]> = {};
  for (const [fact, { type }] of Object.entries(RULE_FACTS)) {
    if (type !== "string" || fact === "event.memo" || fact === "event.agent_id") continue;
    const values = night.events.filter(isMoneyOut).map((event) => readField(event, fact));
    const texts = values.filter((value): value is string => typeof value === "string");
    if (texts.length > 0) seen[fact] = [...new Set(texts)].sort().slice(0, 60);
  }
  return seen;
}

/* ---- Evaluating ---- */

/** "event.customer.segment" of an event, or undefined. Only names from RULE_FACTS get here. */
function readField(event: MoneyOut, fact: string): unknown {
  return fact
    .split(".")
    .slice(1)
    .reduce<unknown>((at, key) => (at as Record<string, unknown> | undefined)?.[key], event);
}

function readFact(event: MoneyOut, facts: Facts, fact: string): unknown {
  if (!Object.hasOwn(RULE_FACTS, fact)) return undefined;
  if (fact.startsWith("f.")) return facts[fact.slice(2) as keyof Facts]?.value;
  return readField(event, fact) ?? undefined;
}

const simple = (text: string) => text.normalize("NFC").toLowerCase();

/** A missing fact makes a leaf false, except for is_missing. Types are strict: true is not 1. */
export function holds(condition: Condition, read: (fact: string) => unknown): boolean {
  if ("all" in condition) return condition.all.every((part) => holds(part, read));
  if ("any" in condition) return condition.any.some((part) => holds(part, read));
  if ("not" in condition) return !holds(condition.not, read);

  const { op, value } = condition;
  const actual = read(condition.fact);
  if (op === "is_missing") return (actual === undefined) === (value !== false);
  if (actual === undefined) return false;
  const areNumbers = typeof actual === "number" && typeof value === "number";
  switch (op) {
    case "eq":
      return actual === value;
    case "neq":
      return actual !== value;
    case "gt":
      return areNumbers && actual > value;
    case "gte":
      return areNumbers && actual >= value;
    case "lt":
      return areNumbers && actual < value;
    case "lte":
      return areNumbers && actual <= value;
    case "in":
      return Array.isArray(value) && (value as unknown[]).includes(actual);
    case "not_in":
      return Array.isArray(value) && !(value as unknown[]).includes(actual);
    case "contains_any":
      return (
        typeof actual === "string" &&
        Array.isArray(value) &&
        value.some((part) => typeof part === "string" && part && simple(actual).includes(simple(part)))
      );
  }
}

/** Every money-out event of the night, held or not, that a condition matches. */
export function backtest(night: Night, when: Condition): MoneyOut[] {
  return night.events.filter(isMoneyOut).filter((event) => {
    const facts = computeFacts(night, event.seq)!;
    return holds(when, (fact) => readFact(event, facts, fact));
  });
}

export type Missed = { event: MoneyOut; ruleIds: string[] };

/**
 * Money-out events that an enabled rule should have stopped, but that are not held. Rules run in
 * order of priority, and one that says to stop hides the event from the rules after it.
 */
export function findMissed(night: Night, compiled: Map<string, CompiledRule>): Missed[] {
  const held = new Set(night.held.map(({ seq }) => seq));
  const stopped = new Set<number>();
  const missed = new Map<number, Missed>();
  for (const { id } of enabledRules(night)) {
    const rule = compiled.get(id)?.rule;
    if (!rule) continue;
    for (const event of backtest(night, rule.when)) {
      if (stopped.has(event.seq)) continue;
      if (!rule.then.keep_checking) stopped.add(event.seq);
      if (rule.then.decision === "APPROVE" || held.has(event.seq)) continue;
      const known = missed.get(event.seq);
      if (known) known.ruleIds.push(id);
      else missed.set(event.seq, { event, ruleIds: [id] });
    }
  }
  return [...missed.values()].sort((a, b) => a.event.seq - b.event.seq);
}

/** Where a rule's missed payments went, when every payment it did hold went the other way. */
export type MissedClue = { ruleId: string; wentInside: boolean; missed: number; held: number };

/** One held payment could differ by chance. */
const CLUE_MIN_HELD = 2;

/**
 * Compares the payments that a rule missed with those it held. A pattern is a clue, not a cause: the
 * night does not say why a payment was not held.
 */
export function missedClues(night: Night, missed: Missed[]): MissedClue[] {
  const events = new Map(night.events.map((event) => [event.seq, event]));
  /** Inside this bank or not, for transfers; undefined for any other event. */
  const goesInside = (seq: number) => {
    const event = events.get(seq);
    return event?.type === "TRANSFER" ? isBankAccount(night, event.counterparty.account_id) : undefined;
  };
  return [...new Set(missed.flatMap(({ ruleIds }) => ruleIds))].flatMap((ruleId) => {
    const ways = missed
      .filter(({ ruleIds }) => ruleIds.includes(ruleId))
      .map(({ event }) => goesInside(event.seq));
    const heldWays = night.held
      .filter(({ rule_ids }) => rule_ids.includes(ruleId))
      .map(({ seq }) => goesInside(seq));
    const [wentInside] = ways;
    const isPattern =
      wentInside !== undefined &&
      ways.every((way) => way === wentInside) &&
      heldWays.length >= CLUE_MIN_HELD &&
      heldWays.every((way) => way === !wentInside);
    return isPattern ? [{ ruleId, wentInside, missed: ways.length, held: heldWays.length }] : [];
  });
}

export const enabledRules = (night: Night) =>
  night.rules.rules.filter(({ enabled }) => enabled).sort((a, b) => a.priority - b.priority);

/**
 * Cases that this rule held according to the night, but that its translation does not match. Any
 * such case proves that the translation is not what the bank runs.
 */
export function casesNotReproduced(night: Night, ruleId: string, when: Condition): string[] {
  const matched = new Set(backtest(night, when).map(({ seq }) => seq));
  const payments = new Set(night.events.filter(isMoneyOut).map(({ seq }) => seq));
  return night.held
    .filter(({ rule_ids, seq }) => rule_ids.includes(ruleId) && payments.has(seq) && !matched.has(seq))
    .map(({ case_id }) => case_id);
}

/* ---- Checking a translation against its text ---- */

type PlacedLeaf = Leaf & { isNegated: boolean };

function leavesOf(condition: Condition, isNegated = false): PlacedLeaf[] {
  if ("all" in condition) return condition.all.flatMap((part) => leavesOf(part, isNegated));
  if ("any" in condition) return condition.any.flatMap((part) => leavesOf(part, isNegated));
  if ("not" in condition) return leavesOf(condition.not, !isNegated);
  return [{ ...condition, isNegated }];
}

/** What is wrong with a translation, as far as code can tell. Empty when nothing is. */
export function checkTranslation(text: string, { rule, unknown_terms }: CompiledRule): string[] {
  const leaves = leavesOf(rule.when);
  const hasUnknown = leaves.some(({ fact }) => fact.startsWith(UNKNOWN));
  const problems = leaves.flatMap(checkLeaf);
  if (hasUnknown !== unknown_terms.length > 0) {
    problems.push("unknown terms must be both in the rule and in unknown_terms");
  }
  return [...problems, ...checkFigures(text, leaves, hasUnknown), ...checkQuotes(text, leaves)];
}

function checkLeaf({ fact, op, value }: Leaf): string[] {
  if (fact.startsWith(UNKNOWN)) return [];
  if (!Object.hasOwn(RULE_FACTS, fact)) return [`${fact} is not a known fact`];
  const { type } = RULE_FACTS[fact];
  const isList = Array.isArray(value) && value.length > 0 && value.every((item) => typeof item === type);
  const fits = {
    eq: typeof value === type,
    neq: typeof value === type,
    gt: type === "number" && typeof value === "number",
    gte: type === "number" && typeof value === "number",
    lt: type === "number" && typeof value === "number",
    lte: type === "number" && typeof value === "number",
    in: isList,
    not_in: isList,
    contains_any: type === "string" && isList,
    is_missing: typeof value === "boolean",
  }[op];
  return fits ? [] : [`${op} ${JSON.stringify(value)} does not fit ${fact}, which is a ${type}`];
}

const QUOTED = /["“”]([^"“”]+)["“”]/g;
/** A word with a number in it, such as ACC-1 or R-NEW-1, is a name and not a figure. */
const NAME_WITH_NUMBER = /\p{L}[\p{L}\p{N}]*(?:-[\p{L}\p{N}]+)+/gu;
const WORDS = "zero one two three four five six seven eight nine ten eleven twelve".split(" ");
/** What "2 hours" or "5 lakh" may become in the units of the facts. */
const SCALES: [RegExp, number[]][] = [
  [/^(?:hours?|hrs?)\b/, [60]],
  [/^days?\b/, [1440]],
  [/^weeks?\b/, [7, 10_080]],
  [/^months?\b/, [30, 43_200]],
  [/^years?\b/, [365]],
  [/^(?:k|thousand)\b/, [1e3]],
  [/^(?:lakhs?|lacs?)\b/, [1e5]],
  [/^million\b/, [1e6]],
  [/^crores?\b/, [1e7]],
  [/^(?:times|x)\b/, [100]],
];

type TextFigure = { shown: string; values: number[]; before: string; after: string };

function readFigures(text: string): TextFigure[] {
  return [...text.matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((match) => {
    const shown = match[0].replace(/,+$/, "");
    const value = Number(shown.replaceAll(",", ""));
    const after = text.slice(match.index + shown.length).trimStart();
    const scales = SCALES.find(([pattern]) => pattern.test(after))?.[1] ?? [];
    return {
      shown,
      values: [value, ...scales.map((scale) => value * scale)],
      before: text.slice(0, match.index).trimEnd(),
      after,
    };
  });
}

/** The operator that the words around a figure ask for, or null when they do not say. */
function wantedOperator({ before, after }: TextFigure): Operator | null {
  if (/^(?:[\p{L}%]+\s+){0,3}?(?:or|and)\s+(?:more|above|over|higher|greater|older|longer)\b/u.test(after)) return "gte";
  if (/^(?:[\p{L}%]+\s+){0,3}?(?:or|and)\s+(?:less|fewer|below|under|lower|younger)\b/u.test(after)) return "lte";
  if (/\b(?:at least|(?:no|not) (?:less|fewer) than|minimum of)$/.test(before)) return "gte";
  if (/\b(?:at most|up to|within|(?:no|not) more than|maximum of)$/.test(before)) return "lte";
  if (/\b(?:more than|greater than|over|above|exceeds|exceeding)$/.test(before)) return "gt";
  if (/\b(?:less than|fewer than|under|below)$/.test(before)) return "lt";
  return null;
}

/** Every figure of the text must be in the translation, with the right operator, and none extra. */
function checkFigures(text: string, leaves: PlacedLeaf[], hasUnknown: boolean): string[] {
  const plain = text
    .replace(/[০-৯]/g, (digit) => String(digit.charCodeAt(0) - 0x09e6))
    .toLowerCase()
    .replace(QUOTED, " ")
    .replace(NAME_WITH_NUMBER, " ");
  const figures = readFigures(plain);
  const problems: string[] = [];

  const allowed = new Set(figures.flatMap(({ values }) => values));
  WORDS.forEach((word, i) => {
    if (new RegExp(`\\b${word}\\b`).test(plain)) for (const scale of [1, 60, 100]) allowed.add(i * scale);
  });
  if (/\bhour\b/.test(plain)) allowed.add(60).add(30);
  if (/\b(?:twice|double)\b/.test(plain)) allowed.add(200);
  if (/\btriple\b/.test(plain)) allowed.add(300);
  if (/\byear\b/.test(plain)) allowed.add(365);

  const used = new Set<number>();
  for (const { fact, op, value, isNegated } of leaves) {
    for (const built of RULE_FACTS[fact]?.builtIn ?? []) used.add(built);
    for (const item of Array.isArray(value) ? value : [value]) {
      if (typeof item === "string") {
        for (const digits of item.match(/\d+/g) ?? []) used.add(Number(digits));
      }
      if (typeof item !== "number") continue;
      used.add(item);
      const isAny = (op === "gte" && item === 1) || (op === "gt" && item === 0); // "any failed login"
      if (!allowed.has(item) && !isAny) problems.push(`${item} is not in the rule's text`);
      const wanted = figures.filter(({ values }) => values.includes(item)).map(wantedOperator);
      const isCompared = ["gt", "gte", "lt", "lte"].includes(op) && !isNegated;
      if (isCompared && wanted.length > 0 && !wanted.includes(null) && !wanted.includes(op)) {
        problems.push(`${fact} ${op} ${item} should be ${wanted[0]}`);
      }
    }
  }
  if (!hasUnknown) {
    for (const { shown, values } of figures) {
      if (!values.some((value) => used.has(value))) problems.push(`the ${shown} of the text is missing`);
    }
  }
  return problems;
}

/** Quoted words must arrive unchanged, and the memo must not be searched for any others. */
function checkQuotes(text: string, leaves: Leaf[]): string[] {
  const searched = leaves.flatMap(({ value }) => (Array.isArray(value) ? value : [value]));
  const known = new Set(searched.filter((value) => typeof value === "string").map(simple));
  const quoted = [...text.matchAll(QUOTED)].map(([, words]) => words.trim());
  const memoWords = leaves
    .filter(({ op }) => op === "contains_any")
    .flatMap(({ value }) => (Array.isArray(value) ? value.map(String) : []));
  return [
    ...quoted.filter((words) => !known.has(simple(words))).map((words) => `“${words}” is missing`),
    ...memoWords
      .filter((words) => !simple(text).includes(simple(words)))
      .map((words) => `“${words}” is not in the rule's text`),
  ];
}
