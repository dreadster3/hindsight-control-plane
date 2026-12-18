// @vitest-environment jsdom
/**
 * The search debug trace shows the recency multiplier the server actually used when it sends
 * `recency_boost`, and falls back to the historical 0.2 weight for servers that only send `recency`.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));
vi.mock("sonner", () => ({ toast: { warning: vi.fn(), error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/bank-context", () => ({
  useBank: () => ({ currentBank: "test-bank" }),
}));

const api = vi.hoisted(() => ({
  getBankConfig: vi.fn(),
  recall: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ client: api }));
vi.mock("@/components/memory-detail-modal", () => ({
  MemoryDetailModal: () => null,
}));

const { SearchDebugView } = await import("@/components/search-debug-view");

beforeAll(() => {
  // Radix Select needs these, which jsdom lacks.
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.releasePointerCapture = () => {};
  Element.prototype.scrollIntoView = () => {};
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const recallWith = (score_components: Record<string, number>) => {
  api.getBankConfig.mockResolvedValue({ config: { recall_prefer_observations: false } });
  api.recall.mockResolvedValue({
    results: [{ id: "m1", text: "fresh fact", type: "world" }],
    trace: {
      summary: { total_duration_seconds: 0.1, total_nodes_visited: 3 },
      reranked: [
        {
          id: "m1",
          text: "fresh fact",
          rerank_score: 1.2,
          score_components: {
            cross_encoder_score_normalized: 1,
            temporal: 0.5,
            proof_norm: 0.5,
            ...score_components,
          },
        },
      ],
    },
  });
};

const openCombinedScoring = async () => {
  render(<SearchDebugView />);
  fireEvent.change(screen.getByPlaceholderText("queryPlaceholder"), {
    target: { value: "fresh" },
  });
  fireEvent.click(screen.getByRole("button", { name: "recall" }));
  fireEvent.click(await screen.findByRole("button", { name: "viewTrace" }));
  fireEvent.click(screen.getByText("combinedScoring"));
};

describe("SearchDebugView recency boost", () => {
  it("displays the server's recency_boost instead of deriving it from 0.2", async () => {
    recallWith({ recency: 0.5, recency_boost: 1.3 });
    await openCombinedScoring();
    expect(screen.getByTitle("tooltipRecency — signal 0.5 → ×1.3")).toBeTruthy();
  });

  it("derives the boost with the historical 0.2 weight when recency_boost is absent", async () => {
    recallWith({ recency: 1 });
    await openCombinedScoring();
    expect(screen.getByTitle("tooltipRecency — signal 1 → ×1.1")).toBeTruthy();
  });
});
