// @vitest-environment jsdom
/**
 * Saving the Sessions section must not write session_retention_days unless the
 * user changed it: a resolved config carries the inherited default, and a failed
 * config GET leaves no loaded override, so re-sending a blank on an unrelated
 * toggle would clear an existing override. Blank (inherit) and 0 (keep forever)
 * both remain real explicit values, and malformed input must never be saved as
 * blank.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

vi.mock("next-intl", () => {
  const t = (key: string, values?: Record<string, unknown>) =>
    values ? `${key} ${JSON.stringify(values)}` : key;
  return { useTranslations: () => Object.assign(t, { rich: t }) };
});
vi.mock("sonner", () => ({ toast: { warning: vi.fn(), error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/bank-context", () => ({ useBank: () => ({ currentBank: "agents" }) }));
vi.mock("@/lib/features-context", () => ({
  useFeatures: () => ({ features: { sessions: true } }),
}));

const api = vi.hoisted(() => ({
  getBankConfig: vi.fn(),
  updateBankConfig: vi.fn(),
  listBankAliases: vi.fn(),
  listAllDirectives: vi.fn(() => Promise.resolve([])),
  previewConsolidationStrategies: vi.fn(() => new Promise(() => {})),
  listTags: vi.fn(() => Promise.resolve({ items: [] })),
}));
vi.mock("@/lib/api", () => ({ client: api }));

const { BankConfigView } = await import("@/components/bank-config-view");

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.releasePointerCapture = () => {};
  Element.prototype.scrollIntoView = () => {};
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const configResponse = (config: Record<string, unknown>, overrides: Record<string, unknown> = {}) => ({
  bank_id: "agents",
  config: { session_retention_days: null, ...config },
  overrides,
});

const renderView = (
  overrides: Record<string, unknown>,
  config: Record<string, unknown> = {}
) => {
  api.getBankConfig.mockResolvedValue(configResponse(config, overrides));
  api.listBankAliases.mockResolvedValue({ aliases: [] });
  api.updateBankConfig.mockResolvedValue(configResponse(config, overrides));
  render(<BankConfigView />);
};

const sessionSection = async () =>
  (await screen.findByText("sessionsDescription")).closest("section") as HTMLElement;

const retentionInput = async () =>
  (await screen.findByTestId("session-retention-days")) as HTMLInputElement;

const sessionSaveButton = async () =>
  within(await sessionSection()).getByRole("button", { name: "saveChanges" }) as HTMLButtonElement;

const saveSessions = async () => {
  fireEvent.click(await sessionSaveButton());
};

const savedPayload = async () => {
  await waitFor(() => expect(api.updateBankConfig).toHaveBeenCalled());
  expect(api.updateBankConfig.mock.calls[0][0]).toBe("agents");
  return api.updateBankConfig.mock.calls[0][1] as Record<string, unknown>;
};

/** Flip the Thoughts toggle (a session field other than retention) to enable saving. */
const toggleThoughts = async () => {
  const section = await sessionSection();
  const row = within(section).getByText("sessionThoughtsDescription").closest("div.px-6.py-4")!;
  fireEvent.keyDown(within(row as HTMLElement).getByRole("combobox"), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: "enabled" }));
};

describe("BankConfigView session retention save payload", () => {
  it("omits retention when saving another session field after a load", async () => {
    renderView({ session_retention_days: 0 }, { session_retention_days: 0 });

    await retentionInput();
    await toggleThoughts();
    await saveSessions();

    const payload = await savedPayload();
    expect(payload.session_thoughts).toBe(true);
    expect(payload).not.toHaveProperty("session_retention_days");
  });

  it("omits retention when the config GET failed", async () => {
    api.getBankConfig.mockRejectedValue(new Error("network"));
    api.listBankAliases.mockResolvedValue({ aliases: [] });
    api.updateBankConfig.mockResolvedValue(configResponse({}, {}));
    render(<BankConfigView />);

    await retentionInput();
    await toggleThoughts();
    await saveSessions();

    const payload = await savedPayload();
    expect(payload.session_thoughts).toBe(true);
    expect(payload).not.toHaveProperty("session_retention_days");
  });

  it("sends null when the user clears a loaded retention override", async () => {
    renderView({ session_retention_days: 0 }, { session_retention_days: 0 });

    const input = await retentionInput();
    expect(input.value).toBe("0");
    fireEvent.change(input, { target: { value: "" } });
    await saveSessions();

    const payload = await savedPayload();
    expect(payload.session_retention_days).toBeNull();
  });

  it("sends 0 when the user chooses keep forever", async () => {
    renderView({}, { session_retention_days: 30 });

    const input = await retentionInput();
    expect(input.value).toBe("");
    fireEvent.change(input, { target: { value: "0" } });
    await saveSessions();

    const payload = await savedPayload();
    expect(payload.session_retention_days).toBe(0);
  });

  it("blocks save on an invalid draft, then saves the corrected value", async () => {
    renderView({ session_retention_days: 0 }, { session_retention_days: 0 });

    const input = await retentionInput();
    expect(input.value).toBe("0");

    fireEvent.change(input, { target: { value: "30" } });
    expect(input.value).toBe("30");
    fireEvent.change(input, { target: { value: "2.5" } });
    expect(input.value).toBe("2.5");

    const blockedSave = await sessionSaveButton();
    expect(blockedSave.disabled).toBe(true);
    fireEvent.click(blockedSave);
    expect(api.updateBankConfig).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: "45" } });
    expect(input.value).toBe("45");
    const save = await sessionSaveButton();
    expect(save.disabled).toBe(false);
    await saveSessions();

    const payload = await savedPayload();
    expect(payload.session_retention_days).toBe(45);
  });

  it("treats badInput as invalid rather than a clear, while a true blank still sends null", async () => {
    renderView({ session_retention_days: 0 }, { session_retention_days: 0 });

    const input = await retentionInput();
    fireEvent.change(input, { target: { value: "30" } });

    // An incomplete exponent ("0e") leaves value "" but sets badInput.
    Object.defineProperty(input, "validity", { configurable: true, value: { badInput: true } });
    fireEvent.change(input, { target: { value: "" } });

    const blockedSave = await sessionSaveButton();
    expect(blockedSave.disabled).toBe(true);
    fireEvent.click(blockedSave);
    expect(api.updateBankConfig).not.toHaveBeenCalled();

    Object.defineProperty(input, "validity", { configurable: true, value: { badInput: false } });
    fireEvent.change(input, { target: { value: "5" } });
    expect((await sessionSaveButton()).disabled).toBe(false);

    // A true blank (no badInput) is still an intentional clear to inherit.
    fireEvent.change(input, { target: { value: "" } });
    expect((await sessionSaveButton()).disabled).toBe(false);
    await saveSessions();

    const payload = await savedPayload();
    expect(payload.session_retention_days).toBeNull();
  });
});
