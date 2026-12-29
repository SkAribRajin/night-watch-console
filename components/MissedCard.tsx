"use client";

import { LoaderCircle, RotateCw } from "lucide-react";
import { NotHeldBadge } from "@/components/Badges";
import { Card } from "@/components/Card";
import { Seq } from "@/components/References";
import { Button } from "@/components/ui/button";
import type { MissedCheck } from "@/components/use-missed";
import { translateRules } from "@/lib/ai/network";
import { describeEvent } from "@/lib/describe";
import { formatCount, formatTime } from "@/lib/format";
import type { Chain } from "@/lib/graph";
import { MISSED_ID } from "@/lib/nav";
import { missedClues } from "@/lib/rules";
import type { Night } from "@/lib/types";
import { eventName, ruleName } from "@/lib/words";

type Props = { night: Night; check: MissedCheck; chains: Chain[] };

/** Payments that the bank's own rules describe, but that nobody stopped. */
export function MissedCard({ night, check, chains }: Props) {
  const { rules, missed, usable } = check;
  const isWorking = check.state === "working";
  const broken = rules.filter(({ state }) => state === "wrong" || state === "unknown");
  const untranslated = rules.filter(({ state }) => state === "missing");
  const nameOf = (id: string) => ruleName(rules.find((rule) => rule.id === id)?.text ?? null) ?? "rule";
  const inChain = new Set(chains.flatMap(({ edges }) => edges.map(({ seq }) => seq)));

  return (
    <Card
      id={MISSED_ID}
      title="Missed by the live rules"
      note="The night's own rules, run again by code on every payment."
    >
      <div className="space-y-3 text-sm">
        {rules.length === 0 && <p className="text-muted-foreground">This night has no active rules.</p>}
        <ul className="space-y-3">
          {missed.map(({ event, ruleIds }) => (
            <li key={event.seq}>
              <p>
                <Seq>{event.seq}</Seq> {formatTime(event.ts).slice(0, 5)} · {eventName(event.type)} <NotHeldBadge />
              </p>
              <p>{describeEvent(event)}</p>
              <p className="text-xs text-muted-foreground">
                From {event.account_id}. Matches{" "}
                {ruleIds.map((id) => `${nameOf(id)} (${id})`).join(", ")}
                {inChain.has(event.seq) && ". Part of a mule chain"}
              </p>
            </li>
          ))}
        </ul>
        {missedClues(night, missed).map(({ ruleId, wentInside, missed: count, held }) => (
          <p key={ruleId} className="rounded bg-blue-50 p-2 text-xs text-blue-950">
            <strong>A clue:</strong>{" "}
            {count === 1 ? "the missed payment" : count === 2 ? "both missed payments" : `all ${count} missed payments`}{" "}
            {wentInside ? "stayed inside this bank" : "went to other banks"}, but all {held} payments
            held by the rule “{nameOf(ruleId)}” {wentInside ? "went to other banks" : "stayed inside this bank"}.
            The live system may treat the two differently. The night’s file does not say why a payment
            was not held.
          </p>
        ))}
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
