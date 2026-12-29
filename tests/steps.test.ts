import { describe, expect, it } from "vitest";
import { caseSteps, getCaseFile } from "@/lib/cases";
import { formatGap } from "@/lib/format";
import { caseGraph, chainGraph, chainOf, findChains, getGraph } from "@/lib/graph";
import { networkHref } from "@/lib/nav";
import { loadNight, NIGHTS } from "./helpers";

function story(name: string, caseId: string) {
  const night = loadNight(name);
  const file = getCaseFile(night, caseId)!;
  const graph = getGraph(night);
  const chains = findChains(graph);
  const chain = chainOf(chains, file.held.seq);
  return {
    file,
    steps: caseSteps(night, file, chain?.edges.map(({ seq }) => seq)),
    money: caseGraph(graph, chains, caseId),
  };
}
const seqs = (edges: { seq: number }[]) => edges.map(({ seq }) => seq);

describe.each(NIGHTS)("every case of %s", (name) => {
  it.each(loadNight(name).held.map(({ case_id }) => case_id))("%s has its own story", (caseId) => {
    const { file, steps, money } = story(name, caseId);
    const shown = steps.map(({ event }) => event.seq);
    expect(shown).toEqual([...shown].sort((a, b) => a - b));
    expect(steps.filter(({ isHeld }) => isHeld).map(({ event }) => event.seq)).toEqual([file.held.seq]);
    // Every number under "Why it was flagged" has a step to jump to.
    for (const { evidence_seqs } of file.signals) {
      for (const seq of evidence_seqs) expect(shown).toContain(seq);
    }
    for (const { from, to } of money.edges) {
      expect(money.nodes.has(from) && money.nodes.has(to)).toBe(true);
    }
  });
});

describe("the money of one case", () => {
  it("is the whole chain when the case is a step of it", () => {
    expect(seqs(story("night-43", "CASE-5").money.edges)).toEqual([23, 24, 26, 28, 29]);
    expect(story("night-43", "CASE-5").steps.map(({ event }) => event.seq)).toEqual(
      expect.arrayContaining([23, 24, 26, 28, 29]),
    );
  });

  it("is only its own otherwise", () => {
    expect(seqs(story("night-43", "CASE-1").money.edges)).toEqual([5]);
    expect(seqs(story("night-43", "CASE-3").money.edges)).toEqual([3, 12]);
  });

  it("includes the other customer who paid the same account", () => {
    expect(seqs(story("night-42", "CASE-6").money.edges)).toEqual([10, 26]);
  });

  it("does not pull a chain into a case about something else, such as a card payment", () => {
    const { money, steps } = story("night-42", "CASE-5");
    expect(seqs(money.edges)).toEqual([14, 15]);
    expect(steps.map(({ event }) => event.seq)).not.toContain(17);
  });
});

it("a chain is drawn with its own movements only", () => {
  const graph = getGraph(loadNight("night-42"));
  const [chain] = findChains(graph);
  expect(seqs(chainGraph(graph, chain).edges)).toEqual([14, 15, 16, 17, 18, 19]);
});

it.each([[0, "0 s"], [30_000, "30 s"], [60_000, "1 min"], [3_599_000, "59 min"], [3_600_000, "1 h"], [3_900_000, "1 h 5 min"]])(
  "%i ms is %s", (ms, text) => expect(formatGap(ms)).toBe(text),
);

it("links to a case, a chain or the whole night", () => {
  expect(networkHref({ caseId: "A&B" })).toBe("/network?case=A%26B");
  expect(networkHref({ chainId: "14" })).toBe("/network?chain=14");
  expect(networkHref()).toBe("/network");
});
