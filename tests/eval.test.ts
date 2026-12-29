import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { buildBriefInput, fingerprint, maskedMemo } from "@/lib/ai/input";
import { nightId } from "@/lib/decisions";
import { costOf, readPrices, scoreNight } from "@/lib/eval";
import { useEvaluationStore } from "@/lib/evaluation";
import type { CaseAi } from "@/lib/store";
import { truthSchema, type Brief, type Correction, type MemoReading, type Truth, type Verdict } from "@/lib/types";
import { loadNight, NIGHTS } from "./helpers";

const keyOf = (name: string): Truth =>
  truthSchema.parse(JSON.parse(readFileSync(`data/${name}.json`, "utf8")).truth);

const night = loadNight("night-42");
const key = keyOf("night-42");
const reading: MemoReading = {
  language: "en", english_meaning: "", signals: [], risk: "none", what_would_confirm: "",
};
const usage = { inputTokens: 100, outputTokens: 10 };

type Options = { family?: string; writtenAt?: string; corrections?: Correction[]; summary?: string; model?: string };

/** A saved answer that fits the night. */
function answer(caseId: string, verdict: Verdict, options: Options = {}, of = night): CaseAi {
  const { family = "NONE", corrections = [], summary = "", writtenAt, model = "m" } = options;
  const text = maskedMemo(of, caseId);
  const input = buildBriefInput(of, caseId, text ? reading : null, corrections)!;
  const data = {
    verdict, family, confidence: "high", summary, counter_evidence: [], unknowns: [], next_action: "",
    reasons: [{ text: "See the event.", seqs: [input.held_event.seq] }],
  } as Brief;
  return {
    memo: text ? { ok: true, data: reading, model: "m", ms: 7, usage, input: fingerprint(text) } : undefined,
    brief: { ok: true, data, model, ms: 1000, usage, input: fingerprint(input), corrections, writtenAt },
  };
}

describe.each(NIGHTS)("%s", (name) => {
  it("scores 100% when every brief gives the key's answer", () => {
    const loaded = loadNight(name);
    const truth = keyOf(name);
    const ai = Object.fromEntries(loaded.held.map(({ case_id: id }) => [
      `${loaded.night}/${id}`, answer(id, truth[id].verdict, { family: truth[id].family }, loaded),
    ]));
    const score = scoreNight(loaded, truth, ai);
    const count = loaded.held.length;
    expect(score).toMatchObject({ hasKey: true, compared: count, correct: count, familyCorrect: count, briefs: count });
  });
});

describe("the score", () => {
  it("puts every mistake in its cell, the answer key in rows and the AI in columns", () => {
    const score = scoreNight(night, key, {
      "N-42/CASE-1": answer("CASE-1", "LEGIT"), // fraud
      "N-42/CASE-3": answer("CASE-3", "FRAUD", { family: "MULE_ACTIVITY" }), // legit
      "N-42/CASE-4": answer("CASE-4", "FRAUD", { family: "CARD_TESTING" }), // another kind of fraud
    });
    expect(score).toMatchObject({ briefs: 3, compared: 3, correct: 1, familyCorrect: 0 });
    expect(score.matrix.FRAUD).toEqual({ FRAUD: 1, LEGIT: 1, NEED_MORE_INFO: 0 });
    expect(score.matrix.LEGIT).toEqual({ FRAUD: 1, LEGIT: 0, NEED_MORE_INFO: 0 });
    expect(score.cases.find(({ caseId }) => caseId === "CASE-2")).toMatchObject({ ai: null, isMatch: null });
  });

  it("is empty, not zero or 100%, before any brief", () => {
    expect(scoreNight(night, key, {})).toMatchObject({ briefs: 0, compared: 0, average: null, models: [] });
  });

  it("measures everything but accuracy without a key, or with one for other cases", () => {
    const ai = { "N-42/CASE-3": answer("CASE-3", "LEGIT") };
    const keys: (Truth | null)[] = [null, {}, { OTHER: key["CASE-1"] }];
    for (const truth of keys) {
      expect(scoreNight(night, truth, ai)).toMatchObject({ hasKey: false, briefs: 1, compared: 0, correct: 0 });
    }
  });

  it("ignores a brief about other data", () => {
    const edited = loadNight("night-42", (raw) => {
      raw.events.find(({ seq }: { seq: number }) => seq === 13).amount++;
    });
    expect(scoreNight(edited, key, { "N-42/CASE-3": answer("CASE-3", "LEGIT") }).briefs).toBe(0);
  });

  it("counts only the current run, never an older answer", () => {
    const at = (time: string) => `2026-12-29T10:${time}:00.000Z`;
    const ai = {
      "N-42/CASE-1": answer("CASE-1", "FRAUD", { writtenAt: at("01") }),
      "N-42/CASE-3": answer("CASE-3", "LEGIT", { writtenAt: at("09") }),
      "N-42/CASE-4": answer("CASE-4", "FRAUD"), // saved before times were kept
    };
    expect(scoreNight(night, key, ai)).toMatchObject({ briefs: 3, tooOld: 0 });
    const score = scoreNight(night, key, ai, at("05"));
    expect(score).toMatchObject({ briefs: 1, compared: 1, tooOld: 2 });
  });

  it("adds up unsupported claims, feedback, models, time and tokens", () => {
    const correction: Correction = { signals: [], ai_verdict: "FRAUD", human_verdict: "LEGIT", note: "" };
    const { issues, withFeedback, models, average, cases } = scoreNight(night, key, {
      "N-42/CASE-3": answer("CASE-3", "LEGIT", { summary: "They paid 123,456 Taka.", corrections: [correction] }),
      "N-42/CASE-4": answer("CASE-4", "FRAUD", { family: "MULE_ACTIVITY", model: "n" }), // has no memo
      "N-42/CASE-7": answer("CASE-7", "LEGIT", { model: "n" }),
    });
    expect(issues).toBe(1);
    expect(cases.find(({ caseId }) => caseId === "CASE-3")?.issues).toBe(1);
    expect(withFeedback).toBe(1);
    expect(models).toEqual([["n", 2], ["m", 1]]);
    // Three briefs and two memo readings.
    expect(average).toEqual({ briefMs: 1000, inputTokens: Math.round(500 / 3), outputTokens: Math.round(50 / 3) });
  });
});

describe("cost", () => {
  it("uses the prices per million tokens", () => {
    const average = { briefMs: 0, inputTokens: 2000, outputTokens: 1000 };
    expect(costOf(average, { input: 1.5, output: 7.5 })).toBeCloseTo(0.0105);
  });
  it.each([
    ["1.5", "7.5", { input: 1.5, output: 7.5 }], ["0", "0", { input: 0, output: 0 }],
    [undefined, "7.5", null], ["", "7.5", null], ["1.5", " ", null], ["cheap", "7.5", null], ["-1", "7.5", null],
  ])("reads %j and %j", (input, output, prices) => expect(readPrices(input, output)).toEqual(prices));
});

describe("settings", () => {
  beforeEach(() => useEvaluationStore.setState({ isShown: false, runs: {} }));
  it("keep a run per night, and the evaluation hidden by default", () => {
    expect(useEvaluationStore.getInitialState().isShown).toBe(false);
    useEvaluationStore.getState().startRun(night);
    const { runs } = useEvaluationStore.getState();
    expect(Object.keys(runs)).toEqual([nightId(night)]);
  });
});
