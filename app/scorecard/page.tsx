import type { Metadata } from "next";
import { connection } from "next/server";
import { ScorecardView } from "@/components/ScorecardView";
import { readPrices } from "@/lib/eval";

export const metadata: Metadata = { title: "Scorecard" };

export default async function ScorecardPage() {
  await connection(); // prices are read when the page is opened, not when the app is built
  const { AI_COST_INPUT_PER_1M, AI_COST_OUTPUT_PER_1M } = process.env;
  return (
    <section>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">Scorecard</h1>
      <ScorecardView prices={readPrices(AI_COST_INPUT_PER_1M, AI_COST_OUTPUT_PER_1M)} />
    </section>
  );
}
