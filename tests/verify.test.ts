import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildBriefInput } from "@/lib/ai/input";
import { eventSignals } from "@/lib/signals";
import type { Brief, MemoReading } from "@/lib/types";
import { SIGNAL_WORDS, splitSentences, verifyBrief } from "@/lib/verify";
import { loadNight, NIGHTS } from "./helpers";

const nights = Object.fromEntries(NIGHTS.map((name) => [name, loadNight(name)]));
const inputOf = (caseId: string, name = "night-42") => buildBriefInput(nights[name], caseId, null)!;

/** Answers the real model gave to the masked inputs, unedited. */
const recorded: { night: string; case_id: string; brief: Brief }[] = JSON.parse(
  readFileSync("tests/fixtures/briefs.json", "utf8"),
);

const fraud = (change: Partial<Brief> = {}): Brief => ({
  verdict: "FRAUD", family: "ACCOUNT_TAKEOVER", confidence: "high", summary: "Looks like fraud.",
  reasons: [{ text: "It looks wrong.", seqs: [] }], counter_evidence: [], unknowns: [],
  next_action: "Call the customer.", ...change,
});
/** The problems found in one reason of a brief that is otherwise fine. */
const problemsIn = (caseId: string, text: string, name?: string) => {
  const input = inputOf(caseId, name);
  const reasons = [{ text, seqs: [input.held_event.seq] }];
  return verifyBrief(fraud({ reasons }), input).issues.map(({ problem }) => problem);
};

describe("real briefs", () => {
  const usesDeviceHistory = ({ brief }: { brief: Brief }) => /home device/.test(brief.summary);

  it.each(recorded.filter((item) => !usesDeviceHistory(item)))("$night $case_id passes", (item) => {
    expect(verifyBrief(item.brief, inputOf(item.case_id, item.night))).toEqual({
      status: "verified", issues: [],
    });
  });

  it("catches the one that claims to know the customer's device", () => {
    const item = recorded.find(usesDeviceHistory)!;
    const { issues } = verifyBrief(item.brief, inputOf(item.case_id, item.night));
    expect(issues).toMatchObject([{ where: "summary", problem: expect.stringContaining("devices") }]);
  });
});

describe("events", () => {
  it("catches a cited event that is not in the case, and a claim without any", () => {
    const { status, issues } = verifyBrief(
      fraud({
        reasons: [{ text: "SIM swapped.", seqs: [4, 99] }, { text: "Bad.", seqs: [] }],
        counter_evidence: [{ text: "Old account.", seqs: [2] }],
      }),
      inputOf("CASE-1"),
    );
    expect(status).toBe("warnings");
    expect(issues.map(({ where, problem }) => `${where}: ${problem}`)).toEqual([
      "reasons.0: cites event 99, which is not in this case",
      "reasons.1: cites no event",
      "counter_evidence.0: cites event 2, which is not in this case", // exists, but in another case
    ]);
  });

  it("accepts an event of a linked case", () => {
    const reasons = [{ text: "Same payee.", seqs: [26] }];
    expect(verifyBrief(fraud({ reasons }), inputOf("CASE-1")).status).toBe("verified");
  });
});

