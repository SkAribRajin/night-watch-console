import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";
import { briefRequestSchema } from "@/lib/ai/input";
import { rerunCases, startPrefetch } from "@/lib/ai/prefetch";
import { nightId, useDecisionStore } from "@/lib/decisions";
import { useNightStore } from "@/lib/store";
import type { Brief } from "@/lib/types";
import { loadNight } from "./helpers";

type Recorded = { night: string; case_id: string; brief: Brief };
const recorded: Recorded[] = JSON.parse(readFileSync("tests/fixtures/briefs.json", "utf8"));
const good = recorded.find((item) => item.night === "night-42" && item.case_id === "CASE-3")!.brief;
const bad: Brief = { ...good, summary: "The customer used a known device." };

/** CASE-3 only, without a memo, so that every request is about its brief. */
const night = loadNight("night-42", (raw) => {
  raw.held = raw.held.filter((held: { case_id: string }) => held.case_id === "CASE-3");
  raw.events.find((event: { seq: number }) => event.seq === 13).memo = null;
});

const answer = (data: Brief) => ({
  ok: true, data, model: "m", ms: 5, usage: { inputTokens: 1, outputTokens: 1 },
});
const busy = { ok: false, kind: "busy", error: "busy", retryAfterMs: 1 };
const failed = { ok: false, kind: "failed", error: "no" };

beforeEach(() => {
  useNightStore.setState({ ai: {}, aiStatus: {} });
  useDecisionStore.setState({ decisions: [] });
});

/** Runs the background reading against scripted answers, and returns what was sent and saved. */
async function run(answers: object[]) {
  const sent: { any_model?: boolean; review?: { problems: string[] } }[] = [];
  vi.stubGlobal("fetch", async (_: string, { body }: { body: string }) => {
    const request = JSON.parse(body);
    expect(briefRequestSchema.safeParse(request).success).toBe(true);
    sent.push(request);
    return Response.json(answers[sent.length - 1] ?? failed);
  });
  const stop = startPrefetch(night);
  const key = "N-42/CASE-3";
  await vi.waitFor(() => expect(useNightStore.getState().aiStatus[key]).not.toBe("working"));
  stop();
  const { ai, aiStatus } = useNightStore.getState();
  return { sent, brief: ai[key]?.brief, status: aiStatus[key] };
}

it("asks once when the brief is fine", async () => {
  const { sent, brief } = await run([answer(good)]);
  expect(sent).toHaveLength(1);
  expect(brief).toMatchObject({ data: good });
  expect(brief?.review).toBeUndefined();
});

it("sends a brief with an unsupported claim back once, and keeps the correction", async () => {
  const { sent, brief } = await run([answer(bad), answer(good)]);
  expect(sent).toHaveLength(2);
  expect(sent[1].review?.problems).toEqual([expect.stringContaining("known device")]);
  expect(brief).toMatchObject({ data: good, ms: 10, usage: { inputTokens: 2, outputTokens: 2 } });
});

it.each([
  ["no better", answer({ ...bad, summary: "It came from the usual device." })],
  ["a different verdict", answer({ ...good, verdict: "NEED_MORE_INFO" })],
  ["a failure", failed],
])("keeps the first brief when the second is %s", async (_, second) => {
  const { sent, brief, status } = await run([answer(bad), second]);
  expect(sent).toHaveLength(2);
  expect(brief?.data).toEqual(bad);
  expect(status).toBeUndefined();
});

it("lets any model answer only after waiting for the stronger ones", async () => {
  const { sent, brief } = await run([busy, busy, busy, answer(good)]);
  expect(sent.map(({ any_model }) => any_model ?? false)).toEqual([false, false, false, true]);
  expect(brief?.data).toEqual(good);
});

it("does not try other models when the key is wrong", async () => {
  const { sent, status } = await run([{ ok: false, kind: "setup", error: "key" }]);
  expect(sent).toHaveLength(1);
  expect(status).toBe("failed");
});

it("re-runs a brief with the corrections, and keeps the old one if that fails", async () => {
  const two = loadNight("night-42", (raw) => {
    raw.held = raw.held.filter((held: { case_id: string }) => /CASE-[34]$/.test(held.case_id));
    for (const event of raw.events) if (event.seq === 13) event.memo = null;
  });
  useNightStore.setState({ night: two });
  const sent: { input: { analyst_corrections?: object[] } }[] = [];
  let reply: object = answer(good);
  vi.stubGlobal("fetch", async (_: string, { body }: { body: string }) => {
    sent.push(JSON.parse(body));
    return Response.json(reply);
  });
  await rerunCases(two, ["CASE-3"]);
  expect(sent.at(-1)?.input.analyst_corrections).toBeUndefined();

  useDecisionStore.getState().record({
    night: nightId(two), caseId: "CASE-4", aiVerdict: "FRAUD", verdict: "LEGIT", analyst: "Mina",
    secondsToDecide: 9, note: "family shop", decidedAt: "2026-12-29T19:15:00.000Z",
  });
  reply = failed;
  await rerunCases(two, ["CASE-3"]);
  expect(sent.at(-1)?.input.analyst_corrections).toMatchObject([{ note: "family shop" }]);
  const saved = () => useNightStore.getState().ai["N-42/CASE-3"].brief;
  expect(saved()).toMatchObject({ data: good, corrections: [] });

  reply = answer(good);
  await rerunCases(two, ["CASE-3"]);
  expect(saved()?.corrections).toMatchObject([{ note: "family shop" }]);
});
