"use client";

import type { ReactNode } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/** A word or sentence with a short explanation on hover or keyboard focus. */
export function Explain({ meaning, children }: { meaning: string | undefined; children: ReactNode }) {
  if (!meaning) return children;
  return (
    <Tooltip>
      <TooltipTrigger
        render={<span tabIndex={0} />}
        className="cursor-help underline decoration-neutral-400 decoration-dotted underline-offset-4"
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{meaning}</TooltipContent>
    </Tooltip>
  );
}
