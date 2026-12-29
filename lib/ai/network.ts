import { buildChainInput, type ChainStory } from "../chain-story";
import type { Chain, FlowGraph } from "../graph";
import { getMask } from "../mask";
import {
  casesNotReproduced,
  enabledRules,
  valuesSeen,
  type CompiledRule,
  type RuleInput,
} from "../rules";
import { chainKey, ruleKey, useNightStore, type Saved } from "../store";
import type { Night } from "../types";
import { ask, isReplaced, setStatus } from "./ask";
import { fingerprint } from "./input";
import type { AiResult } from "./result";

/* The AI calls behind the network page: the night's rules, and the story of a chain. */

const RULES_AT_ONCE = 2;
/** An analyst is watching. */
const STORY_WAITS = 2;

/** What is sent to translate one rule. A rule may name an account, so it is masked too. */
function ruleInput(night: Night, text: string): RuleInput {
  return getMask(night).hide({ rule: text, values_seen: valuesSeen(night) });
}

export type RuleState = {
  id: string;
  text: string;
  /**
   * ready: translated and safe to use. unknown: names something the app does not know. wrong: does
   * not match a case that this rule held. missing: not translated (yet).
   */
  state: "ready" | "unknown" | "wrong" | "missing";
  compiled?: CompiledRule;
  /** Unknown terms, or the cases that the translation does not match. */
  details: string[];
};

/** Every enabled rule with its saved translation, if that still fits, and what code thinks of it. */
export function ruleStates(
  night: Night,
  saved: Record<string, Saved<CompiledRule>>,
): RuleState[] {
  return enabledRules(night).map(({ id, text }): RuleState => {
    const answer = saved[ruleKey(night, id)];
    if (answer?.input !== fingerprint(ruleInput(night, text))) {
      return { id, text, state: "missing", details: [] };
    }
    const compiled = getMask(night).restore(answer.data);
    if (compiled.unknown_terms.length > 0) {
      return { id, text, state: "unknown", compiled, details: compiled.unknown_terms };
    }
    const details = casesNotReproduced(night, id, compiled.rule.when);
    return { id, text, state: details.length > 0 ? "wrong" : "ready", compiled, details };
  });
}

/**
 * Translates the rules that have no translation yet. A wrong one is only asked for again when an
 * analyst wants to, or every page load would spend requests on it.
 */
export async function translateRules(
  night: Night,
  isStopped = isReplaced(night),
  retryWrong = false,
): Promise<void> {
  const waiting = ruleStates(night, useNightStore.getState().rules).filter(
    ({ state }) => state === "missing" || (retryWrong && state === "wrong"),
  );
  for (const { id } of waiting) setStatus(ruleKey(night, id), "working");
  const worker = async () => {
    while (waiting.length > 0 && !isStopped()) {
      const { id, text } = waiting.shift()!;
      await translateRule(night, id, text, isStopped);
    }
  };
  await Promise.all(Array.from({ length: RULES_AT_ONCE }, worker));
}

/** The light models are good enough here, because code checks them. If they fail, the strong ones try. */
async function translateRule(
  night: Night,
  id: string,
  text: string,
  isStopped: () => boolean,
): Promise<void> {
  const key = ruleKey(night, id);
  const input = ruleInput(night, text);
  const isRight = (data: CompiledRule) =>
    casesNotReproduced(night, id, getMask(night).restore(data).rule.when).length === 0;

  let result = await ask<CompiledRule>("/api/rule", { input }, isStopped);
  const isUseless = result.ok ? !isRight(result.data) : result.kind !== "setup";
  if (isUseless && !isStopped()) {
    const second = await ask<CompiledRule>("/api/rule", { input, careful: true }, isStopped);
    if (second.ok) result = second;
  }
  if (isStopped()) return;
  if (result.ok) {
    const answer = { ...result, input: fingerprint(input) };
    useNightStore.setState(({ rules }) => ({ rules: { ...rules, [key]: answer } }));
  }
  setStatus(key, result.ok ? undefined : "failed");
}

/** The saved story of a chain, unless the facts have changed since. */
export function currentStory(
  night: Night,
  graph: FlowGraph,
  chain: Chain,
  saved: Record<string, Saved<ChainStory>>,
): Saved<ChainStory> | undefined {
  const story = saved[chainKey(night, chain.id)];
  return story?.input === fingerprint(buildChainInput(night, graph, chain)) ? story : undefined;
}

/** Asks the AI to explain a chain, and saves the answer. */
export async function explainChain(
  night: Night,
  graph: FlowGraph,
  chain: Chain,
): Promise<AiResult<ChainStory>> {
  const input = buildChainInput(night, graph, chain);
  const isStopped = isReplaced(night);
  const result = await ask<ChainStory>("/api/chain-story", input, isStopped, STORY_WAITS);
  if (result.ok && !isStopped()) {
    const story = { ...result, input: fingerprint(input) };
    useNightStore.setState(({ stories }) => ({
      stories: { ...stories, [chainKey(night, chain.id)]: story },
    }));
  }
  return result;
}
