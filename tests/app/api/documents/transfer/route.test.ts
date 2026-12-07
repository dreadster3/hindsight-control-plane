import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/hindsight-client", () => ({
  DATAPLANE_URL: "http://dataplane",
  dataplaneBankUrl: (bankId: string, suffix: string) => `http://dataplane/banks/${bankId}${suffix}`,
  getDataplaneHeaders: () => ({}),
}));
vi.mock("@/lib/auth/dataplane-token", () => ({
  dataplaneToken: vi.fn(async () => "test-token"),
}));

import { GET } from "@/app/api/documents/transfer/route";

const ZIP = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);

/** The dataplane's three answers: submit the export, report it done, serve the archive. */
function stubDataplane(disposition?: string) {
  const fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith("/transfer/export")) {
      return Response.json({ operation_id: "op-1" });
    }
    if (url.endsWith("/operations/op-1")) {
      return Response.json({
        status: "completed",
        result_metadata: { download_url: "/v1/default/files/download/export.zip" },
      });
    }
    return new Response(ZIP, {
      headers: disposition ? { "content-disposition": disposition } : {},
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function exportRequest(bankId: string): NextRequest {
  return {
    nextUrl: new URL(`http://localhost/api/documents/transfer?bank_id=${encodeURIComponent(bankId)}`),
  } as unknown as NextRequest;
}

describe("GET /api/documents/transfer", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // A bank id outside Latin-1 cannot go in a header as-is: the header throws on encode
  // and the export answered 500 instead of downloading (upstream #6668).
  it("downloads a non-ASCII bank's archive under an RFC 5987 filename*", async () => {
    stubDataplane();
    const bankId = "知识库-α";
    const name = `${bankId}-documents.zip`;

    const response = await GET(exportRequest(bankId));

    expect(response.status).toBe(200);
    const disposition = response.headers.get("content-disposition");
    expect(disposition).toBe(
      `attachment; filename="___-_-documents.zip"; filename*=UTF-8''${encodeURIComponent(name)}`
    );
    // Every byte of the header must be header-safe ASCII.
    expect(disposition).toMatch(/^[\x20-\x7e]+$/);
  });

  // encodeURIComponent leaves ' ( ) * raw, and those are not RFC 5987 attr-chars.
  it("percent-encodes the characters filename* needs beyond encodeURIComponent", async () => {
    stubDataplane();

    const response = await GET(exportRequest("bank'()*-1"));

    expect(response.headers.get("content-disposition")).toBe(
      "attachment; filename=\"bank____-1-documents.zip\"; filename*=UTF-8''bank%27%28%29%2A-1-documents.zip"
    );
  });

  it("keeps the dataplane's own content-disposition when it sends one", async () => {
    stubDataplane("attachment; filename=\"export.zip\"");

    const response = await GET(exportRequest("bank-a"));

    expect(response.headers.get("content-disposition")).toBe('attachment; filename="export.zip"');
  });
});
