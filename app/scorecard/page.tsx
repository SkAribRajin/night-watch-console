import type { Metadata } from "next";
import { EmptyPage } from "@/components/EmptyPage";

export const metadata: Metadata = { title: "Scorecard" };

export default function ScorecardPage() {
  return <EmptyPage title="Scorecard">The measured accuracy of the AI will be shown here.</EmptyPage>;
}
