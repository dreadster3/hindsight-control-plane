import { readFormDataLimited } from "@/lib/body-limit";
import { requireSession } from "@/lib/auth/require-session";
import { NextRequest, NextResponse } from "next/server";
import { localizeApiErrorPayload } from "@/lib/i18n/api-errors";
import {
  DATAPLANE_URL,
  dataplaneBankUrl,
  dataplaneFileDownloadUrl,
  getDataplaneHeaders,
} from "@/lib/hindsight-client";
import { dataplaneToken } from "@/lib/auth/dataplane-token";

// The dataplane export is asynchronous (a large whole-bank export can pin the API,
// so the synchronous endpoint was removed). We hide that from the browser: submit
// the export, poll the operation to completion, then stream the finished archive
// back so the caller still gets a single zip download.
const EXPORT_POLL_INTERVAL_MS = 1500;
const EXPORT_TIMEOUT_MS = 5 * 60 * 1000;
const LEGACY_DOWNLOAD_PREFIX = "/v1/default/files/download/";

/**
 * Older dataplanes (before `result_metadata.storage_key`) report a dataplane path
 * in `download_url`. Accept it only on the file-download endpoint, with the same
 * traversal guard as `dataplaneFileDownloadUrl`.
 */
function legacyDownloadUrl(downloadUrl: unknown): string | null {
  if (typeof downloadUrl !== "string" || !downloadUrl.startsWith(LEGACY_DOWNLOAD_PREFIX)) {
    return null;
  }
  const segments = downloadUrl.slice(LEGACY_DOWNLOAD_PREFIX.length).split("/");
  const safe = segments.every((segment) => {
    if (!segment || segment === "." || segment === "..") return false;
    try {
      const decoded = decodeURIComponent(segment);
      return decoded !== "." && decoded !== ".." && !/[/\\]/.test(decoded);
    } catch {
      return false;
    }
  });
  return safe ? `${DATAPLANE_URL}${downloadUrl}` : null;
}

/**
 * Export documents as a transfer ZIP archive.
 * Orchestrates the async dataplane export (submit -> poll -> download) and streams
 * the binary zip back to the browser.
 */
