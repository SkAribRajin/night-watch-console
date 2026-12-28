import type { Metadata } from "next";
import { EmptyPage } from "@/components/EmptyPage";

export const metadata: Metadata = { title: "Queue" };

export default function QueuePage() {
  return <EmptyPage title="Queue">Held transactions waiting for a decision will be listed here.</EmptyPage>;
}
