import type { Metadata } from "next";
import { EmptyPage } from "@/components/EmptyPage";

export const metadata: Metadata = { title: "Audit" };

export default function AuditPage() {
  return <EmptyPage title="Audit">Every analyst decision will be logged here.</EmptyPage>;
}
