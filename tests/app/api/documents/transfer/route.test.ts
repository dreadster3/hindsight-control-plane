import { NextRequest, NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { requireSession } = vi.hoisted(() => ({ requireSession: vi.fn() }));

vi.mock("@/lib/auth/require-session", () => ({ requireSession }));
vi.mock("@/lib/auth/dataplane-token", () => ({
  dataplaneToken: vi.fn(async () => "user-token"),
}));

import { DATAPLANE_URL } from "@/lib/hindsight-client";
import { GET } from "@/app/api/documents/transfer/route";

const KEY = "tenants/public/banks/b/exports/x/transfer.zip";
const PRESIGNED_URL = `https://bucket.s3.amazonaws.com/${KEY}?X-Amz-Signature=abc`;
const ARCHIVE = "zip-bytes";

/** The dataplane's three answers: submit the export, report it done, serve the archive. */
function stubDataplane(
  options: { disposition?: string; resultMetadata?: Record<string, unknown> } = {}
) {
  const {
    disposition,
    resultMetadata = { storage_key: KEY, download_url: PRESIGNED_URL },
  } = options;
  const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
    if (url.endsWith("/transfer/export")) {
      return Response.json({ operation_id: "op-1" });
    }
    if (url.endsWith("/operations/op-1")) {
      return Response.json({
        status: "completed",
        result_metadata: resultMetadata,
      });
    }
    return new Response(ARCHIVE, {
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
  beforeEach(() => {
    requireSession.mockReset();
    requireSession.mockResolvedValue(null);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("refuses a caller with no session before touching the dataplane", async () => {
    requireSession.mockResolvedValueOnce(
      NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    );
    const fetchMock = stubDataplane();

    const response = await GET(exportRequest("bank-a"));

    expect(response.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // With S3/GCS/Azure file storage the operation's download_url is a presigned
  // object-store URL, not a dataplane path (#7400).
  it("downloads through the dataplane by storage key on object storage", async () => {
    const fetchMock = stubDataplane();

    const response = await GET(exportRequest("b"));

    expect(response.status).toBe(200);
    expect(await response.text()).toBe(ARCHIVE);
    expect(fetchMock.mock.calls.at(-1)?.[0]).toBe(
      `${DATAPLANE_URL}/v1/default/files/download/${KEY}`
    );
    for (const [, init] of fetchMock.mock.calls) {
      expect(init?.headers).toMatchObject({
        Authorization: "Bearer user-token",
      });
    }
  });

  // Older dataplanes only report a dataplane path in download_url.
  it("falls back to the legacy download_url path when storage_key is absent", async () => {
    const legacyPath = "/v1/default/files/download/banks/b/exports/x/transfer.zip";
    const fetchMock = stubDataplane({ resultMetadata: { download_url: legacyPath } });

    const response = await GET(exportRequest("b"));

    expect(response.status).toBe(200);
    expect(await response.text()).toBe(ARCHIVE);
    expect(fetchMock.mock.calls.at(-1)?.[0]).toBe(`${DATAPLANE_URL}${legacyPath}`);
  });

  it.each([
    "/v1/default/banks/b",
    "/v1/default/files/download/../banks/b",
    "https://evil.example/v1/default/files/download/x.zip",
  ])("refuses a legacy download_url outside the download endpoint: %s", async (downloadUrl) => {
    const fetchMock = stubDataplane({ resultMetadata: { download_url: downloadUrl } });

    const response = await GET(exportRequest("b"));

    expect(response.status).toBe(500);
    expect(fetchMock).toHaveBeenCalledTimes(2);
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
    stubDataplane({ disposition: 'attachment; filename="export.zip"' });

    const response = await GET(exportRequest("bank-a"));

    expect(response.headers.get("content-disposition")).toBe('attachment; filename="export.zip"');
  });
});
