import bidiFactory from "bidi-js";
import { readFile } from "node:fs/promises";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb } from "pdf-lib";

export type ScanFormFields = {
  studentName: string;
  studentId: string;
  documentName: string;
};

const bidi = bidiFactory();
const graphemes = new Intl.Segmenter("he", { granularity: "grapheme" });

function visualClusters(text: string): string[] {
  const levels = bidi.getEmbeddingLevels(text, "rtl");
  const clusterAt = new Map<number, { index: number; text: string }>();
  for (const { index, segment } of graphemes.segment(text)) {
    const first = levels.levels[index] & 1 ? bidi.getMirroredCharacter(segment[0]) : null;
    const cluster = { index, text: first ? first + segment.slice(1) : segment };
    for (let offset = index; offset < index + segment.length; offset++) clusterAt.set(offset, cluster);
  }
  const seen = new Set<number>();
  return bidi.getReorderedIndices(text, levels).flatMap((offset) => {
    const cluster = clusterAt.get(offset);
    if (!cluster || seen.has(cluster.index)) return [];
    seen.add(cluster.index);
    return [cluster.text];
  });
}

function drawRtlFit(
  page: ReturnType<PDFDocument["getPages"]>[number],
  font: Awaited<ReturnType<PDFDocument["embedFont"]>>,
  value: string,
  rightX: number,
  baselineY: number,
  maxWidth: number,
  preferredSize: number,
) {
  // Draw visual clusters separately so fontkit does not reverse the whole line again.
  const clusters = visualClusters(value.trim());
  const measure = (size: number) => clusters.map((cluster) => font.widthOfTextAtSize(cluster, size));
  let size = preferredSize;
  let widths = measure(size);
  let width = widths.reduce((sum, advance) => sum + advance, 0);
  if (width > maxWidth) {
    size *= maxWidth / width;
    widths = measure(size);
    width = widths.reduce((sum, advance) => sum + advance, 0);
  }
  let x = rightX - width;
  for (const [index, cluster] of clusters.entries()) {
    if (cluster.trim()) page.drawText(cluster, { x, y: baselineY, size, font, color: rgb(0.08, 0.08, 0.08) });
    x += widths[index];
  }
}

export async function appendScanFormPage(pdf: PDFDocument, fields: ScanFormFields): Promise<void> {
  const publicDir = path.join(process.cwd(), "public");
  const [templateBytes, fontBytes] = await Promise.all([
    readFile(path.join(publicDir, "טופס סריקה.pdf")),
    readFile(path.join(publicDir, "fonts", "NotoSansHebrew.ttf")),
  ]);

  const template = await PDFDocument.load(templateBytes, { updateMetadata: false });
  if (template.getPageCount() !== 1) throw new Error("טופס הסריקה חייב להכיל עמוד אחד.");
  pdf.registerFontkit(fontkit);
  const [coverPage] = await pdf.copyPages(template, [0]);
  pdf.addPage(coverPage);
  const font = await pdf.embedFont(fontBytes, { subset: true });

  // Coordinates measured from the supplied A4 scan form (595 × 842 pt).
  drawRtlFit(coverPage, font, fields.studentName, 542, 620, 480, 17);
  drawRtlFit(coverPage, font, fields.documentName, 542, 461, 225, 15);

  const id = fields.studentId.replace(/\D/g, "");
  if (!/^\d{9}$/.test(id)) throw new Error("מספר הזהות בטופס הסריקה אינו תקין.");
  const rightmostCellCenter = 535.2;
  const cellSpacing = 35.4;
  const digitSize = 16;
  for (let index = 0; index < id.length; index += 1) {
    const digit = id[index];
    const width = font.widthOfTextAtSize(digit, digitSize);
    coverPage.drawText(digit, {
      x: rightmostCellCenter - (id.length - 1 - index) * cellSpacing - width / 2,
      y: 538,
      size: digitSize,
      font,
      color: rgb(0.08, 0.08, 0.08),
    });
  }
}
