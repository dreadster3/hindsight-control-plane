// @vitest-environment jsdom
/**
 * The trace dialog loads the selected call's full input/output, but an older
 * dataplane has no single-request endpoint (404). In that case it must keep
 * showing the list preview instead of crashing or toasting.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock("@/lib/bank-context", () => ({
  useBank: () => ({ currentBank: null, setCurrentBank: vi.fn(), loadBanks: vi.fn() }),
}));

const getLLMRequest = vi.fn();
const listLLMRequests = vi.fn();
vi.mock("@/lib/api", () => ({
  client: {
    getLLMRequest: (...args: unknown[]) => getLLMRequest(...args),
    listLLMRequests: (...args: unknown[]) => listLLMRequests(...args),
    getLLMRequestStats: vi.fn(),
  },
}));

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }: { open: boolean; children: React.ReactNode }) =>
    open ? <div>{children}</div> : null,
  DialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/components/ui/json-viewer", () => ({
  JsonViewer: ({ value }: { value: unknown }) => <pre>{JSON.stringify(value)}</pre>,
}));

vi.mock("recharts", () => ({
  LineChart: () => null,
  Line: () => null,
  XAxis: () => null,
  YAxis: () => null,
  Tooltip: () => null,
  Legend: () => null,
  ResponsiveContainer: () => null,
}));

import { TraceDialog } from "@/components/llm-requests-view";
import type { LLMRequestEntry } from "@/lib/api";

const entry: LLMRequestEntry = {
  id: "req-1",
  bank_id: "bank-a",
  operation: "retain",
  scope: "llm",
  trace_id: null,
  span_id: "span-1",
  parent_span_id: null,
  provider: "openai",
  model: "gpt-test",
  status: "success",
  started_at: "2026-01-01T00:00:00Z",
  ended_at: "2026-01-01T00:00:01Z",
  duration_ms: 1000,
  input_tokens: 10,
  output_tokens: 5,
  thoughts_tokens: null,
  cached_tokens: null,
  total_tokens: 15,
  input: { preview: "preview-input", _truncated: true },
  output: { preview: "preview-output", _truncated: true },
  error: null,
  llm_info: {},
  metadata: {},
};

beforeEach(() => {
  getLLMRequest.mockReset();
  listLLMRequests.mockReset();
});

afterEach(cleanup);

function renderDialog() {
  render(<TraceDialog bankId="bank-a" entry={entry} open onOpenChange={() => {}} />);
}

describe("TraceDialog full request loading", () => {
  it("falls back to the list preview when the detail endpoint is unavailable", async () => {
    getLLMRequest.mockRejectedValueOnce(Object.assign(new Error("HTTP 404"), { status: 404 }));

    renderDialog();

    await waitFor(() => expect(getLLMRequest).toHaveBeenCalled());
    expect(getLLMRequest).toHaveBeenCalledWith("bank-a", "req-1", { suppressErrorToast: true });
    expect(await screen.findByText(/preview-input/)).toBeTruthy();
    expect(screen.getByText(/preview-output/)).toBeTruthy();
  });

  it("shows the full request once it arrives", async () => {
    getLLMRequest.mockResolvedValueOnce({
      ...entry,
      input: { full: "full-input" },
      output: { full: "full-output" },
    });

    renderDialog();

    expect(await screen.findByText(/full-input/)).toBeTruthy();
    expect(screen.getByText(/full-output/)).toBeTruthy();
    expect(screen.queryByText(/preview-input/)).toBeNull();
  });
});
