import type { Metadata } from "next";
import { AuditView } from "@/components/AuditView";

export const metadata: Metadata = { title: "Audit" };

export default function AuditPage() {
  return (
    <section>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">Audit</h1>
      <AuditView />
    </section>
  );
}
