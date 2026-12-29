"use client";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { HoldingRule } from "@/lib/cases";
import { ruleName } from "@/lib/words";

/** A rule by its short name, with its number and full text on hover or focus. */
export function RuleTag({ rule: { id, text } }: { rule: HoldingRule }) {
  return (
    <Tooltip>
      <TooltipTrigger className="cursor-help rounded border px-1.5 py-0.5 text-left text-xs">
        {ruleName(text) ?? id}
      </TooltipTrigger>
      <TooltipContent>
        {id}: {text ?? "This night's ruleset has no text for this rule."}
      </TooltipContent>
    </Tooltip>
  );
}
