import type { PDFDocument } from "pdf-lib";

export function embedScannerImage(pdf: PDFDocument, buffer: Buffer) {
  const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buffer.subarray(0, pngSignature.length).equals(pngSignature)) {
    return pdf.embedPng(buffer);
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    // pdf-lib reads JPEG metadata from the start of the backing ArrayBuffer.
    // Node Buffers can be slices of a larger pooled allocation.
    return pdf.embedJpg(Uint8Array.from(buffer));
  }
  throw new Error("The scanned image does not have a JPEG or PNG signature.");
}
