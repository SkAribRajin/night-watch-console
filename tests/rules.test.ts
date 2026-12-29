import { describe, expect, it } from "vitest";
import {
  backtest, casesNotReproduced, checkTranslation, compiledRuleSchema, findMissed, holds, valuesSeen,
  missedClues, type CompiledRule, type Condition,
} from "@/lib/rules";
import type { Night } from "@/lib/types";
import { loadNight, NIGHTS } from "./helpers";

const leaf = (fact: string, op: string, value: unknown) => ({ fact, op, value }) as Condition;
const compile = (when: Condition, then = {}, unknown_terms: string[] = []): CompiledRule => ({
  rule: { when, then: { decision: "HOLD", reason: "NONE", keep_checking: true, ...then } },
  unknown_terms,
});

/** Right translations, by the family in the rule's id. Figures and words come from the rule's text. */
function translate(id: string, text: string): CompiledRule {
  const [first] = (text.match(/\d+/g) ?? []).map(Number);
  const words = [...text.matchAll(/"([^"]+)"/g)].map(([, word]) => word);
  const isNew = leaf("f.payee_is_new", "eq", true);
  const family = id.split("-")[1];
  const minutes = Number(/(\d+) minutes ago/.exec(text)?.[1]);
  const when: Record<string, Condition> = {
    ATO: { all: [leaf("f.mins_since_sim_swap", "lte", first), isNew] },
    SES: { all: [leaf("event.customer.segment", "eq", "ELDERLY"), leaf("event.memo", "contains_any", words)] },
    BIG: leaf("event.amount", "gte", first),
    MULE: leaf("f.mfs_agents_90m", "gte", 3),
    CARD: leaf("f.small_card_tests_10m", "gte", 3),
    DORM: { all: [leaf("event.customer.last_active_days", "gte", first), leaf("f.mins_since_device_change", "lte", minutes)] },
    NEW: { all: [leaf("event.amount", "gte", first), isNew] },
  };
  return compile(when[family]);
}
const compileAll = (night: Night) =>
  new Map(night.rules.rules.map(({ id, text }) => [id, translate(id, text)]));
const seqs = (events: { seq: number }[]) => events.map(({ seq }) => seq);

describe.each(NIGHTS)("the rules of %s", (name) => {
  const night = loadNight(name);
  it.each(night.rules.rules)("$id: a right translation passes and reproduces its cases", ({ id, text }) => {
    const compiled = translate(id, text);
    expect(compiledRuleSchema.safeParse(compiled).success).toBe(true);
    expect(checkTranslation(text, compiled)).toEqual([]);
    expect(casesNotReproduced(night, id, compiled.rule.when)).toEqual([]);
  });
});

describe("missed events", () => {
  const night = loadNight("night-42");

  it("are seq 15 and 16 on night 42, by the rule for new payees, and none on night 43", () => {
    const missed = findMissed(night, compileAll(night));
    expect(missed.map(({ event, ruleIds }) => [event.seq, ruleIds])).toEqual([[15, ["R-NEW-1"]], [16, ["R-NEW-1"]]]);
    const other = loadNight("night-43");
    expect(findMissed(other, compileAll(other))).toEqual([]);
  });

  it("follow the night: not listed when held, when the rule is off, or without a translation", () => {
    const held = loadNight("night-42", (raw) => raw.held.push({ case_id: "NEW", seq: 15, rule_ids: ["R-NEW-1"] }));
    expect(seqs(findMissed(held, compileAll(held)).map(({ event }) => event))).toEqual([16]);
    const off = loadNight("night-42", (raw) => { raw.rules.rules.at(-1).enabled = false; });
    expect(findMissed(off, compileAll(off))).toEqual([]);
    expect(findMissed(night, new Map())).toEqual([]);
  });

  it("respect a rule that approves and stops, if it comes first", () => {
    const approve = (priority: number, keep_checking: boolean) => {
      const changed = loadNight("night-42", (raw) =>
        raw.rules.rules.push({ id: "OK", priority, enabled: true, text: "" }));
      const rules = compileAll(night)
        .set("OK", compile(leaf("event.amount", "eq", 68000), { decision: "APPROVE", keep_checking }));
      return seqs(findMissed(changed, rules).map(({ event }) => event));
    };
    expect(approve(5, false)).toEqual([16]);
    expect(approve(99, false)).toEqual([15, 16]);
    expect(approve(5, true)).toEqual([15, 16]);
  });

  describe("give a clue when they went another way than the held ones", () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const clues = (change?: (raw: any) => void) => {
      const changed = loadNight("night-42", change);
      return missedClues(changed, findMissed(changed, compileAll(changed)));
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const event = (raw: any, seq: number) => raw.events.find((item: any) => item.seq === seq);
    /** Swaps where a transfer went. */
    const move = (raw: unknown, seq: number, rail: string, account: string) => {
      const { counterparty } = Object.assign(event(raw, seq), { rail });
      counterparty.account_id = account;
    };

    it("on night 42: both inside the bank, all 4 held ones outside", () => {
      expect(clues()).toEqual([{ ruleId: "R-NEW-1", wentInside: true, missed: 2, held: 4 }]);
    });
    it("also the other way round", () => {
      const found = clues((raw) => {
        for (const seq of [15, 16]) move(raw, seq, "NPSB", "X-900");
        for (const seq of [10, 12, 26, 28]) move(raw, seq, "INTERNAL", "A-900");
      });
      expect(found).toEqual([{ ruleId: "R-NEW-1", wentInside: false, missed: 2, held: 4 }]);
    });
    it("but not when one missed or held payment breaks the pattern", () => {
      expect(clues((raw) => move(raw, 15, "NPSB", "X-900"))).toEqual([]);
      expect(clues((raw) => move(raw, 28, "INTERNAL", "A-900"))).toEqual([]);
    });
    it("nor with a single held payment to compare with, nor with nothing missed", () => {
      const few = clues((raw) => {
        for (const held of raw.held.filter(({ seq }: { seq: number }) => seq !== 28)) {
          held.rule_ids = held.rule_ids.filter((id: string) => id !== "R-NEW-1");
        }
      });
      expect(few).toEqual([]);
      expect(missedClues(night, [])).toEqual([]);
    });
  });

  it("match exactly the held event for the rules on agents and cards", () => {
    const rules = compileAll(night);
    expect(seqs(backtest(night, rules.get("R-MULE-1")!.rule.when))).toEqual([19]);
    expect(seqs(backtest(night, rules.get("R-CARD-1")!.rule.when))).toEqual([23]);
  });
});

