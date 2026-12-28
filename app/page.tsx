import { NightLoader } from "@/components/NightLoader";

export default function HomePage() {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Night Watch Console</h1>
      <p className="mt-2 mb-6 text-muted-foreground">
        Load a night of events to review its held transactions.
      </p>
      <NightLoader />
    </>
  );
}
