"use client";

import { LoaderCircle, Sparkles } from "lucide-react";
import { useMemo, useState } from "react";
import { Card } from "@/components/Card";
import { Explain } from "@/components/Explain";
import { Button } from "@/components/ui/button";
import { currentStory, explainChain } from "@/lib/ai/network";
import { buildChainInput, checkStory, type ChainStory } from "@/lib/chain-story";
import { formatCount, formatTaka } from "@/lib/format";
import type { Chain, FlowGraph } from "@/lib/graph";
import { getMask } from "@/lib/mask";
import { useNightStore, type Saved } from "@/lib/store";
import type { Night } from "@/lib/types";

/** For people who have never heard the term. */
export const MULE_CHAIN =
  "Stolen money is moved quickly through several people's accounts, so that it is hard to follow. The owners are called mules.";

type Props = { night: Night; graph: FlowGraph; chain: Chain };

/** One mule chain: the computed totals first, then the AI's explanation if asked for. */
export function ChainCard({ night, graph, chain }: Props) {
  return (
    <Card
      title={<Explain meaning={MULE_CHAIN}>Mule chain</Explain>}
      note={`Money sent on through ${formatCount(chain.accounts.length, "account")} within an hour of arriving at each.`}
    >
      <div className="space-y-3 text-sm">
        <p className="font-medium">{chainPath(graph, chain)}</p>
        <dl className="grid grid-cols-3 gap-2">
          {[
            ["Money in", formatTaka(chain.moneyIn)],
            ["Money out", formatTaka(chain.moneyOut)],
            ["Time", formatCount(chain.minutes, "minute")],
          ].map(([name, value]) => (
            <div key={name}>
              <dt className="text-xs text-muted-foreground">{name}</dt>
              <dd className="font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
        <Story night={night} graph={graph} chain={chain} />
      </div>
    </Card>
  );
}

/** "A-1 → A-2" */
export const chainPath = (graph: FlowGraph, chain: Chain) =>
  chain.accounts.map((id) => graph.nodes.get(id)!.label).join(" → ");

function Story({ night, graph, chain }: { night: Night; graph: FlowGraph; chain: Chain }) {
  const saved = useNightStore((state) => state.stories);
  const story = useMemo(
    () => currentStory(night, graph, chain, saved),
    [night, graph, chain, saved],
  );
  const [status, setStatus] = useState<"idle" | "working" | "failed">("idle");

  async function explain() {
    setStatus("working");
    const result = await explainChain(night, graph, chain);
    setStatus(result.ok ? "idle" : "failed");
  }

  if (status === "working") {
    return (
      <p role="status" className="flex items-center gap-2 text-muted-foreground">
        <LoaderCircle className="size-4 animate-spin" aria-hidden /> Explaining the chain…
      </p>
    );
  }
  if (story) return <StoryText night={night} graph={graph} chain={chain} story={story} />;
  return (
    <div>
      {status === "failed" && (
        <p role="alert" className="mb-2">
          AI unavailable: the totals and the steps are computed and complete.
        </p>
      )}
      <Button variant="outline" onClick={() => void explain()}>
        <Sparkles aria-hidden /> {status === "failed" ? "Try again" : "Explain this chain"}
      </Button>
    </div>
  );
}

type StoryProps = { night: Night; graph: FlowGraph; chain: Chain; story: Saved<ChainStory> };

function StoryText({ night, graph, chain, story }: StoryProps) {
  const mask = getMask(night);
  const problems = useMemo(
    () => mask.restore(checkStory(story.data, buildChainInput(night, graph, chain))),
    [mask, story, night, graph, chain],
  );
  const { title, story: text, recommended_actions } = mask.restore(story.data);
  return (
    <section aria-label="AI explanation" className="space-y-2 border-t pt-3">
      <h3 className="font-semibold">{title}</h3>
      {problems.length === 0 ? (
        <p className="text-xs text-green-800">Checked: totals, accounts, events and figures match the data.</p>
      ) : (
        <div role="alert" className="rounded bg-amber-100 p-2 text-xs text-amber-900">
          <p className="font-medium">Check this story against the steps:</p>
          <ul className="list-disc pl-4">
            {problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </div>
      )}
      <p>{text}</p>
      <h4 className="text-xs text-muted-foreground">Recommended</h4>
      <ul className="list-disc space-y-1 pl-5">
        {recommended_actions.map((action, i) => (
          <li key={i}>{action}</li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">
        Written by {story.model} in {(story.ms / 1000).toFixed(1)} s from masked facts.
      </p>
    </section>
  );
}
