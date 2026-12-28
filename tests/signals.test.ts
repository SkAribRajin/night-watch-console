import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { validateNight } from "@/lib/night";
import { caseSignals, computeFacts, eventSignals } from "@/lib/signals";
import type { Night, Severity } from "@/lib/types";

/* eslint-disable @typescript-eslint/no-explicit-any -- tests edit raw night files */

const readRaw = (name: string): any =>
  JSON.parse(readFileSync(join(process.cwd(), "data", name), "utf8"));

function toNight(raw: any): Night {
  const result = validateNight(raw);
  if (!result.ok) throw new Error(result.problems.join("\n"));
  return result.night;
}

/** Night-42 after `change` edits it; `event(seq)` finds the raw event to edit. */
function nightWith(change: (event: (seq: number) => any, raw: any) => void): Night {
  const raw = readRaw("night-42.json");
  change((seq) => raw.events.find((e: any) => e.seq === seq), raw);
  return toNight(raw);
}

const night42 = toNight(readRaw("night-42.json"));
const night43 = toNight(readRaw("night-43.json"));

type Expected = [id: string, severity: Severity, value: unknown, seqs: number[]];

/** Spec section 6, "Expected values on night-42". Each list is the complete set of signals. */
const EXPECTED: Record<string, Expected[]> = {
  "CASE-1": [
    ["sim_swap_recent", "high", 12, [4]],
    ["failed_logins_60m", "high", 2, [5, 6]],
    ["password_reset_recent", "high", 8, [7]],
    ["beneficiary_added_recent", "high", 5, [9]],
    ["shared_payee", "high", 1, [26]],
    ["location", "medium", "Dhaka", [10]],
    ["payee_status", "medium", "new", [10]],
    ["amount_vs_average", "medium", 316, [10]],
  ],
  "CASE-2": [
    ["amount_vs_average", "high", 1250, [12]],
    ["payee_status", "medium", "new", [12]],
    ["other_cases_same_customer", "medium", "CASE-8", [30]],
    ["elderly", "low", true, [12]],
    ["location", "good", "Khulna", [12]],
  ],
  "CASE-3": [
    ["amount_vs_average", "medium", 225, [13]],
    ["location", "good", "Chattogram", [13]],
    ["payee_status", "good", 1025, [13]],
  ],
  "CASE-4": [
    ["pass_through", "high", true, [16, 17, 18, 19]],
    ["mfs_agents_90m", "high", 3, [17, 18, 19]],
    ["location", "medium", "Narayanganj", [19]],
    ["amount_vs_average", "medium", 340, [19]],
    ["young_account", "medium", 60, [19]],
  ],
  "CASE-5": [
    ["pass_through", "high", true, [14, 15, 20, 21, 22, 23]],
    ["small_card_tests_10m", "high", 3, [20, 21, 22]],
    ["foreign_merchant", "medium", "NG", [23]],
    ["young_account", "medium", 40, [23]],
    ["amount_vs_average", "low", 31, [23]],
  ],
  "CASE-6": [
    ["device_change_recent", "high", 5, [24]],
    ["amount_vs_average", "high", 2333, [26]],
    ["dormant", "high", 912, [26]],
    ["shared_payee", "high", 1, [10]],
    ["location", "medium", "Cumilla", [26]],
    ["payee_status", "medium", "new", [26]],
  ],
  "CASE-7": [
    ["payee_status", "medium", "new", [28]],
    ["amount_vs_average", "medium", 280, [28]],
    ["location", "good", "Sylhet", [28]],
  ],
  "CASE-8": [
    ["amount_vs_average", "medium", 208, [30]],
    ["other_cases_same_customer", "medium", "CASE-2", [12]],
    ["mfs_agents_90m", "low", 1, [30]],
    ["elderly", "low", true, [30]],
    ["location", "good", "Khulna", [30]],
  ],
};

