import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { toDateInput } from "@/components/edit-memory-form";

/**
 * The edit form's date inputs must show the viewer's calendar day, not the UTC
 * one — otherwise a memory near midnight opens on the wrong day east or west of
 * UTC, and saving re-anchors it to that wrong day.
 */
describe("toDateInput", () => {
  // Pinned east of UTC: CI runs in UTC, where the local and UTC day always agree.
  const original = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = "Asia/Singapore";
  });
  afterAll(() => {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  });

  it("uses the local day when it differs from the UTC day", () => {
    // 16:30Z on Nov 30 is 00:30 on Dec 1 in Singapore.
    expect(toDateInput("2026-11-30T16:30:00Z")).toBe("2026-12-01");
  });

  it("keeps the same day when local and UTC agree", () => {
    expect(toDateInput("2026-12-02T04:00:00Z")).toBe("2026-12-02");
  });

  it("returns an empty string for absent or unparseable timestamps", () => {
    expect(toDateInput(null)).toBe("");
    expect(toDateInput(undefined)).toBe("");
    expect(toDateInput("")).toBe("");
    expect(toDateInput("not-a-date")).toBe("");
  });
});
