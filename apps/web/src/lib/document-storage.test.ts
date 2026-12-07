import test from "node:test";
import assert from "node:assert/strict";
import { getObjectStorage, makeStorageKey, verifyDocumentBytes } from "./document-storage";

test("accepts a PDF with a valid header and EOF marker", async () => {
  const pdf = Buffer.from("%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n");
  assert.deepEqual(await verifyDocumentBytes(pdf, "sample.pdf"), {
    extension: "pdf",
    mimeType: "application/pdf",
  });
});

test("accepts PNG and JPEG by their file signatures", async () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x43, 0x00, 0x00]);
  assert.equal((await verifyDocumentBytes(png, "image.png"))?.extension, "png");
  assert.equal((await verifyDocumentBytes(jpeg, "image.jpg"))?.extension, "jpg");
});

test("rejects unsupported extensions and mismatched content", async () => {
  const text = Buffer.from("This is not a PDF or image.");
  assert.equal(await verifyDocumentBytes(text, "renamed.pdf"), null);
  assert.equal(await verifyDocumentBytes(text, "renamed.exe"), null);
});

test("S3 storage fails closed when bucket credentials are missing", () => {
  const keys = ["S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"];
  const previous = new Map(keys.map((key) => [key, process.env[key]]));
  for (const key of keys) delete process.env[key];

  try {
    assert.throws(() => getObjectStorage(), /إعدادات تخزين الملفات S3 غير مكتملة/);
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("S3 keys stay scoped under the client prefix and use a safe category", () => {
  const clientId = "12345678-1234-4123-8123-123456789abc";
  const key = makeStorageKey(clientId, "Legal / Case", "pdf");
  assert.match(
    key,
    new RegExp(`^clients/${clientId}/\\d{4}/Legal-Case/[0-9a-f-]{36}\\.pdf$`),
  );
});