describe("night-42: section 6 expected values", () => {
  it.each(Object.entries(EXPECTED))("%s has exactly these signals, in order", (id, expected) => {
    const actual = caseSignals(night42, id).map((s) => [s.id, s.severity, s.value, s.evidence_seqs]);
    expect(actual).toEqual(expected);
  });

  it("covers every held case", () => {
    expect(Object.keys(EXPECTED)).toEqual(night42.held.map(({ case_id }) => case_id));
  });

  it("words the details an analyst needs", () => {
    const labels = night42.held.flatMap((held) =>
      caseSignals(night42, held.case_id).map(({ label }) => label),
    );
    expect(labels).toEqual(
      expect.arrayContaining([
        "SIM swapped 12 minutes before",
        "Password reset by SMS_OTP 8 minutes before",
        "Device changed from D-206a to D-z07 5 minutes before",
        "Payee X-551 added as a beneficiary 5 minutes before",
        "Away from home: Dhaka, home is Rajshahi",
        "67,000 Taka sent out after receiving 67,000 Taka 7 minutes before",
        "69,975 Taka sent out after receiving 70,000 Taka 18 minutes before",
      ]),
    );
  });
});

describe.each([["night-42", night42], ["night-43", night43]])("%s: every event", (_, night) => {
  it("can be measured, and all evidence exists", () => {
    const seqs = new Set(night.events.map(({ seq }) => seq));
    for (const { seq } of night.events) {
      expect(computeFacts(night, seq)).not.toBeNull();
      for (const signal of eventSignals(night, seq)) {
        expect(signal.evidence_seqs.length, signal.id).toBeGreaterThan(0);
        expect(signal.evidence_seqs.every((s) => seqs.has(s)), signal.id).toBe(true);
        expect(signal.label).not.toMatch(/undefined|NaN|null/);
      }
    }
    for (const { case_id } of night.held) {
      expect(caseSignals(night, case_id).length).toBeGreaterThan(0);
    }
  });
});

it("night-43: only the mule case is a pass-through", () => {
  const found = night43.held.filter(({ case_id }) =>
    caseSignals(night43, case_id).some(({ id }) => id === "pass_through"),
  );
  expect(found.map(({ case_id }) => case_id)).toEqual(["CASE-5"]);
});

