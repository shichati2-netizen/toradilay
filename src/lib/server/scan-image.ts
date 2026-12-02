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

function jpegDensity(buffer: Buffer) {
  if (buffer[0] !== 0xff || buffer[1] !== 0xd8) return null;
  let marker = 2;
  while (marker + 4 <= buffer.length && buffer[marker] === 0xff) {
    const type = buffer[marker + 1];
    if (type === 0xda || type === 0xd9) break;
    if (type === 0xff) {
      marker++;
      continue;
    }
    const length = buffer.readUInt16BE(marker + 2);
    if (length < 2 || marker + length + 2 > buffer.length) break;
    if (type === 0xe0 && length >= 16 && buffer.toString("ascii", marker + 4, marker + 9) === "JFIF\0") {
      const units = buffer[marker + 11];
      if (units !== 1 && units !== 2) break;
      const multiplier = units === 2 ? 2.54 : 1;
      const x = buffer.readUInt16BE(marker + 12) * multiplier;
      const y = buffer.readUInt16BE(marker + 14) * multiplier;
      if (x >= 50 && y >= 50 && x <= 2400 && y <= 2400) return { x, y };
      break;
    }
    marker += length + 2;
  }
  return null;
}

export function scannerImagePageSize(buffer: Buffer, width: number, height: number): [number, number] {
  const density = jpegDensity(buffer);
  if (density) {
    const physicalWidth = 72 * width / density.x;
    const physicalHeight = 72 * height / density.y;
    if (Math.max(physicalWidth, physicalHeight) <= 18 * 72) return [physicalWidth, physicalHeight];
  }
  // Without trustworthy density metadata, retain the complete image and its
  // aspect ratio with an A4-sized PDF page rather than interpreting pixels as points.
  const factor = Math.min(595.28 / Math.min(width, height), 841.89 / Math.max(width, height));
  return [width * factor, height * factor];
}
