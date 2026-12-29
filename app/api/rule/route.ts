import { z } from "zod";
import { callJSON } from "@/lib/ai/client";
import { RULE_PROMPT } from "@/lib/ai/prompts";
import { badRequest, readBody } from "@/lib/ai/route";
import { checkTranslation, compiledRuleSchema, ruleInputSchema } from "@/lib/rules";

export const maxDuration = 30;

const bodySchema = z.strictObject({
  input: ruleInputSchema,
  /** True when an earlier translation was wrong: then the strongest model goes first. */
  careful: z.boolean().optional(),
});

export async function POST(request: Request) {
  const body = await readBody(request, bodySchema);
  if (!body) return badRequest();

  // A translation that does not match the text counts as invalid, so the next model is asked.
  const schema = compiledRuleSchema.superRefine((compiled, context) => {
    for (const message of checkTranslation(body.input.rule, compiled)) {
      context.addIssue({ code: "custom", message });
    }
  });
  const user = JSON.stringify(body.input);
  return Response.json(
    await callJSON("rule", RULE_PROMPT, user, schema, "low", body.careful ? "all" : "light"),
  );
}
