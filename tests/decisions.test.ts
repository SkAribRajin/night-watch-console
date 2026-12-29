import { beforeEach, describe, expect, it } from "vitest";
import { briefInputSchema, buildBriefInput } from "@/lib/ai/input";
import {
  correctionsFor, decisionStats, decisionsOf, nextOpenCase, nightId, outcomeOf, toCsv,
  useDecisionStore, verdictsOf, type Decision,
} from "@/lib/decisions";
import { choiceFor } from "@/lib/shortcuts";
import type { Verdict } from "@/lib/types";
import { verifyBrief } from "@/lib/verify";
import { loadNight } from "./helpers";

const night = loadNight("night-42");
const decision = (
  caseId: string, aiVerdict: Verdict | null, verdict: Verdict, more: Partial<Decision> = {},
): Decision => ({
  night: nightId(night), caseId, aiVerdict, verdict, analyst: "Mina", secondsToDecide: 20, note: "",
  decidedAt: "2026-12-29T19:15:00.000Z", ...more,
});

describe("the log", () => {
  beforeEach(() => useDecisionStore.setState({ decisions: [] }));

  it("keeps every decision, and the latest one of a case counts", () => {
    const { record } = useDecisionStore.getState();
    record(decision("CASE-1", "FRAUD", "LEGIT"));
    record(decision("CASE-1", "FRAUD", "FRAUD"));
    const { decisions } = useDecisionStore.getState();
    expect(decisions).toHaveLength(2);
    expect(verdictsOf(night, decisions)).toEqual({ "CASE-1": "FRAUD" });
  });

  it("resets one night only", () => {
    const { record, reset } = useDecisionStore.getState();
    const other = loadNight("night-43");
    record(decision("CASE-1", "FRAUD", "FRAUD"));
    record(decision("CASE-1", "LEGIT", "LEGIT", { night: nightId(other) }));
    reset(night);
    const { decisions } = useDecisionStore.getState();
    expect(decisionsOf(night, decisions)).toEqual([]);
    expect(decisionsOf(other, decisions)).toHaveLength(1);
  });

  it("keeps a changed file with the same name apart, but knows the same file again", () => {
    const edited = loadNight("night-42", (raw) => { raw.events[0].amount++; });
    expect(nightId(edited)).not.toBe(nightId(night));
    expect(nightId(loadNight("night-42"))).toBe(nightId(night));
  });

  it("tidies the analyst's name", () => {
    useDecisionStore.getState().setAnalyst("  Mina   Khan ");
    expect(useDecisionStore.getState().analyst).toBe("Mina Khan");
  });
});

describe("next case", () => {
  it("is the first open one, call-first cases before others", () => {
    const risks = { "CASE-2": "high", "CASE-8": "high" } as const;
    expect(nextOpenCase(night, [decision("CASE-2", "FRAUD", "FRAUD")], risks)).toBe("CASE-8");
    expect(nextOpenCase(night, [], {})).toBe("CASE-1");
  });

  it("is null when everything is decided", () => {
    const all = night.held.map(({ case_id }) => decision(case_id, null, "NEED_MORE_INFO"));
    expect(nextOpenCase(night, all, {})).toBeNull();
  });
});

describe("agreement", () => {
  const outcomes = (log: Decision[]) => log.map((item) => outcomeOf(item, log));

  it("tells agreed, overridden and no brief apart", () => {
    expect(outcomes([
      decision("CASE-1", "FRAUD", "FRAUD"),
      decision("CASE-3", "LEGIT", "FRAUD"),
      decision("CASE-4", null, "FRAUD"),
    ])).toEqual(["agreed", "overridden", "no-ai"]);
  });

  it("does not call it an override when more information settled the case", () => {
    expect(outcomes([
      decision("CASE-8", "NEED_MORE_INFO", "NEED_MORE_INFO"),
      decision("CASE-8", "NEED_MORE_INFO", "FRAUD"),
    ])).toEqual(["agreed", "resolved"]);
    expect(outcomes([decision("CASE-8", "NEED_MORE_INFO", "FRAUD")])).toEqual(["overridden"]);
  });

  it("counts cases for agreement and every decision for speed", () => {
    expect(decisionStats(night, [])).toEqual({ decided: 0, agreement: null, averageSeconds: null });
    expect(decisionStats(night, [
      decision("CASE-1", "FRAUD", "LEGIT", { secondsToDecide: 10 }),
      decision("CASE-1", "FRAUD", "FRAUD", { secondsToDecide: 20 }),
      decision("CASE-3", "LEGIT", "FRAUD", { secondsToDecide: 31 }),
      decision("CASE-4", null, "FRAUD", { secondsToDecide: 19 }),
    ])).toEqual({ decided: 3, agreement: 50, averageSeconds: 20 });
  });
});

