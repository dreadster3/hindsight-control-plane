import { requireSession } from "@/lib/auth/require-session";
import { NextRequest, NextResponse } from "next/server";
import { localizeApiErrorPayload } from "@/lib/i18n/api-errors";
import {
  DATAPLANE_URL,
  dataplaneFileDownloadUrl,
  getDataplaneHeaders,
} from "@/lib/hindsight-client";
import { dataplaneToken } from "@/lib/auth/dataplane-token";

const LEGACY_DOWNLOAD_PREFIX = "/v1/default/files/download/";

/**
 * Older dataplanes (before `result_metadata.storage_key`) and cached clients pass
 * a dataplane path. Accept it only on the file-download endpoint, with the same
 * traversal guard as `dataplaneFileDownloadUrl`.
 */
function legacyFileDownloadUrl(path: string | null): string | null {
  if (!path || !path.startsWith(LEGACY_DOWNLOAD_PREFIX)) return null;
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

/** ASCII-safe attachment header (RFC 6266 / RFC 5987): a raw non-ASCII name throws. */
function attachmentDisposition(name: string): string {
  const ascii = name.replace(/[^A-Za-z0-9._-]/g, "_");
  if (ascii === name) return `attachment; filename="${ascii}"`;
  // encodeURIComponent leaves ' ( ) * raw, and those are not RFC 5987 attr-chars.
  const encoded = encodeURIComponent(name).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

/**
 * Download a stored file (e.g. an async document-export archive) by its storage
 * key, from an operation's result_metadata.storage_key. We proxy it through the
 * dataplane with server-side auth and stream the bytes back so the browser
 * downloads it directly, whatever file storage backend the dataplane uses.
 * Legacy `?path=` links from older dataplanes still work, guarded to the same
 * file-download endpoint.
 */
export async function GET(request: NextRequest) {
  const denied = await requireSession(request);
  if (denied) return denied;

  const token = await dataplaneToken(request);
  try {
    const searchParams = request.nextUrl.searchParams;
    const key = searchParams.get("key");
    // Only ever the file-download endpoint — never an arbitrary dataplane path (SSRF guard).
    const url =
      key !== null
        ? dataplaneFileDownloadUrl(key)
        : legacyFileDownloadUrl(searchParams.get("path"));
    if (!url) {
      return NextResponse.json(
        localizeApiErrorPayload(request, {
          error: "A valid file storage key is required",
          errorKey: "api.errors.validation.missingRequestData",
        }),
        { status: 400 }
      );
    }

    const response = await fetch(url, { headers: getDataplaneHeaders(token) });
    if (!response.ok) {
      const error = await response.json().catch(() => ({ detail: response.statusText }));
      return NextResponse.json(error, { status: response.status });
    }

    const name = (key ?? searchParams.get("path") ?? "").split("/").pop() || "download.zip";
    // Always a download, never rendered: this route answers from the UI's own
    // origin, and a stored file's type is whatever it was stored with. The
    // dataplane's filename is kept; an "inline" disposition from it is not.
    const upstreamDisposition = response.headers
      .get("content-disposition")
      ?.replace(/^\s*inline\b/i, "attachment");
    // Keep a usable dataplane header only when it is header-safe ASCII; a raw
    // non-ASCII name would throw on encode and turn the download into a 500.
    const disposition =
      upstreamDisposition &&
      /^[\x20-\x7e]+$/.test(upstreamDisposition) &&
      upstreamDisposition.startsWith("attachment")
        ? upstreamDisposition
        : attachmentDisposition(name);
    return new NextResponse(response.body, {
      status: 200,
      headers: {
        "Content-Type": response.headers.get("content-type") || "application/zip",
        "Content-Disposition": disposition,
        "Content-Security-Policy": "sandbox; default-src 'none'",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("Error downloading file:", error);
    return NextResponse.json(
      localizeApiErrorPayload(request, {
        error: "Failed to download file",
        errorKey: "api.errors.documents.export",
      }),
      { status: 500 }
    );
  }
}
