import type { Metadata } from "next";
import { Geist, Noto_Sans_Bengali } from "next/font/google";
import { AiWorker } from "@/components/AiWorker";
import { DecisionNotice } from "@/components/DecisionNotice";
import { TopBar } from "@/components/TopBar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import "./globals.css";

const geist = Geist({ subsets: ["latin"], variable: "--font-sans" });
const notoBengali = Noto_Sans_Bengali({
  subsets: ["bengali", "latin"],
  variable: "--font-noto-bengali",
});

export const metadata: Metadata = {
  title: { default: "Night Watch Console", template: "%s · Night Watch Console" },
  description: "Decide held transactions with evidence and checked AI briefs.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={cn("font-sans", geist.variable, notoBengali.variable)}>
      <body className="min-h-screen antialiased">
        <AiWorker />
        <TooltipProvider delay={100}>
          <TopBar />
          <DecisionNotice />
          <main className="mx-auto max-w-7xl px-4 py-8">{children}</main>
        </TooltipProvider>
      </body>
    </html>
  );
}
