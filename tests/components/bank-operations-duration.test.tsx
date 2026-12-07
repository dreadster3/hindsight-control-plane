// @vitest-environment jsdom
/**
 * The operations table carries a Duration column and nothing else for operation timing
 * (upstream #7174's end state): start to end when the row reports both, and an em dash
 * when the dataplane doesn't report operation times at all.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key} ${JSON.stringify(values)}` : key,
}));

vi.mock("@/lib/bank-context", () => ({
  useBank: () => ({ currentBank: "bank-a" }),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const listOperations = vi.fn();
vi.mock("@/lib/api", () => ({
  client: {
    listOperations: (...args: unknown[]) => listOperations(...args),
    retryOperation: vi.fn(),
    cancelOperation: vi.fn(),
    deleteOperation: vi.fn(),
    getOperationStatus: vi.fn(),
  },
}));

vi.mock("@/components/document-chunk-modal", () => ({ DocumentChunkModal: () => null }));

const { BankOperationsView } = await import("@/components/bank-operations-view");

// Both rows carry updated_at so the only em dash on the page is the duration one.
const OPERATIONS = [
  {
    id: "op-timed",
    task_type: "retain",
    items_count: 1,
    document_id: null,
    created_at: "2026-01-15T10:30:00Z",
    updated_at: "2026-01-15T10:33:00Z",
    started_at: "2026-01-15T10:31:00Z",
    completed_at: "2026-01-15T10:33:00Z",
    status: "completed",
    error_message: null,
  },
  {
    id: "op-untimed",
    task_type: "retain",
    items_count: 1,
    document_id: null,
    created_at: "2026-01-15T10:30:00Z",
    updated_at: "2026-01-15T10:33:00Z",
    status: "completed",
    error_message: null,
  },
];

beforeEach(() => {
  listOperations.mockResolvedValue({ operations: OPERATIONS, total: OPERATIONS.length });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("BankOperationsView duration column", () => {
  it("orders the columns id, type, created, duration, updated, status, actions", async () => {
    render(<BankOperationsView />);
    await waitFor(() => expect(listOperations).toHaveBeenCalled());
    expect(screen.getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual([
      "table.id",
      "table.type",
      "table.created",
      "field.duration",
      "field.updated",
      "table.status",
      "table.actions",
    ]);
  });

  it("shows the run time, and an em dash when the row reports no start", async () => {
    render(<BankOperationsView />);
    await waitFor(() => expect(listOperations).toHaveBeenCalled());
    expect(await screen.findByText("2m 00s")).not.toBeNull();
    expect(screen.getAllByText("—")).toHaveLength(1);
  });
});
