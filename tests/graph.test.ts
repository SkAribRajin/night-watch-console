import { describe, expect, it } from "vitest";
import { buildChainInput, chainInputSchema, checkStory, type ChainStory } from "@/lib/chain-story";
import { findChains, findSharedPayees, getGraph, layoutGraph } from "@/lib/graph";
import type { Night } from "@/lib/types";
import { loadNight, NIGHTS } from "./helpers";

const chainsOf = (night: Night) => findChains(getGraph(night));
const seqsOf = (night: Night) => chainsOf(night).map(({ edges }) => edges.map(({ seq }) => seq));
/** Changes the amount of one event. */
const withAmount = (seq: number, amount: number) =>
  loadNight("night-42", (raw) => {
    raw.events.find((event: { seq: number }) => event.seq === seq).amount = amount;
  });

describe("mule chains", () => {
  it("finds the one chain of night 42", () => {
    const [chain, ...others] = chainsOf(loadNight("night-42"));
    expect(others).toEqual([]);
    expect(chain).toMatchObject({
      accounts: ["bank:A-203", "bank:A-207", "bank:A-208"], moneyIn: 70000, moneyOut: 67000, minutes: 13,
    });
    expect(chain.edges.map(({ seq }) => seq)).toEqual([14, 15, 16, 17, 18, 19]);
  });

  it("finds the one chain of night 43", () => {
    const night = loadNight("night-43");
    expect(seqsOf(night)).toEqual([[23, 24, 26, 28, 29]]);
    expect(chainsOf(night)[0]).toMatchObject({ moneyIn: 46000, moneyOut: 44500, minutes: 22 });
  });

  it("needs two forwarding accounts in a row: A-207 keeping the money breaks the chain", () => {
    expect(seqsOf(withAmount(16, 5000))).toEqual([]);
  });

  it("is not hidden by a large payment of the customer's own money afterwards", () => {
    const night = loadNight("night-42", (raw) => {
      const own = structuredClone(raw.events.find((event: { seq: number }) => event.seq === 15));
      raw.events.push({ ...own, seq: 32, ts: "2026-12-31T22:25:00+06:00", amount: 400000,
        counterparty: { ...own.counterparty, account_id: "X-900" } });
    });
    expect(seqsOf(night)).toEqual([[14, 15, 16, 17, 18, 19]]);
  });

  it("does not link money that waited more than an hour", () => {
    const night = loadNight("night-42", (raw) => {
      for (const event of raw.events) if (event.seq >= 16) event.ts = event.ts.replace("T21", "T23").replace("T22", "T23");
    });
    expect(seqsOf(night)).toEqual([]);
  });

  it("counts several senders into one account as one chain", () => {
    const night = loadNight("night-42", (raw) => {
      const find = (seq: number) => raw.events.find((event: { seq: number }) => event.seq === seq);
      // C-205 sends its remittance of 80,000 on to A-207 as well, instead of paying a hospital.
      const base = structuredClone(find(15));
      const from = find(3);
      raw.events.push({ ...base, seq: 100, ts: "2026-12-31T21:34:00+06:00", customer: from.customer,
        account_id: from.account_id, amount: 78000 });
      find(16).amount = 140000;
      find(16).seq = 101;
      find(17).seq = 102; find(18).seq = 103; find(19).seq = 104;
      find(102).amount = 90000;
      raw.events = raw.events.filter((event: { seq: number }) => event.seq !== 28);
      raw.held = raw.held.filter((held: { case_id: string }) => !/CASE-[47]/.test(held.case_id));
    });
    const [chain, ...others] = chainsOf(night);
    expect(others).toEqual([]);
    expect(chain.accounts).toHaveLength(4);
    expect(chain.moneyIn).toBe(150000);
  });

  it("survives money going round in a circle", () => {
    const night = loadNight("night-42", (raw) => {
      raw.events.find((event: { seq: number }) => event.seq === 16).counterparty.account_id = "A-203";
    });
    const [chain] = chainsOf(night);
    expect(chain.moneyIn).toBe(70000);
    expect(layoutGraph(getGraph(night)).size).toBe(getGraph(night).nodes.size);
  });
});

