import { caseTimeline } from "./night";
import { caseSignals } from "./signals";
import type { Customer, HeldCase, MemoRisk, Night, NightEvent, Signal, Verdict } from "./types";

export type CaseStatus = "OPEN" | Verdict;

/** A rule that held a case. `text` is null when the night's ruleset does not list the rule. */
export type HoldingRule = { id: string; text: string | null };

export type QueueRow = {
  caseId: string;
  customerName: string;
  type: NightEvent["type"];
  /** Null when the held event does not move money. */
  amount: number | null;
  rules: HoldingRule[];
  highSignals: number;
  memoRisk: MemoRisk | null;
  /** An elderly customer with a high-risk memo: a scammer may still be on the phone with them. */
  callFirst: boolean;
  status: CaseStatus;
};

/**
 * One row per held case. Open cases come first, then customers to call at once, then most high
 * signals (a high-risk memo counts as one), then largest amount. Memo risks come from the AI, by
 * case id; cases without one are ordered by the evidence alone.
 */
export function buildQueue(
  night: Night,
  verdicts: Record<string, Verdict> = {},
  memoRisks: Record<string, MemoRisk> = {},
): QueueRow[] {
  const events = new Map(night.events.map((event) => [event.seq, event]));
  const names = new Map(night.customers.map(({ id, name }) => [id, name]));
  return night.held
    .map((held): QueueRow => {
      const event = events.get(held.seq)!; // loading a night guarantees the event exists
      const signals = caseSignals(night, held.case_id);
      const memoRisk = memoRisks[held.case_id] ?? null;
      return {
        caseId: held.case_id,
        customerName: names.get(event.customer.id) ?? event.customer.id,
        type: event.type,
        amount: "amount" in event ? event.amount : null,
        rules: holdingRules(night, held),
        highSignals: countHigh(signals),
        memoRisk,
        callFirst: memoRisk === "high" && signals.some(({ id }) => id === "elderly"),
        status: verdicts[held.case_id] ?? "OPEN",
      };
    })
    .sort(
      (a, b) =>
        Number(b.status === "OPEN") - Number(a.status === "OPEN") ||
        Number(b.callFirst) - Number(a.callFirst) ||
        urgency(b) - urgency(a) ||
        (b.amount ?? 0) - (a.amount ?? 0),
    );
}

export type CaseFile = {
  held: HeldCase;
  event: NightEvent;
  /** The held event's own copy of the profile, plus the name if the file has one. */
  customer: NightEvent["customer"] & Partial<Pick<Customer, "name" | "account_id">>;
  timeline: NightEvent[];
  /** Events the signals cite that are not in the timeline, such as another customer's transfer. */
  related: NightEvent[];
  signals: Signal[];
  linked: LinkedCase[];
  rules: HoldingRule[];
};

export type LinkedCase = { caseId: string; reasons: string[] };

/** Everything the case page shows, or null if the night has no such case. */
export function getCaseFile(night: Night, caseId: string): CaseFile | null {
  const held = night.held.find(({ case_id }) => case_id === caseId);
  const event = held && night.events.find(({ seq }) => seq === held.seq);
  if (!held || !event) return null;

  const timeline = caseTimeline(night, held);
  const signals = caseSignals(night, caseId);
  const shown = new Set(timeline.map(({ seq }) => seq));
  const cited = new Set(signals.flatMap(({ evidence_seqs }) => evidence_seqs));
  const profile = night.customers.find(({ id }) => id === event.customer.id);

  return {
    held,
    event,
    customer: { ...event.customer, name: profile?.name, account_id: profile?.account_id },
    timeline,
    related: night.events.filter(({ seq }) => cited.has(seq) && !shown.has(seq)),
    signals,
    linked: linkedCases(night, held, event, signals),
    rules: holdingRules(night, held),
  };
}

/** One event of a story, with the signals it is the evidence for. */
export type Step = {
  event: NightEvent;
  isHeld: boolean;
  reasons: Signal[];
  /** Milliseconds since the step before, or null for the first. */
  gap: number | null;
};

/**
 * Everything that explains a case, in order: the customer's own events, money received, evidence
 * from other customers, and `alsoSeqs`, such as the other steps of a mule chain.
 */
export function caseSteps(night: Night, file: CaseFile, alsoSeqs: number[] = []): Step[] {
  const seqs = new Set([
    ...file.timeline.map(({ seq }) => seq),
    ...file.related.map(({ seq }) => seq),
    ...alsoSeqs,
  ]);
  return toSteps(night, seqs, file.held.seq, file.signals);
}

export function toSteps(
  night: Night,
  seqs: Set<number>,
  heldSeq?: number,
  signals: Signal[] = [],
): Step[] {
  const events = night.events.filter(({ seq }) => seqs.has(seq));
  return events.map((event, i) => ({
    event,
    isHeld: event.seq === heldSeq,
    reasons: signals.filter(({ evidence_seqs }) => evidence_seqs.includes(event.seq)),
    gap: i === 0 ? null : Date.parse(event.ts) - Date.parse(events[i - 1].ts),
  }));
}

/** Other held cases that share this case's payee or customer, with the reason for each link. */
function linkedCases(
  night: Night,
  held: HeldCase,
  event: NightEvent,
  signals: Signal[],
): LinkedCase[] {
  const evidence = (id: string) => signals.find((signal) => signal.id === id)?.evidence_seqs ?? [];
  const samePayee = new Set(evidence("shared_payee"));
  const payee = event.type === "TRANSFER" ? event.counterparty.account_id : "";
  const customers = new Map(night.events.map(({ seq, customer }) => [seq, customer.id]));

  return night.held.flatMap((other) => {
    if (other.case_id === held.case_id) return [];
    const reasons = [
      ...(samePayee.has(other.seq) ? [`Same payee ${payee}`] : []),
      ...(customers.get(other.seq) === event.customer.id ? ["Same customer"] : []),
    ];
    return reasons.length > 0 ? [{ caseId: other.case_id, reasons }] : [];
  });
}

function holdingRules(night: Night, { rule_ids }: HeldCase): HoldingRule[] {
  return rule_ids.map((id) => ({
    id,
    text: night.rules.rules.find((rule) => rule.id === id)?.text ?? null,
  }));
}

const urgency = ({ highSignals, memoRisk }: QueueRow) =>
  highSignals + (memoRisk === "high" ? 1 : 0);

const countHigh = (signals: Signal[]) =>
  signals.filter(({ severity }) => severity === "high").length;
