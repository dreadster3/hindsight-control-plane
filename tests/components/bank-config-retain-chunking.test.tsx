// @vitest-environment jsdom
/**
 * Saving the Retain section must not write retain_chunking unless the user
 * changed it: the resolved config carries the inherited mode (or omits it on an
 * older server), so re-sending it on an unrelated save would pin an inherited
 * mode as this bank's explicit override or clear an existing one.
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
vi.mock("@/lib/features-context", () => ({ useFeatures: () => ({ features: {} }) }));

const api = vi.hoisted(() => ({
  getBankConfig: vi.fn(),
  updateBankConfig: vi.fn(),
  listBankAliases: vi.fn(),
  listAllDirectives: vi.fn(() => Promise.resolve([])),
  previewConsolidationStrategies: vi.fn(() => new Promise(() => {})),
  listTags: vi.fn(() => Promise.resolve({ items: [] })),
}));
vi.mock("@/lib/api", () => ({ client: api }));

const { BankConfigView, retainSavePayload } = await import("@/components/bank-config-view");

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
  config: { retain_chunk_size: 3000, ...config },
  overrides,
});

const renderView = (config: Record<string, unknown>) => {
  api.getBankConfig.mockResolvedValue(configResponse(config));
  api.listBankAliases.mockResolvedValue({ aliases: [] });
  api.updateBankConfig.mockResolvedValue(configResponse(config));
  render(<BankConfigView />);
};

/** The row holding the default retain chunking select. */
const chunkingRow = () =>
  screen.getByText("chunkingDescription").closest("div.px-6.py-4") as HTMLElement;

const saveRetain = () => {
  const section = screen.getByText("retainTitle").closest("section") as HTMLElement;
  fireEvent.click(within(section).getByRole("button", { name: "saveChanges" }));
};

const savedPayload = async () => {
  await waitFor(() => expect(api.updateBankConfig).toHaveBeenCalled());
  expect(api.updateBankConfig.mock.calls[0][0]).toBe("agents");
  return api.updateBankConfig.mock.calls[0][1] as Record<string, unknown>;
};

describe("BankConfigView retain chunking save payload", () => {
  it("omits retain_chunking when the user did not touch it", async () => {
    renderView({ retain_chunking: "fixed" });
    await screen.findByText("chunkingDescription");

    const chunkSize = screen
      .getByText("chunkSizeDescription")
      .closest("div.px-6.py-4")!
      .querySelector("input") as HTMLInputElement;
    fireEvent.change(chunkSize, { target: { value: "4000" } });
    saveRetain();

    const payload = await savedPayload();
    expect(payload.retain_chunk_size).toBe(4000);
    expect(payload).not.toHaveProperty("retain_chunking");
  });

  it("sends retain_chunking when the user changes the mode", async () => {
    renderView({ retain_chunking: "fixed" });
    await screen.findByText("chunkingDescription");

    fireEvent.keyDown(within(chunkingRow()).getByRole("combobox"), { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: "chunkingScan" }));
    saveRetain();

    const payload = await savedPayload();
    expect(payload).toHaveProperty("retain_chunking", "scan");
  });

  it("sends null when an existing override is explicitly set back to inherit", () => {
    const edits = {
      retain_chunking: null,
      retain_chunk_size: 3000,
      retain_structured_chunk_size: null,
      retain_extraction_mode: null,
      retain_mission: null,
      retain_custom_instructions: null,
      entities_allow_free_form: null,
      entity_labels: null,
    };
    const strategies = { retain_default_strategy: null, retain_strategies: null };

    const payload = retainSavePayload(edits, strategies, "scan");
    expect(payload).toHaveProperty("retain_chunking", null);
    // A field that was already inherited stays omitted.
    expect(retainSavePayload(edits, strategies, null)).not.toHaveProperty("retain_chunking");
  });
});
