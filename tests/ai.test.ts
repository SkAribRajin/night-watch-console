import { readFileSync } from "node:fs";
import { APICallError } from "ai";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { briefInputSchema, buildBriefInput, fingerprint, keepRealPhrases } from "@/lib/ai/input";
import { splitByPhrases } from "@/lib/highlight";
import { parseNightText } from "@/lib/night";
import type { MemoReading, Night } from "@/lib/types";

const generateObject = vi.hoisted(() => vi.fn());
vi.mock("ai", async (original) => ({ ...(await original<typeof import("ai")>()), generateObject }));
vi.mock("@ai-sdk/google", () => ({ google: (id: string) => id }));

const schema = z.object({ x: z.number() });
const answer = { object: { x: 1 }, usage: { inputTokens: 10, outputTokens: 5 } };
const apiError = (statusCode: number, responseBody = "") =>
  new APICallError({ message: "no", url: "", requestBodyValues: {}, statusCode, responseBody });
const timeout = Object.assign(new Error("slow"), { name: "TimeoutError" });

describe("callJSON", () => {
  let call: (choice?: "light" | "strong" | "all") => Promise<unknown>;
  const modelsTried = () => generateObject.mock.calls.map(([options]) => options.model);

  beforeEach(async () => {
    vi.resetModules(); // forget which models are resting
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("AI_MODEL", "main");
    vi.stubEnv("AI_FALLBACK_MODEL", "backup");
    generateObject.mockReset();
    const { callJSON } = await import("@/lib/ai/client");
    call = (choice = "all") => callJSON("test", "system", "user", schema, "low", choice);
  });

  it("returns the answer with its model and tokens", async () => {
    generateObject.mockResolvedValueOnce(answer);
    expect(await call()).toMatchObject({
      ok: true, data: { x: 1 }, model: "main", usage: { inputTokens: 10, outputTokens: 5 },
    });
  });

  it.each([
    ["overloaded", apiError(503)],
    ["too slow", timeout],
    ["invalid JSON", new Error("bad json")],
  ])("uses the backup model when the main one is %s", async (_, error) => {
    generateObject.mockRejectedValueOnce(error).mockResolvedValueOnce(answer);
    expect(await call()).toMatchObject({ ok: true, model: "backup" });
    expect(modelsTried()).toEqual(["main", "backup"]);
  });

  it("goes straight to the backup while an overloaded model rests", async () => {
    generateObject.mockRejectedValueOnce(apiError(503)).mockResolvedValue(answer);
    await call();
    await call();
    expect(modelsTried()).toEqual(["main", "backup", "backup"]);
  });

  it("asks every model in turn, and none of them again while they rest", async () => {
    vi.stubEnv("AI_FALLBACK_MODEL", "backup, second");
    generateObject.mockRejectedValue(apiError(429, '"retryDelay": "17s"'));
    expect(await call()).toMatchObject({ ok: false, kind: "busy", retryAfterMs: 17_000 });
    expect(modelsTried()).toEqual(["main", "backup", "second"]);
    expect(await call()).toMatchObject({ ok: false, kind: "busy" });
    expect(generateObject).toHaveBeenCalledTimes(3);
  });

  it("keeps weaker models for easy work, or until any model may answer", async () => {
    vi.stubEnv("AI_FALLBACK_MODEL", "backup,weak");
    generateObject.mockRejectedValue(new Error("bad json"));
    await call("strong");
    expect(modelsTried()).toEqual(["main", "backup"]);
    generateObject.mockClear();
    await call("light");
    expect(modelsTried()).toEqual(["weak", "backup", "main"]);
  });

  it("retries a single model once after an invalid answer", async () => {
    vi.stubEnv("AI_FALLBACK_MODEL", "main");
    generateObject.mockRejectedValue(new Error("bad json"));
    expect(await call()).toMatchObject({ ok: false, kind: "failed" });
    expect(modelsTried()).toEqual(["main", "main"]);
  });

  it("says a busy backup is worth waiting for, even when the main model is out for the day", async () => {
    generateObject
      .mockRejectedValueOnce(apiError(429, 'PerDay "retryDelay": "6394s"'))
      .mockRejectedValueOnce(apiError(503));
    expect(await call()).toMatchObject({ ok: false, kind: "busy", retryAfterMs: 10_000 });
  });

  it("stops at once when the key is refused", async () => {
    generateObject.mockRejectedValue(apiError(400, '{"message":"API key not valid"}'));
    expect(await call()).toMatchObject({ ok: false, kind: "setup" });
    expect(modelsTried()).toEqual(["main"]);
  });

  it("waits for a resting model when the only free one is too slow", async () => {
    generateObject.mockRejectedValueOnce(apiError(503)).mockResolvedValueOnce(answer);
    await call(); // the main model now rests
    generateObject.mockRejectedValue(timeout);
    expect(await call()).toMatchObject({ ok: false, kind: "busy" });
  });

  it("does not ask to wait when every daily limit is used up", async () => {
    generateObject.mockRejectedValue(apiError(429, "GenerateRequestsPerDayPerProject"));
    expect(await call()).toMatchObject({ ok: false, kind: "failed" });
    expect(await call()).toMatchObject({ ok: false, kind: "failed", error: expect.stringContaining("daily") });
    expect(generateObject).toHaveBeenCalledTimes(2);
  });
});

describe("what the AI is given", () => {
  const load = (name: string): { raw: string; night: Night } => {
    const raw = readFileSync(`data/${name}.json`, "utf8");
    const result = parseNightText(raw);
    if (!result.ok) throw new Error("bad night");
    return { raw, night: result.night };
  };

  it.each(["night-42", "night-43"])("%s: valid and without truth", (name) => {
    const { raw, night } = load(name);
    const truth = Object.values(JSON.parse(raw).truth as Record<string, { why: string }>);
    for (const { case_id } of night.held) {
      const input = buildBriefInput(night, case_id, null)!;
      expect(briefInputSchema.safeParse(input).success).toBe(true);
      const text = JSON.stringify(input);
      for (const { why } of truth) expect(text).not.toContain(why);
    }
  });

  it("refuses an input with a truth field", () => {
    const input = buildBriefInput(load("night-42").night, "CASE-1", null);
    expect(briefInputSchema.safeParse({ ...input, truth: {} }).success).toBe(false);
  });

  it("changes the fingerprint only when the input changes", () => {
    expect(fingerprint({ a: 1 })).toBe(fingerprint({ a: 1 }));
    expect(fingerprint({ a: 1 })).not.toBe(fingerprint({ a: 2 }));
  });
});

describe("memo phrases", () => {
  it("drops phrases the memo does not contain", () => {
    const signal = (phrase: string) =>
      ({ phrase, pattern: "URGENCY_PRESSURE", explanation: "" }) as const;
    const reading: MemoReading = {
      language: "banglish", english_meaning: "", risk: "high", what_would_confirm: "",
      signals: [signal("Taratari"), signal("send now"), signal(" ")],
    };
    expect(keepRealPhrases("phone e bolse taratari", reading).signals).toEqual([signal("Taratari")]);
  });

  it("marks phrases without losing any text", () => {
    expect(splitByPhrases("Tax er taka (tax)", ["tax", "(TAX)"])).toEqual([
      { part: "Tax", marked: true },
      { part: " er taka ", marked: false },
      { part: "(tax)", marked: true },
    ]);
    expect(splitByPhrases("abc", [])).toEqual([{ part: "abc", marked: false }]);
  });
});
