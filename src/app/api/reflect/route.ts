import { readJsonBody } from "@/lib/body-limit";
import { requireSession } from "@/lib/auth/require-session";
import { NextRequest } from "next/server";
import { sdk, lowLevelClientFor } from "@/lib/hindsight-client";
import { dataplaneToken } from "@/lib/auth/dataplane-token";
import { respondWithSdk } from "@/lib/sdk-response";

export async function POST(request: NextRequest) {
  const denied = await requireSession(request);
  if (denied) return denied;

  const token = await dataplaneToken(request);
  const parsedBody = await readJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;
  const bankId = body.bank_id || body.agent_id || "default";
  const {
    query,
    budget,
    thinking_budget,
    include_facts,
    include_tool_calls,
    tags,
    tags_match,
    tag_groups,
    apply_all_directives,
    max_tokens,
    fact_types,
    exclude_mental_models,
    exclude_mental_model_ids,
    response_schema,
    reflect_search_observations_max_tokens,
    reflect_search_observations_include_entities,
    abstain,
    reflect_search_mental_models_max_tokens,
  } = body;

  const requestBody: any = {
    query,
    budget: budget || (thinking_budget ? "mid" : "low"),
    tags,
    tags_match,
    tag_groups,
    apply_all_directives: apply_all_directives || undefined,
    max_tokens: max_tokens || undefined,
    fact_types: fact_types || undefined,
    exclude_mental_models: exclude_mental_models || undefined,
    exclude_mental_model_ids: exclude_mental_model_ids || undefined,
    response_schema: response_schema || undefined,
    reflect_search_observations_max_tokens: reflect_search_observations_max_tokens || undefined,
    reflect_search_observations_include_entities:
      reflect_search_observations_include_entities ?? undefined,
    abstain: abstain || undefined,
    reflect_search_mental_models_max_tokens: reflect_search_mental_models_max_tokens || undefined,
  };

  // Add include options if specified
  const includeOptions: any = {};
  if (include_facts) {
    includeOptions.facts = {};
  }
  if (include_tool_calls) {
    includeOptions.tool_calls = {};
  }
  if (Object.keys(includeOptions).length > 0) {
    requestBody.include = includeOptions;
  }

  const response = await sdk.reflect({
    client: lowLevelClientFor(token),
    path: { bank_id: bankId },
    body: requestBody,
  });
  return respondWithSdk(response, "Failed to reflect", { request });
}
