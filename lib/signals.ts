import { formatCount as count, formatTaka } from "./format";
import type { EventType, HeldCase, Night, NightEvent, Severity, Signal } from "./types";

/*
 * The fact engine (spec section 6). computeFacts() measures an event; eventSignals() words those
 * measurements for people and for the AI. Nothing here guesses: every fact lists its evidence.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Bangladesh is UTC+6 all year, with no daylight saving. */
const DHAKA_OFFSET = 6 * HOUR;
/** Fraudsters "warm up" a payee with a small payment first, so a few days prove nothing. */
const TRUSTED_PAYEE_DAYS = 30;

type EventOf<T extends EventType> = Extract<NightEvent, { type: T }>;
export type MoneyOut = EventOf<"TRANSFER" | "MFS_CASHOUT" | "CARD_TXN">;
type Credit = EventOf<"TRANSFER" | "SALARY_CREDIT" | "REMITTANCE_IN">;

export type Fact<T> = { value: T; seqs: number[] };

/**
 * Facts about one event. The names match the rule lab's `f.*` facts (spec section 10).
 * A fact is absent when it does not apply or never happened tonight.
 */
export type Facts = {
  mins_since_sim_swap?: Fact<number>;
  failed_logins_60m: Fact<number>;
  mins_since_password_reset?: Fact<number>;
  mins_since_device_change?: Fact<number>;
  mins_since_beneficiary_add?: Fact<number>;
  away_from_home?: Fact<boolean>;
  payee_is_new?: Fact<boolean>;
  payee_known_days?: Fact<number>;
  payee_shared?: Fact<boolean>;
  amount_pct_of_avg?: Fact<number>;
  /** When true, seqs holds every credit and payment that was added up. */
  pass_through?: Fact<boolean>;
  mfs_agents_90m?: Fact<number>;
  small_card_tests_10m?: Fact<number>;
};

/** Lookups built once per night, so measuring an event never rescans the whole file. */
type NightIndex = {
  bySeq: Map<number, NightEvent>;
  time: Map<number, number>;
  byCustomer: Map<string, NightEvent[]>;
  outByAccount: Map<string, MoneyOut[]>;
  creditsByAccount: Map<string, Credit[]>;
  transfersByPayee: Map<string, EventOf<"TRANSFER">[]>;
  paymentsByCard: Map<string, EventOf<"CARD_TXN">[]>;
  caseById: Map<string, HeldCase>;
  casesByCustomer: Map<string, HeldCase[]>;
};

/** Loaded nights are never modified, so an index stays valid for as long as its night exists. */
const indexes = new WeakMap<Night, NightIndex>();

function getIndex(night: Night): NightIndex {
  let index = indexes.get(night);
  if (!index) indexes.set(night, (index = buildIndex(night)));
  return index;
}

function buildIndex(night: Night): NightIndex {
  const index: NightIndex = {
    bySeq: new Map(),
    time: new Map(),
    byCustomer: new Map(),
    outByAccount: new Map(),
    creditsByAccount: new Map(),
    transfersByPayee: new Map(),
    paymentsByCard: new Map(),
    caseById: new Map(),
    casesByCustomer: new Map(),
  };
  for (const event of night.events) {
    index.bySeq.set(event.seq, event);
    index.time.set(event.seq, Date.parse(event.ts));
    append(index.byCustomer, event.customer.id, event);
    if (isMoneyOut(event)) append(index.outByAccount, event.account_id, event);
    if (event.type === "TRANSFER") {
      append(index.creditsByAccount, event.counterparty.account_id, event);
      append(index.transfersByPayee, event.counterparty.account_id, event);
    }
    if (event.type === "CARD_TXN") append(index.paymentsByCard, event.card_id, event);
    if (event.type === "SALARY_CREDIT" || event.type === "REMITTANCE_IN") {
      append(index.creditsByAccount, event.account_id, event);
    }
  }
  for (const held of night.held) {
    index.caseById.set(held.case_id, held);
    const event = index.bySeq.get(held.seq);
    if (event) append(index.casesByCustomer, event.customer.id, held);
  }
  return index;
}

function append<T>(map: Map<string, T[]>, key: string, item: T): void {
  const list = map.get(key);
  if (list) list.push(item);
  else map.set(key, [item]);
}

