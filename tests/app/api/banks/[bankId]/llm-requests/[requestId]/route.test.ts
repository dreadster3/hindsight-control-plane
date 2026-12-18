import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/hindsight-client", () => ({
  dataplaneBankUrl: (bankId: string, suffix: string) => `http://dataplane/banks/${bankId}${suffix}`,
  getDataplaneHeaders: () => ({ authorization: "Bearer test-token" }),
}));
vi.mock("@/lib/auth/dataplane-token", () => ({
  dataplaneToken: vi.fn(async () => "test-token"),
}));

import { GET } from "@/app/api/banks/[bankId]/llm-requests/[requestId]/route";

function makeRequest(bankId = "bank-a", requestId = "req-1"): NextRequest {
  return {
    nextUrl: new URL(`http://localhost/api/banks/${bankId}/llm-requests/${requestId}`),
    cookies: { get: () => undefined },
    headers: new Headers(),
  } as unknown as NextRequest;
}

function makeParams(bankId = "bank-a", requestId = "req-1") {
  return { params: Promise.resolve({ bankId, requestId }) };
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn().mockResolvedValue(Response.json({ id: "req-1" }));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("GET /api/banks/[bankId]/llm-requests/[requestId]", () => {
  it("checks the session before calling the dataplane", async () => {
    vi.stubEnv("HINDSIGHT_CP_ACCESS_KEY", "secret");

    const response = await GET(makeRequest(), makeParams());

    expect(response.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fetches the request from the dataplane with the id encoded in the path", async () => {
    const requestId = "req/with space";
    fetchMock.mockResolvedValueOnce(Response.json({ id: requestId, input: { full: true } }));

    const response = await GET(makeRequest("bank-a", "ignored"), makeParams("bank-a", requestId));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ id: requestId, input: { full: true } });
    expect(fetchMock.mock.calls[0][0]).toBe(
      `http://dataplane/banks/bank-a/llm-requests/${encodeURIComponent(requestId)}`
    );
    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      method: "GET",
      headers: { authorization: "Bearer test-token" },
    });
  });

  it("passes through the dataplane status without a details passthrough on error", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ detail: "LLM request not found" }, { status: 404 })
    );

    const response = await GET(makeRequest(), makeParams());

    expect(response.status).toBe(404);
    const body = await response.json();
    expect(body).toEqual({ error: "Failed to get LLM request" });
  });

  it("returns 500 when the dataplane call fails", async () => {
    fetchMock.mockRejectedValueOnce(new Error("ECONNREFUSED"));
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await GET(makeRequest(), makeParams());

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Failed to get LLM request" });
    errorLog.mockRestore();
  });
});
