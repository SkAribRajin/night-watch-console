import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { NAV_LINKS, SCORECARD_LINK } from "@/lib/nav";

describe("top bar", () => {
  it.each([...NAV_LINKS, SCORECARD_LINK])("$label has a page at $href", ({ href }) => {
    expect(existsSync(join(process.cwd(), "app", href, "page.tsx"))).toBe(true);
  });
});
