import type { Metadata } from "next";
import { Suspense } from "react";
import { NetworkView } from "@/components/NetworkView";

export const metadata: Metadata = { title: "Network" };

export default function NetworkPage() {
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">Network</h1>
      <Suspense>
        <NetworkView />
      </Suspense>
    </>
  );
}
