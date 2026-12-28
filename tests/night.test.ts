import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { formatNightRange } from "@/lib/format";
import { caseTimeline, countEventsByType, parseNightText, validateNight } from "@/lib/night";

const read = (name: string) => readFileSync(join(process.cwd(), "data", name), "utf8");
const night42 = read("night-42.json");
const night43 = read("night-43.json");

function load(text: string) {
  const result = parseNightText(text);
  if (!result.ok) throw new Error(result.problems.join("\n"));
  return result;
}

/** Problems reported after `change` edits a fresh copy of night-42. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- tests break the shape on purpose
function problemsAfter(change: (raw: any) => void): string[] {
  const raw = JSON.parse(night42);
  change(raw);
  const result = validateNight(raw);
  return result.ok ? [] : result.problems;
}

describe("loading night-42", () => {
  const { night, truth } = load(night42);

  it("counts events, cases and customers", () => {
    expect(Object.fromEntries(countEventsByType(night))).toEqual({
      LOGIN: 8, TRANSFER: 7, CARD_TXN: 5, MFS_CASHOUT: 4, REMITTANCE_IN: 2,
      SALARY_CREDIT: 1, SIM_SWAP: 1, PASSWORD_RESET: 1, BENEFICIARY_ADD: 1, DEVICE_CHANGE: 1,
    });
    expect(night.held).toHaveLength(8);
    expect(night.customers).toHaveLength(8);
    expect(formatNightRange(night)).toBe("31 Dec, 21:00–23:00");
  });

  it("splits the answer key off the night", () => {
    expect(Object.keys(night).filter((key) => key.startsWith("truth"))).toEqual([]);
    expect(Object.keys(truth ?? {})).toHaveLength(8);
    for (const { why } of Object.values(truth ?? {})) {
      expect(JSON.stringify(night)).not.toContain(why);
    }
  });

  it("builds a case timeline, including money coming in", () => {
    const seqs = (caseId: string) =>
      caseTimeline(night, night.held.find((held) => held.case_id === caseId)!).map((e) => e.seq);
    expect(seqs("CASE-1")).toEqual([1, 4, 5, 6, 7, 8, 9, 10]);
    expect(seqs("CASE-4")).toEqual([16, 17, 18, 19]);
  });
});

describe("loading night-43", () => {
  const { night, truth } = load(night43);

  it("matches the size the spec asks for", () => {
    expect(night.events.length).toBeGreaterThanOrEqual(30);
    expect(night.events.length).toBeLessThanOrEqual(40);
    const verdicts = Object.values(truth ?? {}).map(({ verdict }) => verdict).sort();
    expect(verdicts).toEqual(["FRAUD", "FRAUD", "FRAUD", "LEGIT", "LEGIT", "NEED_MORE_INFO"]);
    expect(Object.keys(truth ?? {})).toEqual(night.held.map(({ case_id }) => case_id));
  });

  it("keeps Bangla memos and shows both dates", () => {
    expect(JSON.stringify(night)).toMatch(/[\u0980-\u09FF]/);
    expect(formatNightRange(night)).toBe("7 Jan, 22:00–8 Jan, 00:30");
  });
});

describe("loading rules", () => {
  it("sorts events by seq", () => {
    const raw = JSON.parse(night42);
    raw.events.reverse();
    expect(load(JSON.stringify(raw)).night.events.map((e) => e.seq)).toEqual(
      Array.from({ length: 31 }, (_, i) => i + 1),
    );
  });

  it("accepts extra fields and a night without an answer key", () => {
    const raw = JSON.parse(night42);
    raw.extra = 1;
    raw.events[0].extra = 1;
    delete raw.truth;
    expect(load(JSON.stringify(raw)).truth).toBeNull();
  });
});

describe("broken files", () => {
  it("names the field and the value found", () => {
    expect(problemsAfter((raw) => (raw.events[12].amount = "abc"))).toEqual([
      'events[12].amount: expected a number, found "abc"',
    ]);
    expect(problemsAfter((raw) => (raw.events[3].type = "TELEPORT"))).toEqual([
      'events[3].type: unknown event type, found "TELEPORT"',
    ]);
    expect(problemsAfter((raw) => (raw.events[3].ts = "21:06"))).toEqual([
      'events[3].ts: expected a date and time like 2026-12-31T21:00:00+06:00, found "21:06"',
    ]);
    expect(problemsAfter((raw) => (raw.truth["CASE-1"].verdict = "MAYBE"))).toEqual([
      'truth.CASE-1.verdict: expected one of FRAUD, LEGIT, NEED_MORE_INFO, found "MAYBE"',
    ]);
  });

  it("reports missing parts, duplicates and cases without an event", () => {
    expect(problemsAfter((raw) => delete raw.customers)).toEqual(["customers: is missing"]);
    expect(problemsAfter((raw) => (raw.held[0].seq = 999))).toEqual([
      "held[0].seq: there is no event with seq 999",
    ]);
    expect(problemsAfter((raw) => (raw.events[1].seq = 1))).toEqual([
      "events[1].seq: 1 is used by more than one event",
    ]);
  });

  it("explains invalid JSON instead of throwing", () => {
    const result = parseNightText(night42.replace(",", ""));
    expect(result).toMatchObject({ ok: false });
    if (!result.ok) expect(result.problems[0]).toMatch(/not valid JSON.*line \d+/);
    for (const text of ["", "[]", "null", "42"]) expect(parseNightText(text).ok).toBe(false);
  });
});
