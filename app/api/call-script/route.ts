import { callJSON } from "@/lib/ai/client";
import { CALL_SCRIPT_PROMPT } from "@/lib/ai/prompts";
import { badRequest, readBody } from "@/lib/ai/route";
import { callScriptInputSchema, callScriptSchema } from "@/lib/call-script";

export const maxDuration = 30;

export async function POST(request: Request) {
  const input = await readBody(request, callScriptInputSchema);
  if (!input) return badRequest();
  const user = JSON.stringify(input);
  return Response.json(
    await callJSON("call-script", CALL_SCRIPT_PROMPT, user, callScriptSchema, "low", "all"),
  );
}
