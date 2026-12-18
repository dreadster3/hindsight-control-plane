import { requireSession } from "@/lib/auth/require-session";
import { NextRequest, NextResponse } from "next/server";
import { localizeApiErrorPayload } from "@/lib/i18n/api-errors";
import { dataplaneBankUrl, getDataplaneHeaders } from "@/lib/hindsight-client";
import { dataplaneToken } from "@/lib/auth/dataplane-token";
import { appendTagFilter, readTagFilter } from "@/lib/tag-filter-params";

export async function GET(request: NextRequest) {
  const denied = await requireSession(request);
  if (denied) return denied;

  const token = await dataplaneToken(request);
  try {
    const bankId = request.nextUrl.searchParams.get("bank_id");
    const q = request.nextUrl.searchParams.get("q");
    const limit = request.nextUrl.searchParams.get("limit") ?? "10";
    if (!bankId) {
      return NextResponse.json(
        localizeApiErrorPayload(request, {
          error: "bank_id is required",
          errorKey: "api.errors.validation.bankIdRequired",
        }),
        { status: 400 }
      );
    }
    if (!q || !q.trim()) {
      return NextResponse.json({ results: [], total: 0 }, { status: 200 });
    }
    const query = new URLSearchParams({ q, limit });
    appendTagFilter(query, readTagFilter(request.nextUrl.searchParams));
    const minScores = request.nextUrl.searchParams.get("min_scores");
    if (minScores?.trim()) query.set("min_scores", minScores);
    const path = `/pages/search?${query}`;
    const response = await fetch(dataplaneBankUrl(bankId, path), {
      headers: getDataplaneHeaders(token),
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({ detail: response.statusText }));
      return NextResponse.json(error, { status: response.status });
    }
    return NextResponse.json(await response.json(), { status: 200 });
  } catch (error) {
    console.error("Failed to search pages:", error);
    return NextResponse.json(
      localizeApiErrorPayload(request, {
        error: "Failed to search pages",
        errorKey: "api.errors.pages.search",
      }),
      { status: 500 }
    );
  }
}
