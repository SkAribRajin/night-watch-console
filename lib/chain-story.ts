import { z } from "zod";
import type { Chain, FlowGraph } from "./graph";
import { getMask } from "./mask";
import type { Night } from "./types";
import { findProblems, splitSentences } from "./verify";

/* The AI's account of one mule chain: what it is given, and how code checks what it says. */

const MAX_SENTENCES = 5;

export const chainStorySchema = z.object({
  title: z.string().describe("At most 10 words"),
  story: z.string().describe(`At most ${MAX_SENTENCES} sentences, citing seq numbers`),
  money_in: z.number().describe("Taka that entered the chain"),
  money_out: z.number().describe("Taka that left the chain"),
  accounts: z.array(z.string()).describe("The accounts that passed the money on, in order"),
  recommended_actions: z.array(z.string()).min(1).max(4),
});

export type ChainStory = z.infer<typeof chainStorySchema>;

export const chainInputSchema = z.strictObject({
  /** Accounts that passed the money on, in the order it reached them. */
  accounts: z.array(
    z.strictObject({
      account_id: z.string(),
      segment: z.string().nullable(),
      account_age_days: z.number().nullable(),
    }),
  ),
  hops: z.array(
    z.strictObject({
      seq: z.number().int(),
      ts: z.string(),
      type: z.string(),
      from: z.string(),
      to: z.string(),
      agent_id: z.string().optional(),
      amount: z.number(),
      memo: z.string().nullable(),
      held: z.boolean(),
    }),
  ),
  money_in: z.number(),
  money_out: z.number(),
  minutes: z.number(),
  account_count: z.number(),
});

export type ChainInput = z.infer<typeof chainInputSchema>;

/** The computed facts of a chain, masked: exactly what is sent. */
export function buildChainInput(night: Night, graph: FlowGraph, chain: Chain): ChainInput {
  const label = (id: string) => graph.nodes.get(id)!.label;
  return getMask(night).hide({
    accounts: chain.accounts.map((id) => {
      const { label: account_id, owner } = graph.nodes.get(id)!;
      return {
        account_id,
        segment: owner?.segment ?? null,
        account_age_days: owner?.account_age_days ?? null,
      };
    }),
    hops: chain.edges.map(({ seq, ts, type, from, to, amount, memo, caseId }) => ({
      seq,
      ts,
      type,
      from: label(from),
      to: label(to),
      ...(type === "MFS_CASHOUT" ? { agent_id: label(to) } : {}),
      amount,
      memo,
      held: caseId !== null,
    })),
    money_in: chain.moneyIn,
    money_out: chain.moneyOut,
    minutes: chain.minutes,
    account_count: chain.accounts.length,
  });
}

/** What the story says that the facts do not. Both are still masked. */
export function checkStory(story: ChainStory, input: ChainInput): string[] {
  const problems: string[] = [];
  if (story.money_in !== input.money_in || story.money_out !== input.money_out) {
    problems.push("the AI's totals differ from the computed ones, which are shown here");
  }
  const known = new Set(input.accounts.map(({ account_id }) => account_id));
  const named = new Set(story.accounts);
  if (known.size !== named.size || [...known].some((id) => !named.has(id))) {
    problems.push("the AI's list of accounts differs from the computed one, which is shown here");
  }
  if (splitSentences(story.story).length > MAX_SENTENCES) {
    problems.push(`the story is longer than ${MAX_SENTENCES} sentences`);
  }
  if (!/(?:\bseqs?\b\.?\s*|#)\d/i.test(story.story)) problems.push("the story cites no event");
  return [
    ...new Set([
      ...problems,
      ...findProblems(`${story.title}. ${story.story}`, input, input.hops, true),
      ...findProblems(story.recommended_actions.join("\n"), input, input.hops, false),
    ]),
  ];
}