export function isMoneyOut(event: NightEvent): event is MoneyOut {
  return event.type === "TRANSFER" || event.type === "MFS_CASHOUT" || event.type === "CARD_TXN";
}

/** Compares names typed by people or systems: "dhaka " is Dhaka. */
const isSameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

const seqsOf = (events: { seq: number }[]) => events.map(({ seq }) => seq);

/** Measures any event of the night, held or not. Returns null if there is no such event. */
export function computeFacts(night: Night, seq: number): Facts | null {
  const index = getIndex(night);
  const event = index.bySeq.get(seq);
  if (!event) return null;

  const now = index.time.get(seq)!;
  /** Milliseconds from an earlier event to this one. */
  const age = (other: NightEvent) => now - index.time.get(other.seq)!;
  const isBefore = (other: NightEvent) => other.seq < seq && age(other) >= 0;
  const isWithin = (other: NightEvent, minutes: number) =>
    isBefore(other) && age(other) <= minutes * MINUTE;
  const minutesSince = (other: NightEvent | undefined): Fact<number> | undefined =>
    other && { value: Math.floor(age(other) / MINUTE), seqs: [other.seq] };

  const { customer } = event;
  const history = (index.byCustomer.get(customer.id) ?? []).filter(isBefore);
  const latest = (type: EventType) => history.findLast((other) => other.type === type);
  const failedLogins = history.filter(
    (other) => other.type === "LOGIN" && !other.success && isWithin(other, 60),
  );

  const facts: Facts = {
    mins_since_sim_swap: minutesSince(latest("SIM_SWAP")),
    failed_logins_60m: { value: failedLogins.length, seqs: seqsOf(failedLogins) },
    mins_since_password_reset: minutesSince(latest("PASSWORD_RESET")),
    mins_since_device_change: minutesSince(latest("DEVICE_CHANGE")),
  };

  if ("geo" in event) {
    facts.away_from_home = { value: !isSameText(event.geo, customer.home_geo), seqs: [seq] };
  }

  if (isMoneyOut(event)) {
    facts.amount_pct_of_avg = {
      value: Math.floor((event.amount * 100) / Math.max(1, customer.avg_monthly_out)),
      seqs: [seq],
    };
    facts.pass_through = findPassThrough(index, event, isBefore, isWithin);
  }

  if (event.type === "TRANSFER") {
    const { account_id: payee, first_seen } = event.counterparty;
    const others = index.transfersByPayee
      .get(payee)!
      .filter((other) => other.customer.id !== customer.id);
    facts.mins_since_beneficiary_add = minutesSince(
      history.findLast(
        (other) => other.type === "BENEFICIARY_ADD" && other.beneficiary.account_id === payee,
      ),
    );
    facts.payee_is_new = { value: first_seen === null, seqs: [seq] };
    if (first_seen !== null) {
      const today = Math.floor((now + DHAKA_OFFSET) / DAY);
      // A first_seen after tonight is bad data: treat the payee as first seen today, not trusted.
      const days = Math.max(0, today - Date.parse(first_seen) / DAY);
      facts.payee_known_days = { value: days, seqs: [seq] };
    }
    facts.payee_shared = { value: others.length > 0, seqs: seqsOf(others) };
  }

  if (event.type === "MFS_CASHOUT") {
    const cashouts = index.outByAccount
      .get(event.account_id)!
      .filter((other) => other.type === "MFS_CASHOUT")
      .filter((other) => other === event || isWithin(other, 90));
    facts.mfs_agents_90m = {
      value: new Set(cashouts.map(({ agent_id }) => agent_id)).size,
      seqs: seqsOf(cashouts),
    };
  }

  if (event.type === "CARD_TXN") {
    const tests = index.paymentsByCard
      .get(event.card_id)!
      .filter((other) => other.amount <= 100 && isWithin(other, 10));
    facts.small_card_tests_10m = { value: tests.length, seqs: seqsOf(tests) };
  }

  return facts;
}

/**
 * Money that arrived within the last hour and has left again: the payments add up to 80% to 150%
 * of the credits. Far more than that is the customer's own money. A salary or remittance only
 * counts for a young account: spending one's own income is normal life.
 *
 * The sum is tried from each credit onwards, earliest first, so that unrelated money received
 * earlier in the hour cannot hide a later pass-through.
 */
