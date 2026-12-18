import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/hindsight-client", () => ({
  dataplaneBankUrl: (bankId: string, suffix: string) =>
    `http://dataplane/v1/default/banks/${encodeURIComponent(bankId)}${suffix}`,
  getDataplaneHeaders: (
    token: string | null | undefined,
    extra: Record<string, string> = {}
  ) => ({
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...extra,
  }),
}));
vi.mock("@/lib/auth/dataplane-token", () => ({
  dataplaneToken: vi.fn(async () => "test-token"),
}));

import { POST } from "@/app/api/documents/delete/route";

function postRequest(body: unknown, bankId = "b1"): NextRequest {
  return new NextRequest(
    `http://localhost/api/documents/delete?bank_id=${encodeURIComponent(bankId)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }
  );
}

function chunkedOversizeRequest(): NextRequest {
  const chunk = new Uint8Array(1024 * 1024).fill(0x78);
  let sent = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent === 11) {
        controller.close();
        return;
      }
      sent += 1;
      controller.enqueue(chunk);
    },
  });
  const init = {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: stream,
    duplex: "half",
  } as unknown as ConstructorParameters<typeof NextRequest>[1];
  return new NextRequest("http://localhost/api/documents/delete?bank_id=b1", init);
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn().mockResolvedValue(
    Response.json({
      dry_run: false,
      counts: null,
      operation_id: "op-1",
    })
  );
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("POST /api/documents/delete", () => {
  it("checks the session before calling the dataplane", async () => {
    vi.stubEnv("HINDSIGHT_CP_ACCESS_KEY", "secret");

    const response = await POST(postRequest({ document_ids: ["d1"] }));

    expect(response.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a request with no bank_id before reading or forwarding", async () => {
    const request = new NextRequest("http://localhost/api/documents/delete", {
      method: "POST",
      body: JSON.stringify({ document_ids: ["d1"] }),
    });

    const response = await POST(request);

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("forwards the selector body and auth headers to the dataplane", async () => {
    const body = {
      id_prefix: "git:",
      tags: ["a", "b"],
      tags_match: "all_strict",
      metadata: { source: "git-diff" },
      dry_run: true,
    };

    const response = await POST(postRequest(body, "bank/a"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      dry_run: false,
      counts: null,
      operation_id: "op-1",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(
      "http://dataplane/v1/default/banks/bank%2Fa/documents/delete"
    );
    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      method: "POST",
      headers: {
        authorization: "Bearer test-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
  });

  it("caps a chunked request body at 10 MB before calling the dataplane", async () => {
    const response = await POST(chunkedOversizeRequest());

    expect(response.status).toBe(413);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("echoes only the upstream status on dataplane errors", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    fetchMock.mockResolvedValueOnce(
      Response.json(
        { detail: "Select documents by document_ids", error: "upstream secret" },
        { status: 422 }
      )
    );

    const response = await POST(postRequest({ document_ids: ["d1"] }));

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: "Failed to delete document" });
    errorLog.mockRestore();
  });
});
