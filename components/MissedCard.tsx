"use client";

import { LoaderCircle, RotateCw } from "lucide-react";
import { NotHeldBadge } from "@/components/Badges";
import { Card } from "@/components/Card";
import { Seq } from "@/components/References";
import { Button } from "@/components/ui/button";
import { translateRules, type RuleState } from "@/lib/ai/network";
import { describeEvent } from "@/lib/describe";
import { formatCount, formatTime } from "@/lib/format";
import type { Chain } from "@/lib/graph";
import type { Missed } from "@/lib/rules";
import { ruleKey, useNightStore } from "@/lib/store";
import type { Night } from "@/lib/types";

type Props = { night: Night; rules: RuleState[]; missed: Missed[]; chains: Chain[] };

/** Payments that the bank's own rules describe, but that nobody stopped. */
export function MissedCard({ night, rules, missed, chains }: Props) {
  const status = useNightStore((state) => state.aiStatus);
  // A rule without a failed try is being translated, or waits until the cases have been read.
  const isWorking = rules.some(({ id, state }) => {
    const now = status[ruleKey(night, id)];
    return now === "working" || (state === "missing" && now !== "failed");
  });
  const usable = rules.filter(({ state }) => state === "ready").length;
  const broken = rules.filter(({ state }) => state === "wrong" || state === "unknown");
  const untranslated = rules.filter(({ state }) => state === "missing");
  const inChain = new Set(chains.flatMap(({ edges }) => edges.map(({ seq }) => seq)));

  return (
    <Card
      title="Missed by the live rules"
      note="The night's own rules, run again by code on every payment."
    >
      <div className="space-y-3 text-sm">
        {rules.length === 0 && <p className="text-muted-foreground">This night has no active rules.</p>}
        <ul className="space-y-3">
          {missed.map(({ event, ruleIds }) => (
            <li key={event.seq}>
              <p>
                <Seq>{event.seq}</Seq> {formatTime(event.ts).slice(0, 5)} · {event.type} <NotHeldBadge />
              </p>
              <p>{describeEvent(event)}</p>
              <p className="text-xs text-muted-foreground">
                From {event.account_id}. Matches {ruleIds.join(", ")}
                {inChain.has(event.seq) && ". Part of a mule chain"}
              </p>
            </li>
          ))}
        </ul>
        {missed.length === 0 && usable > 0 && usable === rules.length && (
          <p>None: every payment that an active rule describes was held.</p>
        )}

        {rules.length > 0 && (
          <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
            {isWorking && <LoaderCircle className="size-3.5 shrink-0 animate-spin" aria-hidden />}
            {usable} of {formatCount(rules.length, "rule")} translated by AI and checked
            {isWorking && ". The cases are read first"}
          </p>
        )}
        {broken.map(({ id, state, details }) => (
          <p key={id} className="rounded bg-amber-100 p-2 text-xs text-amber-900">
            {id} is left out:{" "}
            {state === "unknown"
              ? `the app does not know “${details.join("”, “")}”.`
              : `its translation does not match ${details.join(", ")}, which it held.`}
          </p>
        ))}
        {!isWorking && untranslated.length > 0 && (
          <p role="alert" className="text-xs">
            AI unavailable: {untranslated.map(({ id }) => id).join(", ")} could not be translated, so
            this list may be incomplete.
          </p>
        )}
        {!isWorking && (untranslated.length > 0 || broken.some(({ state }) => state === "wrong")) && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => void translateRules(night, undefined, true)}
          >
            <RotateCw aria-hidden /> Translate again
          </Button>
        )}
      </div>
    </Card>
  );
}
