// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => "en",
}));

const getSessionActivity = vi.fn();
vi.mock("@/lib/api", () => ({
  client: { getSessionActivity: (...args: unknown[]) => getSessionActivity(...args) },
}));

import { SessionsRidgeline } from "@/components/sessions-ridgeline";

beforeEach(() => getSessionActivity.mockReset());
afterEach(cleanup);

describe("SessionsRidgeline", () => {
  // Pinned to a DST zone: CI runs in UTC, where local and UTC times always agree.
  const originalTz = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = "America/New_York";
  });
  afterAll(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  it("shows the unavailable state when an older dataplane answers with a session detail", async () => {
    // Route shadowing: GET /sessions/activity for a session id'd "activity" returns session detail
    // (no bucket arrays). It must degrade like a 404, not crash reading missing turns.
    getSessionActivity.mockResolvedValue({
      session_id: "activity",
      thoughts: [{ seq: 1, number: 1, text: "note" }],
    });

    const { container } = render(<SessionsRidgeline bankId="bank-a" sessionId="activity" />);

    expect(await screen.findByText("ridgeline.error")).toBeTruthy();
    await waitFor(() => expect(container.querySelector("svg")).toBeNull());
  });

  it.each([
    ["a null turn", [null], []],
    ["a null thought", [{ at: "2026-03-08T07:30:00Z", count: 1 }], [null]],
    [
      "a mixed valid and null turn",
      [
        { at: "2026-03-08T07:30:00Z", count: 1 },
        null,
      ],
      [],
    ],
  ])("shows the unavailable state for %s", async (_, turns, thoughts) => {
    getSessionActivity.mockResolvedValue({ bucket_minutes: 5, turns, thoughts });

    const { container } = render(<SessionsRidgeline bankId="bank-a" />);

    expect(await screen.findByText("ridgeline.error")).toBeTruthy();
    await waitFor(() => expect(container.querySelector("svg")).toBeNull());
  });

  it("formats the tooltip range on the local wall clock across spring-forward", async () => {
    getSessionActivity.mockResolvedValue({
      bucket_minutes: 5,
      // 03:30 EDT on Mar 8 is bin 282 of the Mar 7 row, which starts at 4am EST.
      turns: [{ at: "2026-03-08T07:30:00Z", count: 1 }],
      thoughts: [],
    });

    render(<SessionsRidgeline bankId="bank-a" />);
    const svg = await screen.findByRole("img");
    const [, , , viewBoxHeight] = svg
      .getAttribute("viewBox")!
      .split(" ")
      .map(Number);
    vi.spyOn(svg, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      width: 1200,
      height: viewBoxHeight,
      right: 1200,
      bottom: viewBoxHeight,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect);

    // LEFT + bin / (bins - 1) * (W - LEFT - RIGHT), on the first row.
    fireEvent.mouseMove(svg, { clientX: 84 + (282 / 287) * 1096, clientY: 0 });

    expect(await screen.findByText(/3:15\s*AM\s*–\s*3:50\s*AM/)).toBeTruthy();
  });
});
