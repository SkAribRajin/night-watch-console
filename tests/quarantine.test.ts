import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

it("only lib/eval.ts imports the truth store", () => {
  const importers = ["app", "components", "lib"].flatMap((folder) =>
    readdirSync(join(process.cwd(), folder), { recursive: true, encoding: "utf8" })
      .filter((file) => /\.tsx?$/.test(file))
      .map((file) => `${folder}/${file}`)
      .filter((file) =>
        /["'][^"'\n]*\/truth-store["']/.test(readFileSync(join(process.cwd(), file), "utf8")),
      ),
  );
  expect(importers).toEqual(["lib/eval.ts"]);
});
