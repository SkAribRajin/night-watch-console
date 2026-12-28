import type { Metadata } from "next";
import { EmptyPage } from "@/components/EmptyPage";

export const metadata: Metadata = { title: "Network" };

export default function NetworkPage() {
  return <EmptyPage title="Network">Money flows and linked cases will be drawn here.</EmptyPage>;
}
