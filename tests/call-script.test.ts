import { describe, expect, it } from "vitest";
import { buildBriefInput } from "@/lib/ai/input";
import { callScriptSchema, STANDARD_SCRIPT } from "@/lib/call-script";
import { findInvented } from "@/lib/verify";
import { loadNight } from "./helpers";

const isValid = (change: object) =>
  callScriptSchema.safeParse({ ...STANDARD_SCRIPT, ...change }).success;

describe("a call script", () => {
  it("accepts the standard one", () => {
    expect(isValid({})).toBe(true);
  });

  it.each([
    ["no warning at all", { script_en: "Hello. Did you send money?" }],
    ["one secret missing", { script_en: "The bank will never ask for your OTP or PIN." }],
    ["a request for a PIN", { script_en: `${STANDARD_SCRIPT.script_en} Please tell me your PIN.` }],
    ["a request in Bangla", { script_bn: `${STANDARD_SCRIPT.script_bn} আপনার পিন বলুন।` }],
    ["English instead of Bangla", { script_bn: STANDARD_SCRIPT.script_en }],
    ["a question for a password", { questions: ["What is your password?"] }],
    ["no questions", { questions: [] }],
  ])("is refused with %s", (_, change) => {
    expect(isValid(change)).toBe(false);
  });

  it.each([
    ["Has anyone asked you for your OTP or PIN?"],
    ["Did you make this payment?"],
    ["Are you spinning a story?"], // "pin" inside a word
  ])("may ask: %s", (question) => {
    expect(isValid({ questions: [question] })).toBe(true);
  });

  it("accepts a Bangla warning typed with either form of the letter য়", () => {
    for (const form of ["NFC", "NFD"]) {
      expect(isValid({ script_bn: STANDARD_SCRIPT.script_bn.normalize(form) })).toBe(true);
    }
  });

  it("is checked for amounts that are not in the case, also in Bangla", () => {
    const input = buildBriefInput(loadNight("night-42"), "CASE-8", null)!;
    expect(findInvented("আপনার ২৫,০০০ টাকা থামানো হয়েছে। We paused 25,000 Taka.", input)).toEqual([]);
    expect(findInvented("আপনার ৭৫,০০০ টাকা থামানো হয়েছে।", input)).toHaveLength(1);
  });
});
