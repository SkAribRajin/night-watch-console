import type { Metadata } from "next";
import { QueueView } from "@/components/QueueView";

export const metadata: Metadata = { title: "Queue" };

export default function QueuePage() {
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">Queue</h1>
      <QueueView />
    </>
  );
}
