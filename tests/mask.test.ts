import { describe, expect, it } from "vitest";
import { buildBriefInput, maskedMemo } from "@/lib/ai/input";
import { getMask } from "@/lib/mask";
import type { Night } from "@/lib/types";
import { loadNight, NIGHTS } from "./helpers";

const night = loadNight("night-42");
const mask = getMask(night);
const hideMemo = (memo: string, from: Night = night) => getMask(from).hide({ memo }).memo;

describe("what leaves the browser", () => {
  it.each(NIGHTS)("%s: no customer name and no real id in any case", (name) => {
    const loaded = loadNight(name);
    for (const { case_id } of loaded.held) {
      const input = buildBriefInput(loaded, case_id, null)!;
      const sent = JSON.stringify([input, maskedMemo(loaded, case_id)]);
      for (const customer of loaded.customers) {
        for (const real of [customer.name, customer.id, customer.account_id]) {
          expect(sent.toLowerCase()).not.toContain(real.toLowerCase());
        }
      }
      expect(sent).not.toMatch(/"(?:A|X|C|K|D)-\w/);
      expect(sent).not.toMatch(/\b[AX]-\d/);
    }
  });

  it.each(NIGHTS)("%s: hiding and restoring gives the night back unchanged", (name) => {
    const loaded = loadNight(name);
    const { hide, restore } = getMask(loaded);
    expect(restore(hide(loaded))).toEqual(loaded);
  });

  it("uses the same token for the same account in every case", () => {
    const payee = (id: string) => buildBriefInput(night, id, null)!.held_event.counterparty;
    expect(payee("CASE-1")).toEqual(payee("CASE-6"));
    expect(payee("CASE-1")).toMatchObject({ account_id: "EXT-1", name: "Sabbir Enterprise" });
  });

  it("keeps outside payee names, amounts, times, cities, agents and merchants", () => {
    const text = JSON.stringify(mask.hide(night.events));
    for (const kept of ["Prize Claim Office", "95000", "T21:18:00", "Khulna", "AG-31", "M-901"]) {
      expect(text).toContain(kept);
    }
  });

  it("does not change the night it was given", () => {
    const before = JSON.stringify(night);
    mask.hide(night);
    expect(JSON.stringify(night)).toBe(before);
  });
});

describe("names in memos", () => {
  it.each([
    ["Rahim Uddin er taka", "CUSTOMER-1 er taka"],
    ["RAHIM   uddin", "CUSTOMER-1"],
    ["rahim uddiner taka", "CUSTOMER-1er taka"],
    ["Rahim er taka", "PERSON-1 er taka"],
    ["rahimke dilam", "PERSON-1ke dilam"],
    ["(Rahim)", "(PERSON-1)"],
    ["send to A-207, not a-208.", "send to ACC-7, not ACC-8."],
    ["C-201 asked", "CUST-1 asked"],
    ["islami bank fee", "islami bank fee"], // "Islam" is a name, "islami" is not
    ["urgent payment", "urgent payment"],
    ["", ""],
  ])("%s", (memo, hidden) => {
    expect(hideMemo(memo)).toBe(hidden);
  });

  it("hides a name in Bangla script, with its ending, however it was typed", () => {
    const bangla = loadNight("night-42", (raw) => {
      raw.customers[0].name = "রহিম মিয়া";
    });
    expect(hideMemo("রহিম মিয়া টাকা", bangla)).toBe("CUSTOMER-1 টাকা");
    expect(hideMemo("রহিমের টাকা", bangla)).toBe("PERSON-1ের টাকা");
    expect(getMask(bangla).restore("PERSON-1ের টাকা")).toBe("রহিমের টাকা");
  });

  it("hides phone numbers and other long numbers, but not invoice numbers or amounts", () => {
    const memos = loadNight("night-42", (raw) => {
      raw.events[9].memo = "call 01712-345678 or +8801812345678, a/c 1234567890123, invoice 4471, 900000";
    });
    const hidden = maskedMemo(memos, "CASE-1")!;
    expect(hidden).toBe("call NUMBER-1 or NUMBER-2, a/c NUMBER-3, invoice 4471, 900000");
    expect(getMask(memos).restore(hidden)).toBe(memos.events[9].type === "TRANSFER" && memos.events[9].memo);
  });
});

describe("unusual nights", () => {
  it("never uses a token that already occurs in the night", () => {
    const odd = loadNight("night-42", (raw) => {
      raw.events[9].memo = "pay ACC-1 now";
    });
    const sent = buildBriefInput(odd, "CASE-1", null)!;
    expect(sent.held_event.account_id).not.toBe("ACC-1");
    expect(getMask(odd).restore(sent.held_event)).toMatchObject({ account_id: "A-201", memo: "pay ACC-1 now" });
  });

  it("does not mix up ten or more customers", () => {
    const many = loadNight("night-42", (raw) => {
      for (let i = 9; i <= 12; i++) {
        raw.customers.push({ ...raw.customers[0], id: `C-2${i}`, name: `Extra Nr${i}`, account_id: `A-2${i}` });
      }
    });
    const { hide, restore } = getMask(many);
    expect(hide({ account_id: "A-210" })).toEqual({ account_id: "ACC-10" });
    expect(restore("ACC-1, ACC-10, ACC-100")).toBe("A-201, A-210, ACC-100");
  });

  it("gives a shared name to the right customer", () => {
    const twins = loadNight("night-42", (raw) => {
      raw.customers[7].name = raw.customers[0].name;
      raw.events[15].counterparty.name = raw.customers[0].name;
    });
    const [transfer] = buildBriefInput(twins, "CASE-4", null)!.timeline;
    expect(transfer.counterparty).toMatchObject({ account_id: "ACC-8", name: "CUSTOMER-8" });
    expect(getMask(twins).restore("CUSTOMER-8")).toBe("Rahim Uddin");
  });

  it("copes with customers, accounts and payees the customer list does not mention", () => {
    const missing = loadNight("night-42", (raw) => {
      raw.customers = [];
    });
    for (const { case_id } of missing.held) {
      expect(JSON.stringify(buildBriefInput(missing, case_id, null))).not.toMatch(/"[ACXDK]-\w/);
    }
  });

  it("does not let blank or purely numeric ids damage other text", () => {
    const numeric = loadNight("night-42", (raw) => {
      raw.customers[0].id = "5";
      raw.customers[1].name = " ";
      raw.customers[1].account_id = "";
    });
    const { hide } = getMask(numeric);
    expect(hide({ label: "5 minutes before", ts: "2026-12-31T21:05:00+06:00", customer_id: "5" })).toEqual({
      label: "5 minutes before", ts: "2026-12-31T21:05:00+06:00", customer_id: "CUST-1",
    });
  });

  it("hides only the full name of a company, whose words are ordinary words", () => {
    const company = loadNight("night-42", (raw) => {
      raw.customers[3].name = "Khan Medical Store";
    });
    expect(hideMemo("medical bill", company)).toBe("medical bill");
    expect(hideMemo("bill of khan medical store", company)).toBe("bill of CUSTOMER-4");
  });

  it("works on a night with nobody in it", () => {
    const empty = loadNight("night-42", (raw) => {
      raw.customers = [];
      raw.events = [];
      raw.held = [];
    });
    expect(getMask(empty).hide({ memo: "x" })).toEqual({ memo: "x" });
    expect(getMask(empty).restore("ACC-1")).toBe("ACC-1");
  });
});

describe("restoring an answer", () => {
  it("accepts the way an AI may write a token", () => {
    expect(mask.restore("Customer-1's ACC-1, (EXT-1).")).toBe("Rahim Uddin's A-201, (X-551).");
  });
  it("leaves unknown tokens and other data alone", () => {
    expect(mask.restore({ a: ["ACC-99", 5, null, true] })).toEqual({ a: ["ACC-99", 5, null, true] });
  });
});