describe("true sentences are accepted", () => {
  it.each([
    ["CASE-1", "95,000 Taka, 95000 Taka, BDT 95,000, ৳95,000, Tk. 95,000 and 95k Taka."],
    ["CASE-1", "Sent 0.95 lakh Taka."],
    ["CASE-1", "Sent ৯৫০০০ Taka."],
    ["CASE-6", "Sent 3,50,000 Taka or 3.5 lakh Taka."],
    ["CASE-1", "Amount is 316% of the average."],
    ["CASE-1", "Amount is 317 percent of the average."],
    ["CASE-1", "Amount is 216% above the average."],
    ["CASE-1", "Over 3 times the average, or 3.1x."],
    ["CASE-1", "SIM swapped 12 minutes before, at 21:06."],
    ["CASE-1", "The transfer at 9:18 PM, 21:18:00 or 9:18 p.m. came last."],
    ["CASE-1", "At 2026-12-31T21:18:00+06:00 the money left."],
    ["CASE-1", "On 31 December 2026 the money left."],
    ["CASE-1", "The 12-minute gap is short."],
    ["CASE-1", "Password reset 1 minute after the last failed login."], // worked out from two events
    ["CASE-1", "Two failed logins, then a reset."],
    ["CASE-1", "2 recent failed logins (seqs 5 and 6)."],
    ["CASE-1", "Events 5, 6 and 8, seq 7, #9 and seqs 4-10 fit together."],
    ["CASE-1", "The account is 1,500 days old, about 4 years."],
    ["CASE-1", "CUSTOMER-1 (CUST-1) paid EXT-1 from ACC-1 on DEV-2; see CASE-6."],
    ["CASE-1", "The login failed 2 times."],
    ["CASE-1", "The signal failed_logins_60m is high."],
    ["CASE-1", "The customer, aged 26-35, holds the account."],
    ["CASE-3", "Invoice 4471 to a payee known since 2024-03-11."],
    ["CASE-3", "First paid on 11 March 2024."],
    ["CASE-4", "Three agents: AG-17, AG-22 and AG-31, 3 cash-outs."],
    ["CASE-4", "The two earlier cash-outs were 30,000 and 20,000 Taka."],
    ["CASE-4", "All of it left within 7 minutes."],
    ["CASE-6", "A new device was used after the device change."],
    ["CASE-1", "Device history is unknown, and there is no new device on record."],
    ["CASE-1", "One of the two accounts is linked."],
  ])("%s: %s", (caseId, text) => {
    expect(problemsIn(caseId, text)).toEqual([]);
  });
});

describe("invented facts are caught", () => {
  it.each([
    ["CASE-1", "Sent 123456 Taka.", "123456"],
    ["CASE-1", "Sent 123,456 Taka.", "123,456"],
    ["CASE-1", "Sent 9.5 lakh Taka.", "9.5 lakh"],
    ["CASE-1", "Sent 950,000.", "950,000"],
    ["CASE-1", "Sent 12 Taka.", "12 Taka"], // 12 is in the data, but as minutes
    ["CASE-1", "Amount is 319% of the average.", "319%"],
    ["CASE-1", "Amount is 316% above the average... no, 416% of it.", "416%"],
    ["CASE-1", "Seven times the average.", "Seven times"],
    ["CASE-1", "SIM swapped 45 minutes before.", "45 minutes"], // 45,000 is not 45
    ["CASE-1", "SIM swapped at 21:07.", "21:07"],
    ["CASE-1", "SIM swapped at 9:06 AM.", "9:06 AM"],
    ["CASE-1", "Happened around 3 am.", "3 am"],
    ["CASE-1", "Happened on 2026-12-30.", "2026-12-30"],
    ["CASE-1", "There were 5 failed logins.", "2 failed logins"],
    ["CASE-1", "There were five failed login attempts.", "2 failed logins"],
    ["CASE-4", "Used 4 different agents.", "3 agents"],
    ["CASE-4", "Made four cash-outs.", "3 cash-outs"],
    ["CASE-1", "The account is 30 days old.", "30 days"],
    ["CASE-1", "Known for 9 years.", "9 years"],
    ["CASE-1", "Paid ACC-9 before.", "ACC-9"],
    ["CASE-1", "Used DEV-44.", "DEV-44"],
    ["CASE-1", "Linked to CASE-3.", "CASE-3"],
    ["CASE-1", "See seq 99.", "event 99"],
    ["CASE-1", "See seqs 5, 6 and 77.", "event 77"],
    ["CASE-1", "See event 99.", "99"],
    ["CASE-1", "Sent from a new device.", "devices used before"],
    ["CASE-1", "Sent from an unrecognised device.", "devices used before"],
    ["CASE-6", "The customer's usual device was replaced.", "devices used before"],
  ])("%s: %s", (caseId, text, found) => {
    const problems = problemsIn(caseId, text);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(found);
  });

  it("underlines only the sentence that is wrong, and names it once", () => {
    const summary = "SIM swapped 12 minutes before. Then 123456 Taka and 123456 Taka left.";
    const { issues } = verifyBrief(
      fraud({ summary, reasons: [{ text: "SIM swapped.", seqs: [4] }] }), inputOf("CASE-1"),
    );
    expect(issues).toEqual([
      {
        where: "summary",
        text: "Then 123456 Taka and 123456 Taka left.",
        problem: "“123456 Taka” is not in the data",
      },
    ]);
  });

  it("lets advice mention new times, but not new amounts or ids", () => {
    const ask = (next_action: string) =>
      verifyBrief(
        fraud({ next_action, reasons: [{ text: "SIM swapped.", seqs: [4] }] }), inputOf("CASE-1"),
      ).issues.length;
    expect(ask("Call within 30 minutes, before 10 pm, and ask about a new device.")).toBe(0);
    expect(ask("Block the 95,000 Taka to EXT-1.")).toBe(0);
    expect(ask("Block the 80,000 Taka.")).toBe(1);
    expect(ask("Call the owner of ACC-55.")).toBe(1);
  });
});

