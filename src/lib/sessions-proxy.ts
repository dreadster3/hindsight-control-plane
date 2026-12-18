import { NextRequest, NextResponse } from "next/server";
import { localizeApiErrorPayload, type RequestLike } from "@/lib/i18n/api-errors";
import { dataplaneBankUrl, getDataplaneHeaders } from "@/lib/hindsight-client";
import { dataplaneToken } from "@/lib/auth/dataplane-token";
import { requireSession } from "@/lib/auth/require-session";
import { readJsonBody } from "@/lib/body-limit";

type SessionProxyErrorKey = "list" | "get" | "search" | "update";

const SESSION_PROXY_FALLBACK: Record<SessionProxyErrorKey, string> = {
  list: "Failed to list sessions",
  get: "Failed to get session",
  search: "Failed to search sessions",
  update: "Failed to update session",
};

/**
 * Forwards one sessions request to the dataplane. The session routes differ
 * only in path, method and error message, so they share this instead of each
 * repeating the audit-logs route's body.
 */
export async function proxySessionRequest(
  request: NextRequest,
  token: string | null | undefined,
  bankId: string,
  suffix: string,
  method: "GET" | "PATCH",
  errorKey: SessionProxyErrorKey
): Promise<NextResponse> {
  // Routes gate the session first and pass its dataplane token; keep a direct
  // call to this helper gated as well.
  if (token === undefined) {
    const denied = await requireSession(request);
    if (denied) return denied;
    token = await dataplaneToken(request);
  }
  const fallback = SESSION_PROXY_FALLBACK[errorKey];
  const errorKeyName = `api.errors.sessions.${errorKey}`;
  try {
    let body: string | undefined;
    if (method === "PATCH") {
      const parsed = await readJsonBody(request);
      if (!parsed.ok) return parsed.response;
      body = JSON.stringify(parsed.body);
    }

    const query = new URL(request.url).searchParams.toString();
    const response = await fetch(dataplaneBankUrl(bankId, `${suffix}${query ? `?${query}` : ""}`), {
      method,
      headers: getDataplaneHeaders(
        token,
        method === "PATCH" ? { "Content-Type": "application/json" } : undefined
      ),
      body,
    });

    const text = await response.text();
    let data: any = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }
    if (!response.ok) {
      return sessionErrorResponse(request, response.status, data, fallback, errorKeyName);
    }
    return NextResponse.json(data, { status: 200 });
  } catch (error) {
    console.error(`Error proxying session request (${errorKey}):`, error);
    return NextResponse.json(
      localizeApiErrorPayload(request, { error: fallback, errorKey: errorKeyName }),
      { status: 500 }
    );
  }
}

/**
 * Upstream failures follow the same shape as `respondWithSdk`: the localized
 * message plus the upstream detail only for 4xx (never for 5xx), and the
 * upstream echo reduced to its status.
 */
function sessionErrorResponse(
  request: RequestLike,
  upstreamStatus: number,
  upstreamBody: unknown,
  fallback: string,
  errorKey: string
): NextResponse {
  const exposeDetails = upstreamStatus >= 400 && upstreamStatus < 500;
  const upstreamDetail =
    upstreamBody && typeof upstreamBody === "object"
      ? (((upstreamBody as { detail?: unknown }).detail ?? null) as unknown)
      : null;
  const details = exposeDetails ? upstreamDetail : null;
  console.error("Failed to proxy session request:", {
    upstreamStatus,
    upstreamError: upstreamDetail,
  });
  const localized = localizeApiErrorPayload(request, { error: fallback, errorKey });
  return NextResponse.json(
    { ...localized, details, upstream: { status: upstreamStatus } },
    { status: upstreamStatus }
  );
}
