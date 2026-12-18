// @vitest-environment jsdom
/** The knowledge bank operations calls: the paths and methods through the proxy. */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({ toast: { warning: vi.fn(), error: vi.fn(), success: vi.fn() } }));

const { client } = await import("@/lib/api");

const ok = () =>
  new Response(JSON.stringify({ bank_id: "a b", total: 0, operations: [] }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });

afterEach(() => vi.restoreAllMocks());

describe("knowledge bank operations client", () => {
  it("lists, gets, cancels, retries and deletes under /api/knowledge-banks/{bank}/operations", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => ok());

    await client.listKnowledgeBankOperations("a b", {
      status: "failed",
      type: "knowledge_ingest",
      limit: 10,
      offset: 20,
      excludeParents: true,
    });
    await client.getKnowledgeBankOperation("a b", "op 1", { includePayload: true });
    await client.cancelKnowledgeBankOperation("a b", "op 1");
    await client.retryKnowledgeBankOperation("a b", "op 1");
    await client.deleteKnowledgeBankOperation("a b", "op 1");

    const calls = fetchSpy.mock.calls.map(([url, init]) => ({
      url: String(url),
      method: init?.method ?? "GET",
    }));
    expect(calls).toEqual([
      {
        url:
          "/api/knowledge-banks/a%20b/operations?status=failed&type=knowledge_ingest&limit=10&offset=20&exclude_parents=true",
        method: "GET",
      },
      {
        url: "/api/knowledge-banks/a%20b/operations/op%201?include_payload=true",
        method: "GET",
      },
      { url: "/api/knowledge-banks/a%20b/operations/op%201", method: "DELETE" },
      { url: "/api/knowledge-banks/a%20b/operations/op%201/retry", method: "POST" },
      { url: "/api/knowledge-banks/a%20b/operations/op%201/delete", method: "DELETE" },
    ]);
  });
});