describe("shared payees", () => {
  it("finds X-551 with both cases, and nothing on night 43", () => {
    const shared = findSharedPayees(loadNight("night-42"));
    expect(shared.map(({ accountId, payments }) => [accountId, payments.map(({ caseId }) => caseId)])).toEqual([
      ["X-551", ["CASE-1", "CASE-6"]],
    ]);
    expect(findSharedPayees(loadNight("night-43"))).toEqual([]);
  });

  it("ignores one customer paying the same account twice", () => {
    const night = loadNight("night-43", (raw) => {
      raw.events.push({ ...raw.events.find((event: { seq: number }) => event.seq === 8), seq: 90 });
    });
    expect(findSharedPayees(night)).toEqual([]);
  });
});

describe("the drawing", () => {
  it.each(NIGHTS)("%s: no two nodes overlap, and money moves to the right", (name) => {
    const graph = getGraph(loadNight(name));
    const places = layoutGraph(graph, chainsOf(loadNight(name)).flatMap(({ accounts }) => accounts));
    const all = [...places.values()];
    expect(all).toHaveLength(graph.nodes.size);
    all.forEach((a, i) =>
      all.slice(i + 1).forEach((b) => {
        expect(a.column !== b.column || Math.abs(a.row - b.row) >= 1).toBe(true);
      }),
    );
    for (const { from, to } of graph.edges) {
      expect(places.get(to)!.column).toBeGreaterThan(places.get(from)!.column);
    }
  });

  it("keeps held accounts and kinds apart", () => {
    const { nodes } = getGraph(loadNight("night-42"));
    expect(nodes.get("bank:A-203")).toMatchObject({ caseIds: ["CASE-5"], owner: { account_age_days: 40 } });
    expect(nodes.get("outside:X-551")).toMatchObject({ caseIds: [], owner: null });
    expect(nodes.get("agent:AG-17")?.kind).toBe("agent");
  });
});

describe("a chain story", () => {
  const night = loadNight("night-42");
  const graph = getGraph(night);
  const input = buildChainInput(night, graph, chainsOf(night)[0]);
  const good: ChainStory = {
    title: "Money passed through three accounts",
    story:
      "70,000 Taka entered ACC-3 from MY at 21:30 (seq 14). It moved on as 68,000 Taka (seq 15) and 67,000 Taka (seq 16). Three cash-outs followed within 13 minutes (seqs 17, 18 and 19).",
    money_in: input.money_in,
    money_out: input.money_out,
    accounts: input.accounts.map(({ account_id }) => account_id),
    recommended_actions: ["Freeze ACC-3 and call its owner."],
  };

  it("gets masked facts only", () => {
    expect(chainInputSchema.safeParse(input).success).toBe(true);
    const text = JSON.stringify(input);
    for (const { id, name, account_id } of night.customers) {
      for (const secret of [id, name, account_id]) expect(text).not.toContain(secret);
    }
    expect(input.accounts.map(({ account_age_days }) => account_age_days)).toEqual([40, 25, 60]);
  });

  it("passes when it is right", () => {
    good.story = good.story.replace("ACC-3", input.accounts[0].account_id);
    good.recommended_actions = [`Freeze ${input.accounts[0].account_id} and call its owner.`];
    expect(checkStory(good, input)).toEqual([]);
  });

  it.each([
    ["other totals", { money_out: 68000 }, "totals"],
    ["a missing account", { accounts: input.accounts.slice(1).map(({ account_id }) => account_id) }, "accounts"],
    ["an invented amount", { story: "99,000 Taka came in (seq 14)." }, "99,000"],
    ["an event of another story", { story: "Money came in (seq 26)." }, "26"],
    ["no event", { story: "Money came in." }, "cites no event"],
    ["an invented account", { recommended_actions: ["Freeze ACC-99."] }, "ACC-99"],
    ["too many sentences", { story: "A (seq 14). B. C. D. E. F." }, "longer"],
  ])("is flagged for %s", (_, change, problem) => {
    expect(checkStory({ ...good, ...change }, input).join("\n")).toContain(problem);
  });
});