describe("conditions", () => {
  const facts: Record<string, unknown> = { n: 5, yes: true, memo: "Lottery ফি" };
  const check = (condition: Condition) => holds(condition, (fact) => facts[fact]);

  it.each([
    ["n", "eq", 5, true], ["n", "neq", 5, false], ["n", "gt", 5, false], ["n", "gte", 5, true],
    ["n", "lt", 5, false], ["n", "lte", 5, true], ["n", "in", [4, 5], true], ["n", "not_in", [4, 5], false],
    ["yes", "eq", 1, false], ["yes", "gte", 1, false], ["n", "eq", "5", false],
    ["memo", "contains_any", ["prize", "LOTTERY"], true], ["memo", "contains_any", ["ফি"], true],
    ["memo", "contains_any", [""], false],
    ["none", "neq", 5, false], ["none", "not_in", [5], false], ["none", "lt", 5, false],
    ["none", "is_missing", true, true], ["n", "is_missing", true, false], ["n", "is_missing", false, true],
  ])("%s %s %j is %s", (fact, op, value, expected) => {
    expect(check(leaf(fact, op, value))).toBe(expected);
  });

  it("combine with all, any and not", () => {
    const yes = leaf("n", "eq", 5);
    const no = leaf("n", "eq", 6);
    expect(check({ all: [yes, no] })).toBe(false);
    expect(check({ any: [yes, no] })).toBe(true);
    expect(check({ all: [yes, { not: no }] })).toBe(true);
  });

  it("know nothing about facts outside the list", () => {
    const night = loadNight("night-42");
    expect(backtest(night, leaf("unknown.risk_score", "gte", 1))).toEqual([]);
    expect(backtest(night, leaf("event.customer.id", "neq", ""))).toEqual([]);
    expect(backtest(night, leaf("event.constructor.name", "neq", ""))).toEqual([]);
  });
});

describe("checking a translation", () => {
  const problems = (text: string, when: Condition, unknown: string[] = []) =>
    checkTranslation(text, compile(when, {}, unknown));
  const amount = (op: string, value: unknown) => leaf("event.amount", op, value);

  it.each([
    ["the amount is 50000 Taka or more", amount("gt", 50000)],
    ["the amount is 50000 Taka or more", amount("gte", 5000)],
    ["the amount is more than 50000 Taka", amount("gte", 50000)],
    ["the amount is no more than 50000 Taka", amount("lt", 50000)],
    ["the amount is 50000 Taka or more and the account is 90 days old or less", amount("gte", 50000)],
    ["the amount is 50000 Taka or more", amount("gte", "50000")],
    ["the amount is 50000 Taka or more", amount("contains_any", ["50000"])],
    ["the memo contains \"prize\" or \"tax\"", leaf("event.memo", "contains_any", ["prize"])],
    ["the memo contains \"prize\"", leaf("event.memo", "contains_any", ["prize", "lottery"])],
    ["it used 3 or more agents in the 30 minutes before", leaf("f.mfs_agents_90m", "gte", 3)],
    ["the risk score is 80 or more", leaf("event.risk_score", "gte", 80)],
    ["the risk score is 80 or more", leaf("unknown.risk_score", "gte", 80)], // not reported as unknown
  ])("finds the mistake in %s as %j", (text, when) => {
    expect(problems(text, when)).not.toEqual([]);
  });

  it.each([
    ["the amount is 5 lakh Taka or more", amount("gte", 500000)],
    ["the amount is ৫০,০০০ Taka or more", amount("gte", 50000)],
    ["the amount is at least 1,50,000 Taka", amount("gte", 150000)],
    ["the SIM was swapped within 2 hours", leaf("f.mins_since_sim_swap", "lte", 120)],
    ["the SIM was swapped in the last hour", leaf("f.mins_since_sim_swap", "lte", 60)],
    ["there were two or more failed logins", leaf("f.failed_logins_60m", "gte", 2)],
    ["there was any failed login", leaf("f.failed_logins_60m", "gte", 1)],
    ["it is 3 times the monthly average or more", leaf("f.amount_pct_of_avg", "gte", 300)],
    ["the customer is aged 60 or more", leaf("event.customer.age_band", "eq", "60+")],
    ["it is not under 500 Taka", { not: amount("lt", 500) }],
    ["the transfer goes from ACC-12", leaf("event.type", "eq", "TRANSFER")],
  ])("accepts %s as %j", (text, when) => {
    expect(problems(text, when as Condition)).toEqual([]);
  });

  it("accepts an unknown term that is reported", () => {
    expect(problems("the risk score is 80 or more", leaf("unknown.risk_score", "gte", 80), ["risk score"])).toEqual([]);
  });
});

it("tells the AI how the night spells its values, without memos", () => {
  const seen = valuesSeen(loadNight("night-42"));
  expect(seen["event.customer.segment"]).toContain("ELDERLY");
  expect(seen).not.toHaveProperty("event.memo");
});
