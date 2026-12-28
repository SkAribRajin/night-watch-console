import type { Metadata } from "next";
import { CaseView } from "@/components/CaseView";

type Props = PageProps<"/case/[id]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: decodeURIComponent((await params).id) };
}

export default async function CasePage({ params }: Props) {
  return <CaseView caseId={decodeURIComponent((await params).id)} />;
}
