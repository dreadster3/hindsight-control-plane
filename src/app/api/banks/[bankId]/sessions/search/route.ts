import { NextRequest } from "next/server";
import { requireSession } from "@/lib/auth/require-session";
import { dataplaneToken } from "@/lib/auth/dataplane-token";
import { proxySessionRequest } from "@/lib/sessions-proxy";

type Params = { params: Promise<{ bankId: string }> };

export async function GET(request: NextRequest, { params }: Params) {
  const denied = await requireSession(request);
  if (denied) return denied;

  const token = await dataplaneToken(request);
  const { bankId } = await params;
  return proxySessionRequest(request, token, bankId, "/sessions/search", "GET", "search");
}
