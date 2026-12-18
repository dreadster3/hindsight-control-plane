/**
 * Shared Hindsight API client factories for the control plane.
 * Configured to connect to the dataplane API server.
 *
 * Credentials are per-request: in OIDC mode each caller passes the logged-in
 * user's IdP access token (see `dataplaneToken()`), so the dataplane scopes
 * every call to that user. Passing `undefined` falls back to the shared
 * HINDSIGHT_CP_DATAPLANE_API_KEY (access-key mode); `null` sends no auth.
 */

import {
  HindsightClient,
  HindsightError,
  createClient,
  createConfig,
  sdk,
} from "@vectorize-io/hindsight-client";
import { version } from "../../package.json";

export const DATAPLANE_URL = process.env.HINDSIGHT_CP_DATAPLANE_API_URL || "http://localhost:8888";
const DATAPLANE_API_KEY = process.env.HINDSIGHT_CP_DATAPLANE_API_KEY || "";

/** Sent on every dataplane request so the API can tell control-plane traffic apart. */
export const USER_AGENT = `hindsight-control-plane/${version}`;

/**
 * Auth headers for direct fetch calls to the dataplane API.
 */
export function getDataplaneHeaders(
  token?: string | null,
  extra?: Record<string, string>
): Record<string, string> {
  const headers: Record<string, string> = { "User-Agent": USER_AGENT, ...extra };
  const key = token === undefined ? DATAPLANE_API_KEY : token;
  if (key) {
    headers["Authorization"] = `Bearer ${key}`;
  }
  return headers;
}

/**
 * Build a dataplane URL for a bank-scoped endpoint with the bank id properly encoded.
 * Bank ids may contain `:`, `/`, `%`, etc. (e.g. openclaw `agent::channel::user`),
 * which must be percent-encoded before being interpolated into a URL path.
 */
export function dataplaneBankUrl(bankId: string, suffix = ""): string {
  return `${DATAPLANE_URL}/v1/default/banks/${encodeURIComponent(bankId)}${suffix}`;
}

/**
 * Dataplane URL that streams a stored file (an export archive) by its storage key.
 *
 * Built from the operation's `result_metadata.storage_key`, never its `download_url`:
 * that one is a dataplane path only on native storage, and a presigned object-store
 * URL on S3/GCS/Azure. Each segment is encoded so the key's own `%` escapes survive
 * the dataplane decoding the path once. Returns null for a key with `.`/`..` segments,
 * which URL parsing would resolve out of the download endpoint.
 */
export function dataplaneFileDownloadUrl(storageKey: string): string | null {
  const segments = storageKey.split("/");
  if (!storageKey || segments.some((s) => s === "" || s === "." || s === "..")) return null;
  return `${DATAPLANE_URL}/v1/default/files/download/${segments.map(encodeURIComponent).join("/")}`;
}

const LEGACY_DOWNLOAD_PREFIX = "/v1/default/files/download/";

/**
 * Dataplane URL for a legacy `download_url` path (older dataplanes before
 * `result_metadata.storage_key`, or cached `?path=` links). Accepts only the
 * file-download endpoint, rejecting empty, `.`/`..` (including percent-encoded
 * or slash-smuggling) segments; returns null on anything else.
 */
export function legacyDataplaneDownloadUrl(path: unknown): string | null {
  if (typeof path !== "string" || !path.startsWith(LEGACY_DOWNLOAD_PREFIX)) return null;
  const segments = path.slice(LEGACY_DOWNLOAD_PREFIX.length).split("/");
  const safe = segments.every((segment) => {
    if (!segment || segment === "." || segment === "..") return false;
    try {
      const decoded = decodeURIComponent(segment);
      return decoded !== "." && decoded !== ".." && !/[/\\]/.test(decoded);
    } catch {
      return false;
    }
  });
  return safe ? `${DATAPLANE_URL}${path}` : null;
}

/**
 * High-level client with convenience methods, scoped to one caller's token.
 */
export function hindsightClientFor(token?: string | null): HindsightClient {
  const key = token === undefined ? DATAPLANE_API_KEY : token;
  return new HindsightClient({
    baseUrl: DATAPLANE_URL,
    apiKey: key || undefined,
    userAgent: USER_AGENT,
  });
}

/**
 * Low-level client for direct SDK access, scoped to one caller's token.
 */
export function lowLevelClientFor(token?: string | null) {
  return createClient(
    createConfig({
      baseUrl: DATAPLANE_URL,
      headers: getDataplaneHeaders(token),
    })
  );
}

/**
 * Export SDK functions for direct API access
 */
export { sdk };

/**
 * Export HindsightError for error handling
 */
export { HindsightError };
