import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { NAV_LINKS } from "@/lib/nav";

describe("top bar", () => {
  it.each(NAV_LINKS)("$label has a page at $href", ({ href }) => {
    expect(existsSync(join(process.cwd(), "app", href, "page.tsx"))).toBe(true);
  });
});
