import { z } from "zod";

/*
 * The shape of a night file. Unknown extra fields are accepted and dropped, so nothing
 * reaches the app that is not described here. `truth` is deliberately not part of Night.
 */

/** A date and time with an explicit offset, so it means the same moment in every browser. */
const timestamp = z.iso.datetime({ offset: true });

export const customerSchema = z.object({
  id: z.string(),
  name: z.string(),
  segment: z.string(),
  age_band: z.string(),
  account_id: z.string(),
  home_geo: z.string(),
  avg_monthly_out: z.number(),
  account_age_days: z.number(),
  last_active_days: z.number(),
  balance_start: z.number(),
});

/** Fields every event has. */
const eventBase = {
  seq: z.number().int(),
  ts: timestamp,
  customer: customerSchema.omit({ name: true, account_id: true, balance_start: true }),
};

const payeeSchema = z.object({
  account_id: z.string(),
  bank: z.string(),
  name: z.string(),
});

/** Fields shared by every event that moves money. */
const money = { account_id: z.string(), amount: z.number() };
const memo = z.string().nullish();

export const eventSchema = z.discriminatedUnion("type", [
  z.object({
    ...eventBase,
    type: z.literal("LOGIN"),
    device_id: z.string(),
    geo: z.string(),
    success: z.boolean(),
  }),
  z.object({ ...eventBase, type: z.literal("SIM_SWAP") }),
  z.object({
    ...eventBase,
    type: z.literal("DEVICE_CHANGE"),
    old_device_id: z.string(),
    new_device_id: z.string(),
  }),
  z.object({
    ...eventBase,
    type: z.literal("PASSWORD_RESET"),
    device_id: z.string(),
    method: z.string(),
  }),
  z.object({
    ...eventBase,
    type: z.literal("BENEFICIARY_ADD"),
    beneficiary: payeeSchema,
  }),
  z.object({
    ...eventBase,
    ...money,
    type: z.literal("TRANSFER"),
    rail: z.string(),
    device_id: z.string(),
    geo: z.string(),
    /** first_seen is null when the customer has never paid this payee. */
    counterparty: payeeSchema.extend({ first_seen: z.iso.date().nullable() }),
    memo,
  }),
  z.object({
    ...eventBase,
    ...money,
    type: z.literal("MFS_CASHOUT"),
    agent_id: z.string(),
    geo: z.string(),
    memo,
  }),
  z.object({
    ...eventBase,
    ...money,
    type: z.literal("CARD_TXN"),
    card_id: z.string(),
    merchant: z.object({ id: z.string(), category: z.string(), country: z.string() }),
    entry_mode: z.string(),
  }),
  z.object({
    ...eventBase,
    ...money,
    type: z.literal("SALARY_CREDIT"),
    source: z.string(),
  }),
  z.object({
    ...eventBase,
    ...money,
    type: z.literal("REMITTANCE_IN"),
    source_country: z.string(),
  }),
]);

export const heldCaseSchema = z.object({
  case_id: z.string(),
  seq: z.number().int(),
  rule_ids: z.array(z.string()),
});

export const nightSchema = z.object({
  night: z.string(),
  description: z.string().optional(),
  night_start: timestamp,
  night_end: timestamp,
  customers: z.array(customerSchema),
  events: z.array(eventSchema),
  held: z.array(heldCaseSchema),
  rules: z.object({
    version: z.string(),
    default: z.object({ decision: z.string(), reason: z.string() }),
    rules: z.array(
      z.object({
        id: z.string(),
        priority: z.number(),
        enabled: z.boolean(),
        text: z.string(),
      }),
    ),
  }),
});

export const verdictSchema = z.enum(["FRAUD", "LEGIT", "NEED_MORE_INFO"]);

/** How strongly a memo looks like a scam, as read by the AI. */
export const memoRiskSchema = z.enum(["high", "medium", "low", "none"]);

/** The answer key, by case id. Kept apart from the night (hard rule 2). */
export const truthSchema = z.record(
  z.string(),
  z.object({ verdict: verdictSchema, family: z.string(), why: z.string() }),
);

export type Customer = z.infer<typeof customerSchema>;
export type NightEvent = z.infer<typeof eventSchema>;
export type EventType = NightEvent["type"];
export type HeldCase = z.infer<typeof heldCaseSchema>;
export type Night = z.infer<typeof nightSchema>;
export type Verdict = z.infer<typeof verdictSchema>;
export type MemoRisk = z.infer<typeof memoRiskSchema>;
export type Truth = z.infer<typeof truthSchema>;

/** One override of the AI by an analyst, masked, as later briefs see it. */
export const correctionSchema = z.strictObject({
  signals: z.array(z.string()),
  ai_verdict: verdictSchema,
  human_verdict: verdictSchema,
  note: z.string(),
});

export type Correction = z.infer<typeof correctionSchema>;

/** A signal as the AI receives it. */
export const signalSchema = z.strictObject({
  id: z.string(),
  label: z.string(),
  value: z.union([z.string(), z.number(), z.boolean()]),
  severity: z.string(),
  evidence_seqs: z.array(z.number()),
});

export type Severity = "high" | "medium" | "low" | "good";

/** One fact about an event, in plain English, with the events that prove it. */
export type Signal = {
  id: string;
  label: string;
  value: number | string | boolean;
  /** "good" is a sign of legitimacy. */
  severity: Severity;
  evidence_seqs: number[];
};

export const memoPatternSchema = z.enum([
  "PRIZE_LOTTERY",
  "URGENCY_PRESSURE",
  "AUTHORITY_IMPERSONATION",
  "FAMILY_EMERGENCY",
  "INVESTMENT",
  "BUSINESS_PURPOSE",
  "NONE",
]);

/** What the AI read in one memo. */
export const memoReadingSchema = z.object({
  language: z.enum(["bn", "banglish", "en", "mixed"]),
  english_meaning: z.string(),
  signals: z.array(
    z.object({
      phrase: z.string().describe("Copied exactly from the memo"),
      pattern: memoPatternSchema,
      explanation: z.string(),
    }),
  ),
  risk: memoRiskSchema,
  what_would_confirm: z.string(),
});

const citedClaim = z.object({ text: z.string(), seqs: z.array(z.number().int()) });

/** The AI's brief on one held case. */
export const briefSchema = z.object({
  verdict: verdictSchema,
  family: z.enum([
    "ACCOUNT_TAKEOVER",
    "MULE_ACTIVITY",
    "SOCIAL_ENGINEERING_SCAM",
    "CARD_TESTING",
    "DORMANT_REACTIVATION",
    "NONE",
  ]),
  confidence: z.enum(["high", "medium", "low"]),
  summary: z.string().describe("At most 2 sentences"),
  reasons: z.array(citedClaim).max(4),
  counter_evidence: z.array(citedClaim),
  unknowns: z.array(z.string()),
  next_action: z.string(),
});

export type MemoReading = z.infer<typeof memoReadingSchema>;
export type Brief = z.infer<typeof briefSchema>;