function findPassThrough(
  index: NightIndex,
  event: MoneyOut,
  isBefore: (other: NightEvent) => boolean,
  isWithin: (other: NightEvent, minutes: number) => boolean,
): Fact<boolean> {
  const isYoung = event.customer.account_age_days < 90;
  const credits = (index.creditsByAccount.get(event.account_id) ?? []).filter(
    (credit) =>
      isWithin(credit, 60) &&
      (credit.type === "TRANSFER" ? credit.account_id !== event.account_id : isYoung),
  );
  const payments = index.outByAccount
    .get(event.account_id)!
    .filter((other) => other === event || isBefore(other));

  for (const [i, first] of credits.entries()) {
    const received = credits.slice(i);
    const sent = payments.filter(({ seq }) => seq > first.seq);
    const moneyIn = total(received);
    const moneyOut = total(sent);
    if (moneyIn > 0 && moneyOut * 100 >= moneyIn * 80 && moneyOut * 100 <= moneyIn * 150) {
      return { value: true, seqs: seqsOf([...received, ...sent]).sort((a, b) => a - b) };
    }
  }
  return { value: false, seqs: [] };
}

const total = (events: { amount: number }[]) =>
  events.reduce((sum, { amount }) => sum + amount, 0);

const SEVERITY_ORDER: Record<Severity, number> = { high: 0, medium: 1, low: 2, good: 3 };

/** The signals of a held case, most severe first. Empty if there is no such case. */
export function caseSignals(night: Night, caseId: string): Signal[] {
  const held = getIndex(night).caseById.get(caseId);
  return held ? eventSignals(night, held.seq) : [];
}

