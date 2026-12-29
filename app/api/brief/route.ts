import { callJSON } from "@/lib/ai/client";
import { briefRequestSchema } from "@/lib/ai/input";
import { BRIEF_PROMPT, CORRECTIONS_PROMPT, REVIEW_PROMPT } from "@/lib/ai/prompts";
import { badRequest, readBody } from "@/lib/ai/route";
import { briefSchema } from "@/lib/types";

export const maxDuration = 30;

export async function POST(request: Request) {
  const body = await readBody(request, briefRequestSchema);
  if (!body) return badRequest();
  const { input, review, any_model } = body;
  const system = [
    BRIEF_PROMPT,
    ...(input.analyst_corrections ? [CORRECTIONS_PROMPT] : []),
    ...(review ? [REVIEW_PROMPT] : []),
  ].join("\n\n");
  const user = JSON.stringify(review ? { ...input, review } : input);
  const models = any_model ? "all" : "strong";
  return Response.json(await callJSON("brief", system, user, briefSchema, "medium", models));
}
