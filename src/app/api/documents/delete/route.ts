import { readJsonBody } from "@/lib/body-limit";
import { requireSession } from "@/lib/auth/require-session";
import { NextRequest, NextResponse } from "next/server";
import { localizeApiErrorPayload, missingQueryParam } from "@/lib/i18n/api-errors";
import { dataplaneBankUrl, getDataplaneHeaders } from "@/lib/hindsight-client";
import { dataplaneToken } from "@/lib/auth/dataplane-token";

// Bulk document delete: the body (document_ids / id_prefix / tags / tags_match / metadata /
// dry_run) is forwarded unchanged, so a new selector field needs no change here.
export async function POST(request: NextRequest) {
  const denied = await requireSession(request);
  if (denied) return denied;

  const token = await dataplaneToken(request);
  try {
    const bankId = request.nextUrl.searchParams.get("bank_id");
    if (!bankId) return missingQueryParam(request, "bank_id");

    const parsedBody = await readJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;

    const response = await fetch(dataplaneBankUrl(bankId, "/documents/delete"), {
      method: "POST",
      headers: getDataplaneHeaders(token, { "Content-Type": "application/json" }),
      body: JSON.stringify(parsedBody.body),
    });

    if (!response.ok) {
      console.error("Failed to delete documents:", { upstreamStatus: response.status });
      return NextResponse.json(
        localizeApiErrorPayload(request, {
          error: "Failed to delete documents",
          errorKey: "api.errors.documents.delete",
        }),
        { status: response.status }
      );
    }

    return NextResponse.json(await response.json(), { status: response.status });
  } catch (error) {
    console.error("Error deleting documents:", error);
    return NextResponse.json(
      localizeApiErrorPayload(request, {
        error: "Failed to delete documents",
        errorKey: "api.errors.documents.delete",
      }),
      { status: 500 }
    );
  }
}
