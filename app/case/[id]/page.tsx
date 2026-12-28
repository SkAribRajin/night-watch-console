import type { Metadata } from "next";
import { EmptyPage } from "@/components/EmptyPage";

export const metadata: Metadata = { title: "Case" };

export default async function CasePage({ params }: PageProps<"/case/[id]">) {
  const { id } = await params;
  return (
    <EmptyPage title={`Case ${decodeURIComponent(id)}`}>
      The evidence, AI brief and decision for this case will be shown here.
    </EmptyPage>
  );
}
