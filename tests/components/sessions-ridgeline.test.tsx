// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";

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
});
