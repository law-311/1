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

export type VerifiedDocumentType = { extension: "pdf" | "jpg" | "png" | "docx" | "xlsx"; mimeType: string };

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
  const detected = await fileTypeFromBuffer(bytes);
  if (extension === "pdf" && detected?.mime === "application/pdf") return { extension: "pdf", mimeType: "application/pdf" };
  if ((extension === "jpg" || extension === "jpeg") && detected?.mime === "image/jpeg") return { extension: "jpg", mimeType: "image/jpeg" };
  if (extension === "png" && detected?.mime === "image/png") return { extension: "png", mimeType: "image/png" };
  if (extension === "docx" && detected?.ext === "zip" && inspectOfficeContainer(bytes, "docx")) {
    return { extension: "docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };
  }
  if (extension === "xlsx" && detected?.ext === "zip" && inspectOfficeContainer(bytes, "xlsx")) {
    return { extension: "xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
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
