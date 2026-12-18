import { NextRequest, NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { requireSession } = vi.hoisted(() => ({ requireSession: vi.fn() }));

vi.mock("@/lib/auth/require-session", () => ({ requireSession }));
vi.mock("@/lib/hindsight-client", () => ({
  dataplaneBankUrl: (bankId: string, suffix: string) => `http://dataplane/${bankId}${suffix}`,
  getDataplaneHeaders: (token?: string | null) =>
    token ? { Authorization: `Bearer ${token}` } : {},
}));
vi.mock("@/lib/auth/dataplane-token", () => ({
  dataplaneToken: vi.fn(async () => "user-token"),
}));

import { GET } from "@/app/api/pages/search/route";

function search(qs: string): NextRequest {
  return new NextRequest(`http://localhost/api/pages/search?${qs}`);
}

describe("GET /api/pages/search", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    requireSession.mockReset();
    requireSession.mockResolvedValue(null);
    fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ results: [], total: 0 })));
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("refuses a caller with no session before touching the dataplane", async () => {
    requireSession.mockResolvedValueOnce(
      NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    );

    const response = await GET(search("bank_id=b&q=hello"));

    expect(response.status).toBe(401);
    expect(requireSession).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("forwards min_scores and the caller's token to the dataplane", async () => {
    const minScores = JSON.stringify({ semantic: 0.5, keyword: 2 });
    const response = await GET(
      search(`bank_id=bank-a&q=hello&limit=10&min_scores=${encodeURIComponent(minScores)}`)
    );

    expect(response.status).toBe(200);
    const [url, init] = fetchMock.mock.calls[0];
    const parsed = new URL(url);
    expect(parsed.pathname).toBe("/bank-a/pages/search");
    expect(parsed.searchParams.get("q")).toBe("hello");
    expect(parsed.searchParams.get("min_scores")).toBe(minScores);
    expect(init.headers).toEqual({ Authorization: "Bearer user-token" });
  });

  it("omits min_scores when the caller did not set one", async () => {
    await GET(search("bank_id=bank-a&q=hello"));

    const parsed = new URL(fetchMock.mock.calls[0][0]);
    expect(parsed.searchParams.has("min_scores")).toBe(false);
  });

  it("passes the dataplane's min_scores validation error through", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ detail: "Invalid min_scores" }), { status: 400 })
    );

    const response = await GET(
      search(`bank_id=bank-a&q=hello&min_scores=${encodeURIComponent('{"reranker":0.5}')}`)
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ detail: "Invalid min_scores" });
  });
});
