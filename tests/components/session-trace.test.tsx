// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => "en",
}));

import { CompactMarkdown } from "@/components/compact-markdown";
import { SessionTrace } from "@/components/session-trace";
import type { SessionTurn } from "@/lib/api";

afterEach(cleanup);

const t = ((key: string) => key) as unknown as Parameters<typeof SessionTrace>[0]["t"];
const IMG_URL = "https://tracker.example/pixel.png";

describe("session markdown images", () => {
  it("leaves the shared renderer showing images outside session views", () => {
    const { container } = render(<CompactMarkdown>{`![pixel](${IMG_URL})`}</CompactMarkdown>);
    expect(container.querySelector("img")?.getAttribute("src")).toBe(IMG_URL);
  });

  it("renders a turn's markdown image as alt text, never an image request", () => {
    const turn: SessionTurn = {
      seq: 1,
      id: "m1",
      at: "2026-10-19T19:00:00Z",
      content: `look ![tracker pixel](${IMG_URL})`,
      role: "user",
    };
    const { container } = render(
      <SessionTrace
        turns={[turn]}
        focusSeq={null}
        canLoadOlder={false}
        canLoadNewer={false}
        loading={null}
        onLoad={() => {}}
        request=""
        running={false}
        t={t}
        locale="en"
      />
    );
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("tracker pixel")).toBeTruthy();
  });
});
