// @vitest-environment jsdom
/**
 * Untouched occurred dates must not be resent: the date input drops the time of
 * day, and the server anchors a date-only value at midnight UTC, so west of UTC
 * re-saving an untouched local day would drift the stored date back one day.
 * Only fields the user actually changed belong in the save payload.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

import { EditMemoryForm, type EditMemoryFields } from "@/components/edit-memory-form";

const MEMORY = {
  text: "fact",
  // Midday UTC so the day agrees in the usual test-runner timezones.
  occurred_start: "2026-12-02T12:00:00Z",
  occurred_end: "2026-12-02T12:00:00Z",
  mentioned_at: "2026-12-02T12:00:00Z",
};

function renderForm(onSave: (fields: EditMemoryFields) => void) {
  const { container } = render(
    <EditMemoryForm memory={MEMORY} onCancel={() => {}} onSave={onSave} />
  );
  return Array.from(container.querySelectorAll<HTMLInputElement>('input[type="date"]'));
}

describe("EditMemoryForm save payload", () => {
  afterEach(cleanup);

  it("omits dates the user did not change", () => {
    const onSave = vi.fn();
    renderForm(onSave);
    fireEvent.click(screen.getByText("curationSave"));

    expect(onSave).toHaveBeenCalledTimes(1);
    const fields = onSave.mock.calls[0][0];
    expect(fields.occurredStart).toBeUndefined();
    expect(fields.occurredEnd).toBeUndefined();
    expect(fields.mentionedAt).toBeUndefined();
  });

  it("sends changed dates as entered and keeps unchanged ones omitted", () => {
    const onSave = vi.fn();
    const [start, end] = renderForm(onSave);
    fireEvent.change(start, { target: { value: "2026-12-05" } });
    fireEvent.change(end, { target: { value: "" } });
    fireEvent.click(screen.getByText("curationSave"));

    expect(onSave).toHaveBeenCalledTimes(1);
    const fields = onSave.mock.calls[0][0];
    expect(fields.occurredStart).toBe("2026-12-05");
    expect(fields.occurredEnd).toBe("");
    expect(fields.mentionedAt).toBeUndefined();
  });
});
