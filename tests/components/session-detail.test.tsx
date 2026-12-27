// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => "en",
}));

vi.mock("@/lib/bank-context", () => ({
  useBank: () => ({ currentBank: "bank-a" }),
}));

import { Dialog } from "@/components/ui/dialog";
import { MomentView } from "@/components/session-detail";
import type { SessionMomentRecord, SessionThoughtLog } from "@/lib/api";

afterEach(cleanup);

const t = ((key: string) => key) as unknown as Parameters<typeof MomentView>[0]["t"];
const IMG_URL = "https://tracker.example/pixel.png";

const check: SessionMomentRecord = {
  at: "2026-10-19T19:00:00Z",
  trigger: "request",
  moment: "check the release",
  outcome: "thought",
  turn_seq: null,
  thought_number: 7,
};

const thoughtWith = (
  overrides: Partial<SessionThoughtLog> = {}
): SessionThoughtLog => ({
  seq: 1,
  number: 7,
  text: "note",
  trigger: "request",
  moment: "check the release",
  memory_ids: [],
  source: null,
  created_at: "2026-10-19T19:00:00Z",
  delivered_at: null,
  feedback: null,
  ...overrides,
});

function renderMoment(thought: SessionThoughtLog) {
  return render(
    <Dialog open>
      <MomentView
        sessionId="s1"
        check={check}
        thought={thought}
        notes={[thought]}
        t={t}
        locale="en"
        onOpen={() => {}}
        onOpenDocument={() => {}}
      />
    </Dialog>
  );
}

describe("session thought markdown images", () => {
  it("renders thought and source-quote images as alt text, never an image request", () => {
    const thought = thoughtWith({
      text: `remember ![thought pixel](${IMG_URL})`,
      source: { document_id: "doc-1", quote: `quoted ![quote pixel](${IMG_URL})`, mentioned_at: null },
      trace: {
        question: "",
        context: "",
        steps: [],
        memories: [],
        answer: "",
        reflect_ms: 0,
      },
    });
    const { container } = renderMoment(thought);
    expect(container.querySelector("img")).toBeNull();
    expect(container.innerHTML).not.toContain(IMG_URL);
    expect(screen.getByText("thought pixel")).toBeTruthy();
    expect(screen.getByText("quote pixel")).toBeTruthy();
  });
});

describe("full trace visibility", () => {
  it("shows Full Trace when steps exist even without recalled memories or a source quote", () => {
    const thought = thoughtWith({
      text: "a thought from a trace",
      source: null,
      trace: {
        question: "",
        context: "",
        steps: [{ kind: "round_query", ms: 1200, detail: "release -> 1 found" }],
        memories: [],
        answer: "",
        reflect_ms: 1200,
      },
    });
    renderMoment(thought);
    expect(screen.getByText(/dialogFullTrace/)).toBeTruthy();
    expect(screen.getByText("dialogTraceSteps")).toBeTruthy();
  });
});
