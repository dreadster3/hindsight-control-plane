import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type ListDocumentsArg = { query: Record<string, unknown> };

const { listDocuments, getDocument, deleteDocument } = vi.hoisted(() => ({
  listDocuments: vi.fn<(arg: ListDocumentsArg) => Promise<unknown>>(),
  getDocument: vi.fn<(arg: { path: Record<string, unknown> }) => Promise<unknown>>(),
  deleteDocument: vi.fn<(arg: { path: Record<string, unknown> }) => Promise<unknown>>(),
}));

vi.mock("@/lib/hindsight-client", () => ({
  sdk: { listDocuments, getDocument, deleteDocument },
  lowLevelClientFor: vi.fn(() => ({})),
  dataplaneBankUrl: (bankId: string, suffix: string) => `http://dataplane/${bankId}${suffix}`,
  getDataplaneHeaders: () => ({}),
}));
vi.mock("@/lib/auth/dataplane-token", () => ({
  dataplaneToken: vi.fn(async () => "test-token"),
}));

vi.mock("@/lib/sdk-response", () => ({
  respondWithSdk: vi.fn(() => new Response(null, { status: 200 })),
}));

import { respondWithSdk } from "@/lib/sdk-response";

import { DELETE, GET, PATCH } from "@/app/api/documents/route";

function makeRequest(url: string): NextRequest {
  // The route only reads `request.nextUrl.searchParams`.
  return { nextUrl: new URL(url) } as unknown as NextRequest;
}

describe("GET /api/documents", () => {
  beforeEach(() => {
    listDocuments.mockReset();
    getDocument.mockReset();
    getDocument.mockResolvedValue({ data: {}, error: undefined });
    listDocuments.mockResolvedValue({ data: { items: [], total: 0 }, error: undefined });
  });

  it("forwards the `q` search term to the dataplane (search by document ID)", async () => {
    await GET(makeRequest("http://localhost/api/documents?bank_id=b1&q=my-doc-id&limit=25&offset=0"));

    expect(listDocuments).toHaveBeenCalledTimes(1);
    expect(listDocuments.mock.calls[0][0].query).toMatchObject({ q: "my-doc-id" });
  });

  it("forwards the previous page's `cursor` to the dataplane", async () => {
    await GET(makeRequest("http://localhost/api/documents?bank_id=b1&limit=25&cursor=abc"));

    expect(listDocuments.mock.calls[0][0].query).toMatchObject({
      limit: 25,
      cursor: "abc",
    });
  });

  it("falls back to `offset` paging when no cursor is given", async () => {
    await GET(makeRequest("http://localhost/api/documents?bank_id=b1&limit=25&offset=50"));

    const query = listDocuments.mock.calls[0][0].query;
    expect(query).toMatchObject({ limit: 25, offset: 50 });
    expect(query.cursor).toBeUndefined();
  });

  it("treats an empty `cursor` as absent and keeps offset paging", async () => {
    await GET(makeRequest("http://localhost/api/documents?bank_id=b1&limit=25&offset=50&cursor="));

    const query = listDocuments.mock.calls[0][0].query;
    expect(query.offset).toBe(50);
    expect(query.cursor).toBeUndefined();
  });

  it("returns an older dataplane page without `next_cursor` intact", async () => {
    const oldPage = { items: [{ id: "doc-1" }], total: 1, limit: 25, offset: 0 };
    listDocuments.mockResolvedValueOnce({ data: oldPage, error: undefined });

    const response = await GET(
      makeRequest("http://localhost/api/documents?bank_id=b1&limit=25&offset=0")
    );

    expect(response.status).toBe(200);
    expect(respondWithSdk).toHaveBeenCalledWith(
      { data: oldPage, error: undefined },
      "Failed to fetch documents",
      expect.objectContaining({ request: expect.anything() })
    );
  });

  it("omits `q` when no search term is provided", async () => {
    await GET(makeRequest("http://localhost/api/documents?bank_id=b1&limit=25&offset=0"));

    expect(listDocuments.mock.calls[0][0].query.q).toBeUndefined();
  });

  it("forwards repeated `tags` params and `tags_match` to the dataplane", async () => {
    await GET(
      makeRequest("http://localhost/api/documents?bank_id=b1&tags=alpha&tags=beta&tags_match=all_strict")
    );

    expect(listDocuments.mock.calls[0][0].query).toMatchObject({
      tags: ["alpha", "beta"],
      tags_match: "all_strict",
    });
  });

  it("omits `tags` when none are provided", async () => {
    await GET(makeRequest("http://localhost/api/documents?bank_id=b1"));

    expect(listDocuments.mock.calls[0][0].query.tags).toBeUndefined();
  });

  it("drops `tags_match` when no tags are filtered, so the dataplane default stands", async () => {
    await GET(makeRequest("http://localhost/api/documents?bank_id=b1&tags_match=all_strict"));

    expect(listDocuments.mock.calls[0][0].query.tags_match).toBeUndefined();
  });

  it("rejects an unknown `tags_match` value rather than passing it through", async () => {
    await GET(makeRequest("http://localhost/api/documents?bank_id=b1&tags=alpha&tags_match=bogus"));

    expect(listDocuments.mock.calls[0][0].query).toMatchObject({ tags: ["alpha"] });
    expect(listDocuments.mock.calls[0][0].query.tags_match).toBeUndefined();
  });

  // Regression for #4586: a slash-bearing document id arrives as a query param,
  // so the route never has to reconstruct it from path segments.
  it("fetches a single document when `document_id` is present, slashes intact", async () => {
    await GET(
      makeRequest(
        "http://localhost/api/documents?bank_id=b1&document_id=folder%2Fsub%2Fdoc.pdf"
      )
    );

    expect(listDocuments).not.toHaveBeenCalled();
    expect(getDocument.mock.calls[0][0].path).toMatchObject({
      bank_id: "b1",
      document_id: "folder/sub/doc.pdf",
    });
  });
});

// Regression for #4586: every single-document operation takes the id from the query
// string, so a slash-bearing id survives an ingress that decodes `%2F` back to `/`.
describe("single-document operations on /api/documents", () => {
  const slashId = "folder/sub/doc.pdf";
  const encoded = encodeURIComponent(slashId);

  beforeEach(() => {
    deleteDocument.mockReset();
    deleteDocument.mockResolvedValue({ data: {}, error: undefined });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("DELETE passes the id through to the dataplane intact", async () => {
    await DELETE(makeRequest(`http://localhost/api/documents?bank_id=b1&document_id=${encoded}`));

    expect(deleteDocument.mock.calls[0][0].path).toMatchObject({
      bank_id: "b1",
      document_id: slashId,
    });
  });

  it("PATCH re-encodes the id for the dataplane path", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await PATCH(
      new NextRequest(`http://localhost/api/documents?bank_id=b1&document_id=${encoded}`, {
        method: "PATCH",
        body: JSON.stringify({ tags: ["a"] }),
      })
    );

    expect(fetchMock.mock.calls[0][0]).toBe(`http://dataplane/b1/documents/${encoded}`);
  });

  it("rejects a PATCH with no document_id", async () => {
    const response = await PATCH(makeRequest("http://localhost/api/documents?bank_id=b1"));

    expect(response.status).toBe(400);
  });
});