describe("limits", () => {
  const severity = (night: Night, seq: number, id: string) =>
    eventSignals(night, seq).find((signal) => signal.id === id)?.severity;

  it("treats a SIM swap as high up to 60 minutes, then medium", () => {
    const swapAt = (ts: string) => nightWith((event) => (event(4).ts = ts));
    expect(severity(swapAt("2026-12-31T20:18:00+06:00"), 10, "sim_swap_recent")).toBe("high");
    expect(severity(swapAt("2026-12-31T20:17:00+06:00"), 10, "sim_swap_recent")).toBe("medium");
  });

  it("rounds minutes down, using seconds", () => {
    const night = nightWith((event) => (event(4).ts = "2026-12-31T21:05:01+06:00"));
    expect(computeFacts(night, 10)?.mins_since_sim_swap?.value).toBe(12);
  });

  it("compares moments, not clock text, when offsets differ", () => {
    const night = nightWith((event) => (event(4).ts = "2026-12-31T15:06:00Z"));
    expect(computeFacts(night, 10)?.mins_since_sim_swap?.value).toBe(12);
  });

  it("needs 80% of the credit to leave", () => {
    // CASE-4 sends out 67,000 in total, which is exactly 80% of 83,750.
    const credit = (amount: number) => nightWith((event) => (event(16).amount = amount));
    expect(severity(credit(83_750), 19, "pass_through")).toBe("high");
    expect(severity(credit(83_751), 19, "pass_through")).toBeUndefined();
  });

  it("allows at most 150% of the credit to leave", () => {
    // 67,000 is just under 150% of 44,667 and just over 150% of 44,666.
    const credit = (amount: number) => nightWith((event) => (event(16).amount = amount));
    expect(severity(credit(44_667), 19, "pass_through")).toBe("high");
    expect(severity(credit(44_666), 19, "pass_through")).toBeUndefined();
  });

  describe("pass-through adds up credits (A-207 pays at seq 16)", () => {
    const passThrough = (night: Night) =>
      eventSignals(night, 16).find(({ id }) => id === "pass_through");

    it("30,000 from each of two accounts, then 60,000 out: yes", () => {
      const night = nightWith((event) => {
        event(13).counterparty.account_id = "A-207";
        event(13).amount = 30_000;
        event(15).amount = 30_000;
        event(16).amount = 60_000;
      });
      expect(passThrough(night)).toMatchObject({
        evidence_seqs: [13, 15, 16],
        label:
          "60,000 Taka sent out after receiving 60,000 Taka in 2 credits, the first 9 minutes before",
      });
    });

    it("50,000 in and kept, then 30,000 in and out: yes, without the 50,000", () => {
      const night = nightWith((event) => {
        event(13).counterparty.account_id = "A-207";
        event(13).amount = 50_000;
        event(15).amount = 30_000;
        event(16).amount = 30_000;
      });
      expect(passThrough(night)?.evidence_seqs).toEqual([15, 16]);
    });

    it("30,000 in, then 40,000 out: yes", () => {
      const night = nightWith((event) => {
        event(15).amount = 30_000;
        event(16).amount = 40_000;
      });
      expect(passThrough(night)?.evidence_seqs).toEqual([15, 16]);
    });

    it("500 in, then 20,000 out: no", () => {
      const night = nightWith((event) => {
        event(15).amount = 500;
        event(16).amount = 20_000;
      });
      expect(passThrough(night)).toBeUndefined();
    });
  });

  it("counts a remittance as pass-through only for accounts under 90 days", () => {
    const aged = (days: number) =>
      nightWith((event) => (event(28).customer.account_age_days = days));
    expect(severity(aged(89), 28, "pass_through")).toBe("high");
    expect(severity(aged(90), 28, "pass_through")).toBeUndefined();
  });

  it("counts calendar days in Dhaka, also just after midnight", () => {
    const night = nightWith((event) => (event(13).ts = "2027-01-01T00:05:00+06:00"));
    expect(computeFacts(night, 13)?.payee_known_days?.value).toBe(1026);
  });

  it("trusts a payee only after 30 days, and never one dated after tonight", () => {
    const firstSeen = (date: string) => {
      const night = nightWith((event) => (event(13).counterparty.first_seen = date));
      const signal = eventSignals(night, 13).find(({ id }) => id === "payee_status");
      return [signal?.severity, signal?.label];
    };
    expect(firstSeen("2026-12-01")).toEqual(["good", "Known payee for 30 days"]);
    expect(firstSeen("2026-12-02")).toEqual(["low", "Recent payee: first paid 29 days ago"]);
    expect(firstSeen("2026-12-31")).toEqual(["low", "Recent payee: first paid today"]);
    expect(firstSeen("2027-02-01")).toEqual(["low", "Recent payee: first paid today"]);
  });

  it("does not raise the alarm when customers share a long-known payee", () => {
    const night = nightWith((event) => (event(28).counterparty = event(13).counterparty));
    expect(severity(night, 13, "shared_payee")).toBe("low");
    expect(severity(night42, 10, "shared_payee")).toBe("high");
  });

  it("ignores case and spaces in cities and countries", () => {
    const night = nightWith((event) => {
      event(13).geo = "chattogram ";
      event(31).merchant.country = "bd";
    });
    expect(severity(night, 13, "location")).toBe("good");
    expect(severity(night, 31, "foreign_merchant")).toBeUndefined();
  });

  it("survives a customer with no usual spending", () => {
    const night = nightWith((event) => (event(10).customer.avg_monthly_out = 0));
    expect(computeFacts(night, 10)?.amount_pct_of_avg?.value).toBe(9_500_000);
  });

  it("ignores later events and other customers' events", () => {
    expect(computeFacts(night42, 1)?.mins_since_sim_swap).toBeUndefined();
    expect(computeFacts(night42, 12)?.mins_since_sim_swap).toBeUndefined();
  });

  it("returns nothing for an unknown event or case", () => {
    expect(computeFacts(night42, 999)).toBeNull();
    expect(eventSignals(night42, 999)).toEqual([]);
    expect(caseSignals(night42, "CASE-999")).toEqual([]);
  });
});
