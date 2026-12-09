/**
 * Document anti-virus scan hook.
 *
 * Status: structure prepared and called on every upload, but real scanning
 * requires an external service that is not configured in this environment.
 * - ANTIVIRUS_ENABLED=true plus ANTIVIRUS_API_URL and ANTIVIRUS_API_KEY:
 *   the file bytes are posted to the configured scan endpoint. The endpoint
 *   must answer JSON such as { "clean": true } or { "clean": false, ... }.
 * - Otherwise (default): only the structural checks in
 *   document-storage.ts apply, and uploads carry a documented
 *   `antivirusScan: "structural_only"` note in the audit trail.
 *
 * Never log file bytes or secrets. Failures of the external service fail
 * closed (the upload is rejected) when the service is configured.
 */

export type AntivirusResult =
  | { status: "structural_only"; reason: string }
  | { status: "clean" }
  | { status: "infected"; detail: string };

export function isAntivirusConfigured(): boolean {
  return process.env.ANTIVIRUS_ENABLED === "true"
    && Boolean(process.env.ANTIVIRUS_API_URL)
    && Boolean(process.env.ANTIVIRUS_API_KEY);
}

export async function scanDocumentFile(input: {
  bytes: Buffer;
  fileName: string;
  mimeType: string;
}): Promise<AntivirusResult> {
  if (!isAntivirusConfigured()) {
    return {
      status: "structural_only",
      reason: "External antivirus service is not configured (ANTIVIRUS_API_URL/KEY unset); structural validation applied.",
    };
  }
  const apiUrl = process.env.ANTIVIRUS_API_URL!;
  const apiKey = process.env.ANTIVIRUS_API_KEY!;
  const body = new FormData();
  body.set("file", new Blob([new Uint8Array(input.bytes)], { type: input.mimeType }), input.fileName);
  let response: Response;
  try {
    response = await fetch(apiUrl, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(60000),
    });
  } catch {
    throw new Error("ANTIVIRUS_SCANNER_UNREACHABLE");
  }
  if (!response.ok) throw new Error(`ANTIVIRUS_SCANNER_FAILED:${response.status}`);
  let payload: { clean?: boolean; infected?: boolean; reason?: string; detail?: string };
  try {
    payload = await response.json() as typeof payload;
  } catch {
    throw new Error("ANTIVIRUS_SCANNER_INVALID_RESPONSE");
  }
  if (payload.clean === true || payload.infected === false) return { status: "clean" };
  if (payload.clean === false || payload.infected === true) {
    return { status: "infected", detail: String(payload.detail || payload.reason || "infected") };
  }
  throw new Error("ANTIVIRUS_SCANNER_INVALID_RESPONSE");
}
