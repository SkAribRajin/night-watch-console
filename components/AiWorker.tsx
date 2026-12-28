"use client";

import { useEffect } from "react";
import { startPrefetch } from "@/lib/ai/prefetch";
import { useNightStore } from "@/lib/store";

/** Invisible: keeps the AI reading the loaded night's cases, whichever page is open. */
export function AiWorker() {
  const night = useNightStore((state) => state.night);
  useEffect(() => (night ? startPrefetch(night) : undefined), [night]);
  return null;
}
