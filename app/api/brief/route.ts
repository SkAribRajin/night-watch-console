import { callJSON } from "@/lib/ai/client";
import { briefInputSchema } from "@/lib/ai/input";
import { BRIEF_PROMPT } from "@/lib/ai/prompts";
import { badRequest, readBody } from "@/lib/ai/route";
import { briefSchema } from "@/lib/types";

export const maxDuration = 30;

export async function POST(request: Request) {
  const input = await readBody(request, briefInputSchema);
  if (!input) return badRequest();
  return Response.json(
    await callJSON("brief", BRIEF_PROMPT, JSON.stringify(input), briefSchema, "medium"),
  );
}
