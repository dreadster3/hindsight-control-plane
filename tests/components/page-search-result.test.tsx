// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

import { PageSearchResult, type PageSearchHit } from "@/components/page-search-result";

const baseHit: PageSearchHit = { id: "p1", name: "Page", snippet: "" };

function renderHit(hit: PageSearchHit) {
  return render(<PageSearchResult hit={hit} rank={1} path="folder" onClick={() => {}} />);
}

afterEach(cleanup);

describe("PageSearchResult scores", () => {
  it("reads the final score from scores", () => {
    const { container } = renderHit({
      ...baseHit,
      scores: { final: 0.8765526740786869, semantic: 0.9, keyword: null },
    });

    expect(screen.getByTitle("0.8765526740786869").textContent).toBe("0.8766");
    expect(container.textContent).not.toContain("NaN");
  });

  it("falls back to the legacy score field from older dataplanes", () => {
    renderHit({ ...baseHit, score: 0.5 });

    expect(screen.getByTitle("0.5").textContent).toBe("0.5");
  });

  it("prefers scores.final over a legacy score when both are present", () => {
    renderHit({
      ...baseHit,
      score: 0.25,
      scores: { final: 0.75, semantic: null, keyword: null },
    });

    expect(screen.getByTitle("0.75").textContent).toBe("0.75");
  });

  it("shows a dash instead of NaN when neither score is present", () => {
    const { container } = renderHit(baseHit);

    expect(container.textContent).toContain("—");
    expect(container.textContent).not.toContain("NaN");
  });

  it("shows a dash instead of NaN when the score is not finite", () => {
    const { container } = renderHit({ ...baseHit, score: Number.NaN });

    expect(container.textContent).toContain("—");
    expect(container.textContent).not.toContain("NaN");
  });
});
