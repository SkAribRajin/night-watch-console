import type { Metadata } from "next";
import { EmptyPage } from "@/components/EmptyPage";

export const metadata: Metadata = { title: "Rule lab" };

export default function RulesPage() {
  return <EmptyPage title="Rule lab">Rules written in English will be translated and tested here.</EmptyPage>;
}
