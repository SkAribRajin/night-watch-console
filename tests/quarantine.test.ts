import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const importersOf = (module: string) =>
  ["app", "components", "lib"].flatMap((folder) =>
    readdirSync(join(process.cwd(), folder), { recursive: true, encoding: "utf8" })
      .filter((file) => /\.tsx?$/.test(file))
      .map((file) => `${folder}/${file}`)
      .filter((file) =>
        new RegExp(`["'][^"'\\n]*/${module}["']`).test(readFileSync(join(process.cwd(), file), "utf8")),
      ),
  );

it("only lib/eval.ts imports the truth store", () => {
  expect(importersOf("truth-store")).toEqual(["lib/eval.ts"]);
});

it("only the loader and the scorecard use lib/eval.ts", () => {
  expect(importersOf("eval").sort()).toEqual([
    "app/scorecard/page.tsx", "components/NightLoader.tsx", "components/ScorecardView.tsx",
  ]);
});