describe("corrections", () => {
  const log = [
    decision("CASE-1", "FRAUD", "LEGIT", { note: "Rahim Uddin called from 01712345678, a/c A-201" }),
    decision("CASE-2", "FRAUD", "FRAUD"),
    decision("CASE-3", "LEGIT", "FRAUD"),
    decision("CASE-4", null, "LEGIT"),
    decision("CASE-5", "FRAUD", "LEGIT"),
    decision("CASE-6", "FRAUD", "NEED_MORE_INFO", { note: "newest" }),
  ];

  it("are the 3 latest overrides, newest first", () => {
    const corrections = correctionsFor(night, "CASE-8", log);
    expect(corrections.map(({ ai_verdict, human_verdict }) => [ai_verdict, human_verdict])).toEqual([
      ["FRAUD", "NEED_MORE_INFO"], ["FRAUD", "LEGIT"], ["LEGIT", "FRAUD"],
    ]);
    expect(corrections[0].note).toBe("newest");
  });

  it("never include the case itself, and vanish when the analyst takes the override back", () => {
    expect(correctionsFor(night, "CASE-1", log.slice(0, 1))).toEqual([]);
    const undone = [...log.slice(0, 1), decision("CASE-1", "FRAUD", "FRAUD")];
    expect(correctionsFor(night, "CASE-8", undone)).toEqual([]);
  });

  it("are masked, also a phone number that only the note contains", () => {
    const [correction] = correctionsFor(night, "CASE-8", log.slice(0, 1));
    expect(correction.note).toBe("CUSTOMER-1 called from HIDDEN-NUMBER, a/c ACC-1");
    expect(JSON.stringify(correction)).not.toMatch(/\b[AXCDK]-\w*\d|Rahim|0171/);
  });

  it("reach the brief, but prove nothing about it", () => {
    const corrections = correctionsFor(night, "CASE-3", log.slice(0, 1));
    const input = buildBriefInput(night, "CASE-3", null, corrections)!;
    expect(briefInputSchema.safeParse(input).success).toBe(true);
    expect(input.analyst_corrections).toEqual(corrections);
    // 316% is CASE-1's figure, so it is invented when CASE-3's brief uses it.
    const { issues } = verifyBrief({
      verdict: "LEGIT", family: "NONE", confidence: "high", summary: "Amount is 316% of average.",
      reasons: [{ text: "Known payee.", seqs: [13] }], counter_evidence: [], unknowns: [], next_action: "Release.",
    }, input);
    expect(issues).toHaveLength(1);
  });

  it("leave the input as it was when there are none", () => {
    expect(buildBriefInput(night, "CASE-3", null, [])).not.toHaveProperty("analyst_corrections");
  });
});

describe("CSV", () => {
  it("is newest first, and safe for commas, quotes, Bangla, line breaks and formulas", () => {
    const csv = toCsv([
      decision("CASE-1", null, "FRAUD", { note: '=1+1, "x"\nটাকা' }),
      decision("CASE-2", "FRAUD", "FRAUD"),
    ]);
    const [header, first, second] = csv.split("\r\n");
    expect(header).toMatch(/^\uFEFF"time","case"/);
    expect(first).toContain('"CASE-2","Mina","FRAUD","FRAUD","agreed","20",""');
    expect(second).toContain(`"'=1+1, ""x""\nটাকা"`);
  });
});

describe("shortcuts", () => {
  const press = (key: string, more: object = {}) =>
    choiceFor({
      key, code: `Key${key.toUpperCase()}`, repeat: false, ctrlKey: false, metaKey: false,
      altKey: false, isComposing: false, defaultPrevented: false, ...more,
    });

  it("knows the four keys, also with caps lock and on a Bangla keyboard", () => {
    expect(["a", "f", "l", "m", "F", "x"].map((key) => press(key))).toEqual([
      "ACCEPT", "FRAUD", "LEGIT", "NEED_MORE_INFO", "FRAUD", null,
    ]);
    expect(press("া", { code: "KeyF" })).toBe("FRAUD");
    expect(press("Enter", { code: "Enter" })).toBeNull();
  });

  it.each([["metaKey"], ["ctrlKey"], ["altKey"], ["repeat"], ["isComposing"], ["defaultPrevented"]])(
    "does nothing with %s", (flag) => expect(press("f", { [flag]: true })).toBeNull(),
  );
});
