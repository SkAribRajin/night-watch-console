import { callJSON } from "@/lib/ai/client";
import { CHAIN_STORY_PROMPT } from "@/lib/ai/prompts";
import { badRequest, readBody } from "@/lib/ai/route";
import { chainInputSchema, chainStorySchema } from "@/lib/chain-story";

export const maxDuration = 30;

export async function POST(request: Request) {
  const input = await readBody(request, chainInputSchema);
  if (!input) return badRequest();
  const user = JSON.stringify(input);
  return Response.json(
    await callJSON("chain-story", CHAIN_STORY_PROMPT, user, chainStorySchema, "low", "all"),
  );
}