/** The signals of any event, most severe first. */
export function eventSignals(night: Night, seq: number): Signal[] {
  const facts = computeFacts(night, seq);
  if (!facts) return [];
  const index = getIndex(night);
  const event = index.bySeq.get(seq)!;
  const { customer } = event;

  const signals: Signal[] = [];
  const add = (
    id: string,
    severity: Severity,
    label: string,
    value: Signal["value"],
    evidence_seqs: number[] = [seq],
  ) => signals.push({ id, label, value, severity, evidence_seqs });
  /** Something that happened N minutes ago: high within the hour, medium earlier tonight. */
  const addRecent = (id: string, fact: Fact<number> | undefined, label: string) => {
    if (!fact) return;
    const severity = fact.value <= 60 ? "high" : "medium";
    add(id, severity, `${label} ${count(fact.value, "minute")} before`, fact.value, fact.seqs);
  };

  addRecent("sim_swap_recent", facts.mins_since_sim_swap, "SIM swapped");

  const failed = facts.failed_logins_60m;
  if (failed.value > 0) {
    add(
      "failed_logins_60m",
      failed.value >= 2 ? "high" : "medium",
      `${count(failed.value, "failed login")} in the 60 minutes before`,
      failed.value,
      failed.seqs,
    );
  }

  const reset = index.bySeq.get(facts.mins_since_password_reset?.seqs[0] ?? NaN);
  if (reset?.type === "PASSWORD_RESET") {
    addRecent(
      "password_reset_recent",
      facts.mins_since_password_reset,
      `Password reset by ${reset.method}`,
    );
  }

  const change = index.bySeq.get(facts.mins_since_device_change?.seqs[0] ?? NaN);
  if (change?.type === "DEVICE_CHANGE") {
    addRecent(
      "device_change_recent",
      facts.mins_since_device_change,
      `Device changed from ${change.old_device_id} to ${change.new_device_id}`,
    );
  }

  if (event.type === "TRANSFER") {
    addRecent(
      "beneficiary_added_recent",
      facts.mins_since_beneficiary_add,
      `Payee ${event.counterparty.account_id} added as a beneficiary`,
    );
  }

  if ("geo" in event && facts.away_from_home) {
    if (facts.away_from_home.value) {
      add("location", "medium", `Away from home: ${event.geo}, home is ${customer.home_geo}`, event.geo);
    } else {
      add("location", "good", `At home in ${event.geo}`, event.geo);
    }
  }

  if (facts.payee_is_new?.value) {
    add("payee_status", "medium", "New payee: never paid before tonight", "new");
  } else if (facts.payee_known_days) {
    const days = facts.payee_known_days.value;
    if (days >= TRUSTED_PAYEE_DAYS) {
      add("payee_status", "good", `Known payee for ${count(days, "day")}`, days);
    } else {
      const since = days === 0 ? "today" : `${count(days, "day")} ago`;
      add("payee_status", "low", `Recent payee: first paid ${since}`, days);
    }
  }

  if (facts.amount_pct_of_avg) {
    const percent = facts.amount_pct_of_avg.value;
    add(
      "amount_vs_average",
      percent >= 500 ? "high" : percent >= 200 ? "medium" : "low",
      `Amount is ${percent}% of the customer's monthly average`,
      percent,
    );
  }

  if (facts.pass_through?.value && isMoneyOut(event)) {
    const moved = facts.pass_through.seqs.map((at) => index.bySeq.get(at) as Credit | MoneyOut);
    const isPayment = (other: Credit | MoneyOut) =>
      isMoneyOut(other) && other.account_id === event.account_id;
    const payments = moved.filter(isPayment);
    const credits = moved.filter((other) => !isPayment(other));
    const minutes = Math.floor((index.time.get(seq)! - index.time.get(credits[0].seq)!) / MINUTE);
    const received =
      credits.length === 1
        ? `${formatTaka(total(credits))} ${count(minutes, "minute")} before`
        : `${formatTaka(total(credits))} in ${credits.length} credits, the first ${count(minutes, "minute")} before`;
    add(
      "pass_through",
      "high",
      `${formatTaka(total(payments))} sent out after receiving ${received}`,
      true,
      facts.pass_through.seqs,
    );
  }

  if (facts.mfs_agents_90m) {
    const { value, seqs } = facts.mfs_agents_90m;
    add(
      "mfs_agents_90m",
      value >= 3 ? "high" : "low",
      `Cash-outs at ${count(value, "MFS agent")} within 90 minutes`,
      value,
      seqs,
    );
  }

  if (facts.small_card_tests_10m && facts.small_card_tests_10m.value > 0) {
    const { value, seqs } = facts.small_card_tests_10m;
    add(
      "small_card_tests_10m",
      value >= 3 ? "high" : "low",
      `${count(value, "card payment")} of 100 Taka or less in the 10 minutes before`,
      value,
      seqs,
    );
  }

  if (event.type === "CARD_TXN" && !isSameText(event.merchant.country, "BD")) {
    const { country } = event.merchant;
    add("foreign_merchant", "medium", `Merchant is outside Bangladesh: ${country}`, country);
  }

  if (customer.last_active_days >= 365) {
    const days = customer.last_active_days;
    add("dormant", "high", `Account was inactive for ${count(days, "day")}`, days);
  }

  if (customer.account_age_days < 90) {
    const days = customer.account_age_days;
    add("young_account", "medium", `Account is only ${count(days, "day")} old`, days);
  }

  if (customer.segment === "ELDERLY" || customer.age_band === "60+") {
    add("elderly", "low", "Elderly customer: a common scam target", true);
  }

  if (event.type === "TRANSFER" && facts.payee_shared?.value) {
    const { seqs } = facts.payee_shared;
    // Many customers pay the same landlord or shop: only a payee new to this customer is alarming.
    const isTrusted = (facts.payee_known_days?.value ?? 0) >= TRUSTED_PAYEE_DAYS;
    const payers = new Set(seqs.map((at) => index.bySeq.get(at)!.customer.id)).size;
    add(
      "shared_payee",
      isTrusted ? "low" : "high",
      `${count(payers, "other customer")} also paid ${event.counterparty.account_id} tonight`,
      payers,
      seqs,
    );
  }

  const otherCases = (index.casesByCustomer.get(customer.id) ?? []).filter(
    (held) => held.seq !== seq,
  );
  if (otherCases.length > 0) {
    const ids = otherCases.map(({ case_id }) => case_id).join(", ");
    add(
      "other_cases_same_customer",
      "medium",
      `Same customer has other held cases tonight: ${ids}`,
      ids,
      seqsOf(otherCases),
    );
  }

  return signals.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}
