import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildQueue, getCaseFile } from "@/lib/cases";
import { describeEvent } from "@/lib/describe";
import { formatTime, maskName } from "@/lib/format";
import { parseNightText } from "@/lib/night";
import type { Night } from "@/lib/types";

function load(name: string): Night {
  const result = parseNightText(readFileSync(join(process.cwd(), "data", name), "utf8"));
  if (!result.ok) throw new Error(result.problems.join("\n"));
  return result.night;
}
const night42 = load("night-42.json");
const night43 = load("night-43.json");
const ids = (rows: { caseId: string }[]) => rows.map(({ caseId }) => caseId);

describe("queue", () => {
  it("puts the most high signals first, then the largest amount", () => {
    expect(ids(buildQueue(night42))).toEqual([
      "CASE-1", "CASE-6", "CASE-4", "CASE-5", "CASE-2", "CASE-3", "CASE-7", "CASE-8",
    ]);
  });

  it("moves decided cases below open ones", () => {
    const rows = buildQueue(night42, { "CASE-1": "FRAUD" });
    expect(rows.at(-1)).toMatchObject({ caseId: "CASE-1", status: "FRAUD" });
  });

  it("puts elderly customers with a high-risk memo on top", () => {
    const rows = buildQueue(night42, {}, { "CASE-2": "high", "CASE-8": "high", "CASE-7": "low" });
    expect(ids(rows)).toEqual([
      "CASE-2", "CASE-8", "CASE-1", "CASE-6", "CASE-4", "CASE-5", "CASE-3", "CASE-7",
    ]);
    expect(ids(rows.filter(({ callFirst }) => callFirst))).toEqual(["CASE-2", "CASE-8"]);
  });

  it("counts a high-risk memo as one more high signal for other customers", () => {
    const rows = buildQueue(night42, {}, { "CASE-7": "high" });
    expect(ids(rows).slice(-4)).toEqual(["CASE-2", "CASE-7", "CASE-3", "CASE-8"]);
    expect(rows.some(({ callFirst }) => callFirst)).toBe(false);
  });

  it("drops a call-first case below open ones once it is decided", () => {
    const rows = buildQueue(night42, { "CASE-8": "NEED_MORE_INFO" }, { "CASE-8": "high" });
    expect(rows.at(-1)?.caseId).toBe("CASE-8");
  });

  it("copes with a customer or rule the file does not describe", () => {
    const gaps: Night = { ...night42, customers: [], rules: { ...night42.rules, rules: [] } };
    expect(buildQueue(gaps)[0]).toMatchObject({
      customerName: "C-201",
      rules: [{ id: "R-ATO-1", text: null }, { id: "R-NEW-1", text: null }],
    });
    expect(getCaseFile(gaps, "CASE-1")?.customer.name).toBeUndefined();
  });
});

describe("case file", () => {
  it("links CASE-1 and CASE-6 by payee, CASE-2 and CASE-8 by customer", () => {
    const linked = (id: string) => getCaseFile(night42, id)?.linked;
    expect(linked("CASE-1")).toEqual([{ caseId: "CASE-6", reasons: ["Same payee X-551"] }]);
    expect(linked("CASE-6")).toEqual([{ caseId: "CASE-1", reasons: ["Same payee X-551"] }]);
    expect(linked("CASE-2")).toEqual([{ caseId: "CASE-8", reasons: ["Same customer"] }]);
    expect(linked("CASE-3")).toEqual([]);
  });

  it.each([["night-42", night42], ["night-43", night43]])(
    "%s: every seq a signal cites is on the page exactly once",
    (_, night) => {
      for (const { case_id } of night.held) {
        const file = getCaseFile(night, case_id)!;
        const shown = [...file.timeline, ...file.related].map(({ seq }) => seq);
        expect(new Set(shown).size).toBe(shown.length);
        for (const signal of file.signals) {
          expect(shown).toEqual(expect.arrayContaining(signal.evidence_seqs));
        }
      }
    },
  );

  it("returns null for an unknown case", () => {
    expect(getCaseFile(night42, "CASE-999")).toBeNull();
  });
});

describe("wording", () => {
  const event = (seq: number) => night42.events.find((e) => e.seq === seq)!;

  it("reads a transfer from the case's side", () => {
    expect(describeEvent(event(16), "A-208")).toBe("Received 67,000 Taka from A-207 inside this bank");
    expect(describeEvent(event(16), "A-207")).toMatch(/^Sent 67,000 Taka to Jamal Hossain/);
  });

  it("shows seconds and masks names", () => {
    expect(formatTime(event(22).ts)).toBe("21:46:30");
    expect(maskName("Rahim  Uddin")).toBe("R•••• U••••");
    expect(maskName("")).toBe("");
  });
});