export async function GET(request: NextRequest) {
  const denied = await requireSession(request);
  if (denied) return denied;

  const token = await dataplaneToken(request);
  try {
    const searchParams = request.nextUrl.searchParams;
    const bankId = searchParams.get("bank_id");
    if (!bankId) {
      return NextResponse.json(
        localizeApiErrorPayload(request, {
          error: "bank_id is required",
          errorKey: "api.errors.validation.bankIdRequired",
        }),
        { status: 400 }
      );
    }

    const qs = new URLSearchParams();
    for (const id of searchParams.getAll("document_id")) {
      qs.append("document_id", id);
    }
    if (searchParams.get("include_observations") === "true") {
      qs.set("include_observations", "true");
    }
    if (searchParams.get("include_knowledge_base") === "true") {
      qs.set("include_knowledge_base", "true");
    }

    // 1. Submit the async export operation.
    // The unified transfer endpoint. A document subset carries no bank-level
    // sections, so include_bank_config is left at its default only for a
    // whole-bank export.
    if (searchParams.getAll("document_id").length > 0) {
      qs.set("include_bank_config", "false");
      qs.set("include_history", "false");
    }
    const submitSuffix = `/transfer/export${qs.toString() ? `?${qs.toString()}` : ""}`;
    const submitResponse = await fetch(dataplaneBankUrl(bankId, submitSuffix), {
      method: "POST",
      headers: getDataplaneHeaders(token),
    });
    if (!submitResponse.ok) {
      const error = await submitResponse
        .json()
        .catch(() => ({ detail: submitResponse.statusText }));
      return NextResponse.json(error, { status: submitResponse.status });
    }
    const { operation_id: operationId } = await submitResponse.json();

    // 2. Poll the operation until it completes.
    const deadline = Date.now() + EXPORT_TIMEOUT_MS;
    let downloadUrl: string | null = null;
    for (;;) {
      const statusResponse = await fetch(dataplaneBankUrl(bankId, `/operations/${operationId}`), {
        headers: getDataplaneHeaders(token),
      });
      if (!statusResponse.ok) {
        const error = await statusResponse
          .json()
          .catch(() => ({ detail: statusResponse.statusText }));
        return NextResponse.json(error, { status: statusResponse.status });
      }
      const status = await statusResponse.json();
      if (status.status === "completed") {
        const storageKey = status.result_metadata?.storage_key;
        // On S3/GCS/Azure, download_url is a presigned bucket link, not a
        // dataplane path, so prefer storage_key; older dataplanes only have
        // the legacy download_url path.
        downloadUrl =
          typeof storageKey === "string" && storageKey !== ""
            ? dataplaneFileDownloadUrl(storageKey)
            : legacyDownloadUrl(status.result_metadata?.download_url);
        break;
      }
      if (status.status === "failed" || status.status === "cancelled") {
        return NextResponse.json(
          localizeApiErrorPayload(request, {
            error: status.error_message || `Export ${status.status}`,
            errorKey: "api.errors.documents.export",
          }),
          { status: 500 }
        );
      }
      if (Date.now() >= deadline) {
        return NextResponse.json(
          localizeApiErrorPayload(request, {
            error: "Export timed out",
            errorKey: "api.errors.documents.export",
          }),
          { status: 504 }
        );
      }
      await new Promise((resolve) => setTimeout(resolve, EXPORT_POLL_INTERVAL_MS));
    }

    if (!downloadUrl) {
      return NextResponse.json(
        localizeApiErrorPayload(request, {
          error: "Export completed without a download URL",
          errorKey: "api.errors.documents.export",
        }),
        { status: 500 }
      );
    }

    // 3. Download the finished archive and stream it back to the browser.
    const response = await fetch(downloadUrl, {
      headers: getDataplaneHeaders(token),
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({ detail: response.statusText }));
      return NextResponse.json(error, { status: response.status });
    }

    // Same shape as the dataplane's header: an ASCII stand-in in `filename` plus
    // the exact name in `filename*` (RFC 6266 / RFC 5987). A raw non-ASCII bank id
    // in the header threw on the Latin-1 encoding and turned the download into a 500.
    const name = `${bankId}-documents.zip`;
    // encodeURIComponent leaves ' ( ) * raw, and those are not RFC 5987 attr-chars.
    const encodedName = encodeURIComponent(name).replace(
      /['()*]/g,
      (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
    );
    return new NextResponse(response.body, {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition":
          response.headers.get("content-disposition") ||
          `attachment; filename="${name.replace(/[^A-Za-z0-9._-]/g, "_")}"; filename*=UTF-8''${encodedName}`,
      },
    });
  } catch (error) {
    console.error("Error exporting documents:", error);
    return NextResponse.json(
      localizeApiErrorPayload(request, {
        error: "Failed to export documents",
        errorKey: "api.errors.documents.export",
      }),
      { status: 500 }
    );
  }
}

/**
 * Import a transfer ZIP archive into a bank.
 * Proxies the multipart upload to POST /v1/default/banks/{bank_id}/transfer/import (mode=merge).
 */
export async function POST(request: NextRequest) {
  const denied = await requireSession(request);
  if (denied) return denied;

  const token = await dataplaneToken(request);
  try {
    const searchParams = request.nextUrl.searchParams;
    const bankId = searchParams.get("bank_id");
    if (!bankId) {
      return NextResponse.json(
        localizeApiErrorPayload(request, {
          error: "bank_id is required",
          errorKey: "api.errors.validation.bankIdRequired",
        }),
        { status: 400 }
      );
    }
    const onConflict = searchParams.get("on_conflict") || "skip";

    // Upload route: the ceiling stays HINDSIGHT_CP_MAX_UPLOAD_SIZE, not the
    // smaller JSON cap. The body is counted as formData() parses it, so a
    // chunked upload cannot slip past a Content-Length check and buffer whole.
    const upload = await readFormDataLimited(request);
    if (!upload.ok) return upload.response;
    const inForm = upload.form;
    const file = inForm.get("file");
    if (!(file instanceof Blob)) {
      return NextResponse.json(
        localizeApiErrorPayload(request, {
          error: "file is required",
          errorKey: "api.errors.validation.fileRequired",
        }),
        { status: 400 }
      );
    }

    const outForm = new FormData();
    const filename = file instanceof File ? file.name : "transfer.zip";
    outForm.append("file", file, filename);

    // mode=merge is what this dialog has always done: fold the archive's
    // documents into the bank the user is looking at.
    const suffix = `/transfer/import?mode=merge&document_conflict=${encodeURIComponent(onConflict)}`;
    const response = await fetch(dataplaneBankUrl(bankId, suffix), {
      method: "POST",
      headers: getDataplaneHeaders(token),
      body: outForm,
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({ detail: response.statusText }));
      return NextResponse.json(error, { status: response.status });
    }

    return NextResponse.json(await response.json(), { status: 200 });
  } catch (error) {
    console.error("Error importing documents:", error);
    return NextResponse.json(
      localizeApiErrorPayload(request, {
        error: "Failed to import documents",
        errorKey: "api.errors.documents.import",
      }),
      { status: 500 }
    );
  }
}
