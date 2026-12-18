import { NextRequest, NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { requireSession } = vi.hoisted(() => ({ requireSession: vi.fn() }));

vi.mock("@/lib/auth/require-session", () => ({ requireSession }));
vi.mock("@/lib/auth/dataplane-token", () => ({
  dataplaneToken: vi.fn(async () => "user-token"),
}));

import { DATAPLANE_URL } from "@/lib/hindsight-client";
import { GET } from "@/app/api/files/download/route";

// A real storage key: bank segment percent-encoded by key_segment(), dot included.
const KEY = "tenants/public/banks/my%2Ebank/exports/x/a.zip";
const LEGACY_PATH = "/v1/default/files/download/banks/b/exports/x/a.zip";

async function download(
  headers: Record<string, string>,
  query: { key?: string; path?: string } = { key: KEY }
) {
  const fetchMock = vi.fn().mockResolvedValue(new Response("bytes", { headers }));
  vi.stubGlobal("fetch", fetchMock);
  const params = new URLSearchParams();
  if (query.key !== undefined) params.set("key", query.key);
  if (query.path !== undefined) params.set("path", query.path);
  const res = await GET(new NextRequest(`http://localhost/api/files/download?${params}`));
  return { res, fetchMock };
}

describe("GET /api/files/download", () => {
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
    const { res, fetchMock } = await download({});

    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("proxies the storage key to the dataplane, keeping the key's own escapes", async () => {
    const { res, fetchMock } = await download({ "content-type": "application/zip" });
    expect(res.status).toBe(200);
    expect(fetchMock.mock.calls[0][0]).toBe(
      `${DATAPLANE_URL}/v1/default/files/download/tenants/public/banks/my%252Ebank/exports/x/a.zip`
    );
    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      headers: expect.objectContaining({ Authorization: "Bearer user-token" }),
    });
    expect(await res.text()).toBe("bytes");
  });

  it.each(["", "banks/../../v1/default/banks", "banks/./x", "/banks/x", "banks//x"])(
    "refuses a key that could leave the download endpoint: %j",
    async (key) => {
      const { res, fetchMock } = await download({}, { key });
      expect(res.status).toBe(400);
      expect(fetchMock).not.toHaveBeenCalled();
    }
  );

  it("accepts the legacy ?path= download endpoint for older dataplanes", async () => {
    const { res, fetchMock } = await download({}, { path: LEGACY_PATH });
    expect(res.status).toBe(200);
    expect(fetchMock.mock.calls[0][0]).toBe(`${DATAPLANE_URL}${LEGACY_PATH}`);
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="a.zip"');
  });

  it.each([
    "/v1/default/banks/b",
    "/v1/default/files/download/../banks/b",
    "/v1/default/files/download/%2e%2e/banks/b",
    "/v1/default/files/download/banks//x",
  ])("refuses a legacy path outside the download endpoint: %j", async (path) => {
    const { res, fetchMock } = await download({}, { path });
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps the dataplane's filename on a download", async () => {
    const { res } = await download({
      "content-type": "application/zip",
      "content-disposition": 'attachment; filename="b.zip"',
    });
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="b.zip"');
    expect(res.headers.get("content-security-policy")).toContain("sandbox");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("turns an inline file into a download", async () => {
    const { res } = await download({
      "content-type": "text/html",
      "content-disposition": 'inline; filename="x.html"',
    });
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="x.html"');
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("names the download after the key when the dataplane gives no disposition", async () => {
    const { res } = await download({ "content-type": "image/svg+xml" });
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="a.zip"');
  });

  it("keeps the fallback disposition ASCII-safe for a non-ASCII key", async () => {
    const { res } = await download(
      { "content-type": "application/zip" },
      { key: "banks/b/exports/知识库.zip" }
    );
    const disposition = res.headers.get("content-disposition")!;
    expect(disposition).toBe(
      `attachment; filename="___.zip"; filename*=UTF-8''${encodeURIComponent("知识库.zip")}`
    );
    expect(disposition).toMatch(/^[\x20-\x7e]+$/);
  });

  it("replaces a Latin-1 dataplane disposition with an ASCII-safe one", async () => {
    const { res } = await download({
      "content-type": "application/zip",
      // Fetch header values are Latin-1: é is accepted by Response but is not printable ASCII.
      "content-disposition": 'attachment; filename="\u00e9.zip"',
    });
    const disposition = res.headers.get("content-disposition")!;
    expect(disposition).toBe('attachment; filename="a.zip"');
    expect(disposition).toMatch(/^[\x20-\x7e]+$/);
  });
});
