import { z } from "zod";
import { callJSON } from "@/lib/ai/client";
import { keepRealPhrases } from "@/lib/ai/input";
import { MEMO_PROMPT } from "@/lib/ai/prompts";
import { badRequest, readBody } from "@/lib/ai/route";
import { memoReadingSchema } from "@/lib/types";

export const maxDuration = 30;

const bodySchema = z.strictObject({ memo: z.string().trim().min(1).max(1000) });

export async function POST(request: Request) {
  const body = await readBody(request, bodySchema);
  if (!body) return badRequest();

  const user = JSON.stringify({ memo: body.memo });
  const result = await callJSON("memo", MEMO_PROMPT, user, memoReadingSchema, "low", "light");
  return Response.json(
    result.ok ? { ...result, data: keepRealPhrases(body.memo, result.data) } : result,
  );
}