describe("the verdict as a whole", () => {
  const legit = (caseId: string, text: string) =>
    verifyBrief(
      fraud({
        verdict: "LEGIT", family: "NONE",
        reasons: [{ text, seqs: [inputOf(caseId).held_event.seq] }],
      }),
      inputOf(caseId),
    ).issues.map(({ problem }) => problem);

  it("warns when a LEGIT brief ignores a high signal", () => {
    expect(legit("CASE-4", "The customer used 3 agents.")).toEqual([
      expect.stringMatching(/^High signal not addressed: 67,000 Taka sent out/),
    ]);
    expect(legit("CASE-4", "The customer used 3 agents to pass on the 67,000 Taka received.")).toEqual([]);
    expect(legit("CASE-3", "Known payee.")).toEqual([]); // no high signal here
  });

  it("knows the words for every high signal of both nights", () => {
    for (const night of Object.values(nights)) {
      for (const { seq } of night.events) {
        for (const { id, severity, label } of eventSignals(night, seq)) {
          if (severity !== "high") continue;
          expect(SIGNAL_WORDS).toHaveProperty(id);
          expect(label).toMatch(SIGNAL_WORDS[id]);
        }
      }
    }
  });

  it("warns about contradictions and missing reasons", () => {
    const problems = (change: Partial<Brief>) =>
      verifyBrief(fraud(change), inputOf("CASE-3")).issues.map(({ problem }) => problem);
    const reasons = [{ text: "Invoice.", seqs: [13] }];
    expect(problems({ reasons: [] })).toEqual(["The verdict comes without a reason"]);
    expect(problems({ reasons, family: "NONE" })).toHaveLength(1);
    expect(problems({ reasons, verdict: "LEGIT" })).toEqual([
      "The verdict is LEGIT, but the brief names ACCOUNT TAKEOVER",
    ]);
  });

  it("catches a flagged phrase that is not in the memo", () => {
    const reading = (phrase: string): MemoReading => ({
      language: "banglish", english_meaning: "", risk: "high", what_would_confirm: "",
      signals: [{ phrase, pattern: "PRIZE_LOTTERY", explanation: "" }],
    });
    const check = (phrase: string) =>
      verifyBrief(
        fraud({ reasons: [{ text: "Scam.", seqs: [12] }] }),
        buildBriefInput(nights["night-42"], "CASE-2", reading(phrase))!,
      ).issues;
    expect(check("Lottery  jitechen")).toEqual([]);
    expect(check("send money now")).toHaveLength(1);
  });
});

it("splits sentences without losing text, also in Bangla", () => {
  expect(splitSentences("Sent 1.5 lakh. Then more! টাকা গেছে। শেষ")).toEqual([
    "Sent 1.5 lakh.", "Then more!", "টাকা গেছে।", "শেষ",
  ]);
  expect(splitSentences(" ")).toEqual([]);
});
