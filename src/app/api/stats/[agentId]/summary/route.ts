import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/require-session";
import { dataplaneToken } from "@/lib/auth/dataplane-token";
import { localizeApiErrorPayload, type RequestLike } from "@/lib/i18n/api-errors";
import { dataplaneBankUrl, getDataplaneHeaders } from "@/lib/hindsight-client";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ agentId: string }> }
) {
  const denied = await requireSession(request);
  if (denied) return denied;

  const token = await dataplaneToken(request);
  try {
    const { agentId } = await params;
    const search = new URLSearchParams();
    for (const key of ["start_date", "end_date"]) {
      const value = request.nextUrl.searchParams.get(key);
      if (value) search.set(key, value);
    }
    const upstream = await fetch(dataplaneBankUrl(agentId, `/stats/summary?${search}`), {
      headers: getDataplaneHeaders(token),
    });
    const text = await upstream.text();
    let body: unknown = null;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = null;
      }
    }
    if (!upstream.ok) {
      return summaryErrorResponse(request, upstream.status, body);
    }
    return NextResponse.json(body, { status: upstream.status });
  } catch (error) {
    console.error("Error fetching stats summary:", error);
    return NextResponse.json(
      localizeApiErrorPayload(request, {
        error: "Failed to fetch stats summary",
        errorKey: "api.errors.stats.summary",
      }),
      { status: 500 }
    );
  }
}

/**
 * Upstream failures keep the same shape as `respondWithSdk`: localized message,
 * upstream detail only for 4xx (never 5xx), and the upstream echo reduced to status.
 */
function summaryErrorResponse(
  request: RequestLike,
  upstreamStatus: number,
  upstreamBody: unknown
): NextResponse {
  const exposeDetails = upstreamStatus >= 400 && upstreamStatus < 500;
  const upstreamDetail =
    upstreamBody && typeof upstreamBody === "object"
      ? (((upstreamBody as { detail?: unknown }).detail ?? null) as unknown)
      : null;
  const details = exposeDetails ? upstreamDetail : null;
  console.error("Failed to fetch stats summary:", {
    upstreamStatus,
    upstreamError: upstreamDetail,
  });
  const localized = localizeApiErrorPayload(request, {
    error: "Failed to fetch stats summary",
    errorKey: "api.errors.stats.summary",
  });
  return NextResponse.json(
    { ...localized, details, upstream: { status: upstreamStatus } },
    { status: upstreamStatus }
  );
}
