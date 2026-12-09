import { S3Client } from "@aws-sdk/client-s3";
import { fileTypeFromBuffer } from "file-type";
import { createHash, randomUUID } from "node:crypto";

export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;
export const SIGNED_DOWNLOAD_SECONDS = 300;

let client: S3Client | undefined;

export function getObjectStorage() {
  const endpoint = process.env.S3_ENDPOINT;
  const region = process.env.S3_REGION || "us-east-1";
  const bucket = process.env.S3_BUCKET;
  const accessKeyId = process.env.S3_ACCESS_KEY_ID;
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY;
  if (!bucket || !accessKeyId || !secretAccessKey) {
    throw new Error("إعدادات تخزين الملفات S3 غير مكتملة");
  }
  client ??= new S3Client({
    region,
    ...(endpoint ? { endpoint } : {}),
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true" || Boolean(endpoint),
    credentials: { accessKeyId, secretAccessKey },
  });
  return { client, bucket };
}

export type VerifiedDocumentType = { extension: "pdf" | "jpg" | "png" | "docx" | "xlsx" | "zip" | "doc" | "xls"; mimeType: string };

/**
 * Structural validation for generic ZIP archives: bounds entry count,
 * rejects encrypted entries and path traversal, and caps the expanded
 * size / ratio to harden against decompression bombs.
 */
function inspectZipContainer(bytes: Buffer): boolean {
  const FILENAME_MAX = 512;
  const TOTAL_MAX = 100 * 1024 * 1024;
  const RATIO_MAX = 100;
  if (bytes.length < 22 || bytes.readUInt32LE(bytes.length - 22) !== 0x06054b50) return false;
  let pointer = 0;
  const entryCount = bytes.readUInt16LE(bytes.length - 12);
  if (entryCount === 0 || entryCount > 2000) return false;
  let total: number | null = null;
  for (let index = 0; index < entryCount; index++) {
    if (pointer + 30 > bytes.length || bytes.readUInt32LE(pointer) !== 0x04034b50) return false;
    const flags = bytes.readUInt16LE(pointer + 6);
    if (flags & 0x01) return false; // encrypted
    const compressedSize = bytes.readUInt32LE(pointer + 18);
    const originalSize = bytes.readUInt32LE(pointer + 22);
    const nameLength = bytes.readUInt16LE(pointer + 26);
    const extraLength = bytes.readUInt16LE(pointer + 28);
    if (nameLength === 0 || nameLength > FILENAME_MAX || pointer + 30 + nameLength > bytes.length) return false;
    const name = bytes.subarray(pointer + 30, pointer + 30 + nameLength).toString("utf8");
    if (name.includes("\\") || name.includes("..") || name.startsWith("/") || /^[a-zA-Z]:/.test(name)) return false;
    total = (total ?? 0) + originalSize;
    if (total > TOTAL_MAX) return false;
    if (compressedSize > 0 && originalSize / compressedSize > RATIO_MAX) return false;
    pointer += 30 + nameLength + extraLength + compressedSize;
  }
  return true;
}

