import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SessionActivity } from "@/lib/api";
import { buildDays, MAX_ACTIVITY_DAYS } from "@/components/sessions-ridgeline";

const RES = { binMin: 5, bins: 288, sigma: 4, tipHalf: 3 };

const activity = (turns: string[]): SessionActivity => ({
  bucket_minutes: 5,
  turns: turns.map((at) => ({ at, count: 1 })),
  thoughts: [],
});

describe("chart day window", () => {
  it("caps an all-time sparse span to the last MAX_ACTIVITY_DAYS days", () => {
    const days = buildDays(activity(["2020-01-01T12:00:00Z", "2026-12-01T12:00:00Z"]), RES);
    expect(days).toHaveLength(MAX_ACTIVITY_DAYS);
    expect(days).toHaveLength(366);
    expect(days[0].raw.prompts).toHaveLength(288);
    // The bucket older than the cap is left off rather than indexing outside the window.
    expect(days.reduce((n, d) => n + d.raw.prompts.reduce((a, b) => a + b, 0), 0)).toBe(1);
  });

  it("keeps every day for a normal-range span", () => {
    const days = buildDays(activity(["2026-06-01T12:00:00Z", "2026-06-03T12:00:00Z"]), RES);
    expect(days).toHaveLength(3);
  });
});

describe("chart local day boundaries", () => {
  // Pinned to a DST zone: CI runs in UTC, where local and UTC days always agree.
  const original = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = "America/New_York";
  });
  afterAll(() => {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  });

  it("keeps a 4:30am turn after spring-forward on its own 4am day", () => {
    // 2026-03-08T08:30Z is 04:30 EDT; the row starts at 4am EDT (08:00Z).
    const days = buildDays(activity(["2026-03-08T08:30:00Z"]), RES);
    expect(days).toHaveLength(1);
    expect(days[0].start).toBe(Date.parse("2026-03-08T08:00:00Z"));
    expect(days[0].raw.prompts[6]).toBe(1);
  });

  it("bins a late-night turn by the local clock on a 23-hour day", () => {
    // 03:30 EDT on Mar 8 is 23:30 on the Mar 7 row (which starts 09:00Z): bin 282, not elapsed-ms 270.
    const days = buildDays(activity(["2026-03-08T07:30:00Z"]), RES);
    expect(days).toHaveLength(1);
    expect(days[0].start).toBe(Date.parse("2026-03-07T09:00:00Z"));
    expect(days[0].raw.prompts[282]).toBe(1);
    expect(days[0].raw.prompts[270]).toBe(0);
  });

  it("keeps a 4:30am turn after fall-back on its own 4am day", () => {
    // 2026-11-01T09:30Z is 04:30 EST; the row starts at 4am EST (09:00Z), not 08:00Z.
    const days = buildDays(activity(["2026-11-01T09:30:00Z"]), RES);
    expect(days).toHaveLength(1);
    expect(days[0].start).toBe(Date.parse("2026-11-01T09:00:00Z"));
    expect(days[0].raw.prompts[6]).toBe(1);
  });
});
