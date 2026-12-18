// @vitest-environment jsdom
/**
 * #7107: while the open operation is pending or processing, the details dialog re-reads it,
 * so an operation that finishes while the dialog is open stops saying Processing. It must
 * work even when the list row is stale or absent (batch parents are hidden from it).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock("@/lib/bank-context", () => ({
  useBank: () => ({ currentBank: "bank-a" }),
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const details = (status: string, updated: string) => ({
  operation_id: "op-1",
  status,
  operation_type: "consolidation",
  created_at: "2026-12-01T10:00:00Z",
  updated_at: updated,
  completed_at: status === "completed" ? updated : null,
  error_message: null,
  result_metadata: {},
});

// Opens while processing; the next read sees it completed.
const getOperationStatus = vi
  .fn()
  .mockResolvedValueOnce(details("processing", "2026-12-01T10:00:05Z"))
  .mockResolvedValue(details("completed", "2026-12-01T10:00:09Z"));

// The list row may lag behind; the dialog must not depend on it.
const listOperations = vi.fn(async () => ({
  operations: [
    {
      id: "op-1",
      task_type: "consolidation",
      items_count: 1,
      document_id: null,
      created_at: "2026-12-01T10:00:00Z",
      status: "pending",
      error_message: null,
    },
  ],
  total: 1,
}));

vi.mock("@/lib/api", () => ({
  client: {
    listOperations: (...args: unknown[]) => listOperations(...(args as [])),
    getOperationStatus: (...args: unknown[]) => getOperationStatus(...args),
    cancelOperation: vi.fn(),
    deleteOperation: vi.fn(),
    retryOperation: vi.fn(),
  },
}));

vi.mock("@/components/document-chunk-modal", () => ({ DocumentChunkModal: () => null }));

const { BankOperationsView } = await import("@/components/bank-operations-view");

afterEach(cleanup);

describe("BankOperationsView details dialog", () => {
  it("re-reads a running operation until it finishes, then stops", async () => {
    render(<BankOperationsView />);
    fireEvent.click(await screen.findByText("operationType.consolidation"));
    expect(await screen.findByText("status.processing")).toBeTruthy();
    expect(await screen.findByText("status.completed", {}, { timeout: 4000 })).toBeTruthy();
    // Finished: no more re-reads.
    const calls = getOperationStatus.mock.calls.length;
    await new Promise((r) => setTimeout(r, 2500));
    expect(getOperationStatus.mock.calls.length).toBe(calls);
  }, 10000);
});