function inspectOfficeContainer(bytes: Buffer, kind: "docx" | "xlsx"): boolean {
  if (bytes.length < 22) return false;
  let endRecord = -1;
  const lowerBound = Math.max(0, bytes.length - 65_557);
  for (let i = bytes.length - 22; i >= lowerBound; i -= 1) {
    if (bytes.readUInt32LE(i) === 0x06054b50) { endRecord = i; break; }
  }
  if (endRecord < 0) return false;
  const entries = bytes.readUInt16LE(endRecord + 10);
  const directorySize = bytes.readUInt32LE(endRecord + 12);
  let offset = bytes.readUInt32LE(endRecord + 16);
  if (entries < 2 || entries > 2000 || directorySize === 0xffffffff || offset === 0xffffffff) return false;
  if (offset + directorySize > endRecord) return false;
  let totalExpanded = 0;
  let hasContentTypes = false;
  let hasMainPart = false;
  for (let i = 0; i < entries; i += 1) {
    if (offset + 46 > bytes.length || bytes.readUInt32LE(offset) !== 0x02014b50) return false;
    const flags = bytes.readUInt16LE(offset + 8);
    const compressedSize = bytes.readUInt32LE(offset + 20);
    const expandedSize = bytes.readUInt32LE(offset + 24);
    const nameLength = bytes.readUInt16LE(offset + 28);
    const extraLength = bytes.readUInt16LE(offset + 30);
    const commentLength = bytes.readUInt16LE(offset + 32);
    if ((flags & 1) !== 0 || nameLength === 0 || offset + 46 + nameLength + extraLength + commentLength > bytes.length) return false;
    const name = bytes.toString("utf8", offset + 46, offset + 46 + nameLength);
    if (name.startsWith("/") || name.split("/").includes("..") || name.includes("\\") || name.toLowerCase().includes("vbaproject.bin")) return false;
    if (expandedSize > 100 * 1024 * 1024 || (compressedSize > 0 && expandedSize / compressedSize > 100)) return false;
    totalExpanded += expandedSize;
    if (totalExpanded > 100 * 1024 * 1024) return false;
    if (name === "[Content_Types].xml") hasContentTypes = true;
    if (kind === "docx" && name === "word/document.xml") hasMainPart = true;
    if (kind === "xlsx" && name === "xl/workbook.xml") hasMainPart = true;
    if (name.startsWith("word/embeddings/") || name.startsWith("xl/externalLinks/")) return false;
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return hasContentTypes && hasMainPart;
}

export async function verifyDocumentBytes(bytes: Buffer, originalName: string): Promise<VerifiedDocumentType | null> {
  const extension = originalName.toLowerCase().split(".").pop();
  if (bytes.length < 8) return null;
  const detected = await fileTypeFromBuffer(bytes);

  // PDF headers are permitted within the first 1,024 bytes by the file format.
  // Requiring the closing marker as well avoids accepting arbitrary text renamed to .pdf.
  const pdfHeader = bytes.subarray(0, Math.min(bytes.length, 1024)).includes(Buffer.from("%PDF-"));
  const pdfTail = bytes.subarray(Math.max(0, bytes.length - 2048)).includes(Buffer.from("%%EOF"));
  if (extension === "pdf" && (detected?.mime === "application/pdf" || (pdfHeader && pdfTail))) {
    return { extension: "pdf", mimeType: "application/pdf" };
  }

  const jpegSignature = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if ((extension === "jpg" || extension === "jpeg") && (detected?.mime === "image/jpeg" || jpegSignature)) {
    return { extension: "jpg", mimeType: "image/jpeg" };
  }
  const pngSignature = bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (extension === "png" && (detected?.mime === "image/png" || pngSignature)) {
    return { extension: "png", mimeType: "image/png" };
  }

  const zipSignature = bytes[0] === 0x50 && bytes[1] === 0x4b
    && [0x03, 0x05, 0x07].includes(bytes[2]) && [0x04, 0x06, 0x08].includes(bytes[3]);
  if (extension === "docx" && (detected?.ext === "zip" || zipSignature) && inspectOfficeContainer(bytes, "docx")) {
    return { extension: "docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };
  }
  if (extension === "xlsx" && (detected?.ext === "zip" || zipSignature) && inspectOfficeContainer(bytes, "xlsx")) {
    return { extension: "xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
  }

  // ZIP archives: same containment discipline as Office containers (entry
  // count, encrypted entries, path traversal, expansion ratio). Files are
  // stored as-is; the portal does not extract them (see README limitations).
  if (extension === "zip" && (detected?.ext === "zip" || zipSignature) && inspectZipContainer(bytes)) {
    return { extension: "zip", mimeType: "application/zip" };
  }

  // Legacy OLE2 containers (old .doc / .xls): verify the OLE signature only.
  // Limitation (documented): binary office documents are not content-validated
  // or converted server-side; they are stored and downloaded as-is, so
  // rendering depends on the viewer's software. Prefer .docx/.xlsx.
  const oleSignature = bytes.subarray(0, 8).equals(
    Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
  );
  if (extension === "doc" && oleSignature) {
    return { extension: "doc", mimeType: "application/msword" };
  }
  if (extension === "xls" && oleSignature) {
    return { extension: "xls", mimeType: "application/vnd.ms-excel" };
  }
  return null;
}

export function cleanOriginalName(value: string): string {
  const cleaned = value.replace(/[\\/\\x00-\\x1f\\x7f]/g, "_").trim().slice(0, 180);
  return cleaned || "document";
}

export function makeStorageKey(clientId: string, category: string, extension: string): string {
  const year = new Date().getUTCFullYear();
  const safeCategory = category.normalize("NFKD").replace(/[^a-zA-Z0-9_-]/g, "-").replace(/-+/g, "-").slice(0, 40) || "general";
  return `clients/${clientId}/${year}/${safeCategory}/${randomUUID()}.${extension}`;
}

export function sha256Hex(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}
