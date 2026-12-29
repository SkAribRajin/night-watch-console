import { describe, expect, it } from "vitest";
import { describeEvent } from "@/lib/describe";
import { caseSignals } from "@/lib/signals";
import { briefSchema, eventSchema } from "@/lib/types";
import { eventName, FAMILY_MEANING, plainWords, readable, ruleName, SIGNAL_MEANING } from "@/lib/words";
import { loadNight, NIGHTS } from "./helpers";

const CODE_NAME = /\b[A-Z]{2,}_[A-Z_]+\b|\bundefined\b/;

describe.each(NIGHTS)("%s in plain words", (name) => {
  const night = loadNight(name);
  it("shows no code names", () => {
    for (const event of night.events) {
      expect(`${eventName(event.type)} ${describeEvent(event)}`).not.toMatch(CODE_NAME);
    }
  });
  it("explains every signal", () => {
    for (const { case_id } of night.held) {
      for (const { id } of caseSignals(night, case_id)) expect(SIGNAL_MEANING[id], id).toBeTruthy();
    }
  });
  it("gives every rule its own short name", () => {
    const names = night.rules.rules.map(({ text }) => ruleName(text)!);
    expect(new Set(names).size).toBe(names.length);
    for (const short of names) expect(short.length).toBeLessThanOrEqual(45);
  });
});

it("has a name for every event type and a meaning for every kind of fraud", () => {
  for (const { shape } of eventSchema.options) expect(eventName(shape.type.value)).toBeTruthy();
  for (const family of briefSchema.shape.family.options) {
    if (family !== "NONE") expect(FAMILY_MEANING[family]).toBeTruthy();
  }
});

it.each([
  ["If the SIM was swapped, hold it for the analysts as an account takeover and keep checking the rest.", "Account takeover"],
  ["If the card was tested, block it as card testing.", "Card testing"],
  ["If the amount is 500000 Taka or more, hold it for the analysts with no fraud reason and keep checking the rest.", "Amount is 500,000 Taka or more"],
  ["If the amount is 50000 Taka or more and it is a transfer to a payee this customer has never paid before, hold it for the analysts with no fraud reason.", "Amount is 50,000 Taka or more, new payee"],
  ["Hold everything", "Hold everything"],
  ["", null],
  [null, null],
])("names the rule %j %j", (text, name) => expect(ruleName(text)).toBe(name));

it("rewords code names inside a sentence, and nothing else", () => {
  expect(readable("Reset by SMS_OTP; EXPAT_FAMILY, A-203, OTP")).toBe("Reset by SMS code; expat family, A-203, OTP");
});

it("words an unknown code name", () => expect(plainWords("EXPAT_FAMILY")).toBe("Expat family"));
