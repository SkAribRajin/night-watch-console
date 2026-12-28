import type { z } from "zod";

/** Far more than any real case needs. The routes are public, so they refuse anything bigger. */
const MAX_CHARACTERS = 60_000;

/** Reads and checks a request body. Returns null when it is not what the route expects. */
export async function readBody<T>(request: Request, schema: z.ZodType<T>): Promise<T | null> {
  try {
    const text = await request.text();
    if (text.length > MAX_CHARACTERS) return null;
    return schema.safeParse(JSON.parse(text)).data ?? null;
  } catch {
    return null;
  }
}

export function badRequest(): Response {
  return Response.json(
    { ok: false, kind: "failed", error: "The request was not understood" },
    { status: 400 },
  );
}
