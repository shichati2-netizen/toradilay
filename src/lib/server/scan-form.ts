import { readFile } from "node:fs/promises";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb } from "pdf-lib";

export type ScanFormFields = {
  studentName: string;
  studentId: string;
  documentName: string;
};

function toVisualRtl(value: string): string {
  return value
    .split(/(\s+)/)
    .reverse()
    .map((part) => /[\u0590-\u05ff]/.test(part) ? [...part].reverse().join("") : part)
    .join("");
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
  const visualText = toVisualRtl(value.trim());
  let size = preferredSize;
  while (size > 8 && font.widthOfTextAtSize(visualText, size) > maxWidth) size -= 0.5;
  const width = font.widthOfTextAtSize(visualText, size);
  page.drawText(visualText, {
    x: rightX - width,
    y: baselineY,
    size,
    font,
    color: rgb(0.08, 0.08, 0.08),
  });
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
  drawRtlFit(coverPage, font, fields.studentName, 540, 620, 475, 17);
  drawRtlFit(coverPage, font, fields.documentName, 540, 458, 220, 15);

  const id = fields.studentId.replace(/\D/g, "");
  if (!/^\d{9}$/.test(id)) throw new Error("מספר הזהות בטופס הסריקה אינו תקין.");
  const firstCellCenter = 535;
  const cellSpacing = 35.2;
  const digitSize = 16;
  for (let index = 0; index < id.length; index += 1) {
    const digit = id[index];
    const width = font.widthOfTextAtSize(digit, digitSize);
    coverPage.drawText(digit, {
      x: firstCellCenter - index * cellSpacing - width / 2,
      y: 535,
      size: digitSize,
      font,
      color: rgb(0.08, 0.08, 0.08),
    });
  }
}
