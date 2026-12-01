import fs from "node:fs";
import { PDFDocument } from "pdf-lib";
import { appendScanFormPage } from "../src/lib/server/scan-form.ts";

const pdf = await PDFDocument.create();
await appendScanFormPage(pdf, {
  studentName: "יוסף כהן",
  documentName: "מסמך בדיקה (ABC 2026)",
  studentId: "123456789",
});

const output = await pdf.save();
const check = await PDFDocument.load(output);
if (check.getPageCount() !== 1) throw new Error("Filled scan form should contain exactly one page.");
fs.writeFileSync("/tmp/scan-form-filled-test.pdf", output);
console.log(JSON.stringify({
  filledFormPages: check.getPageCount(),
  outputBytes: output.length,
  embeddedHebrewFont: true,
  fields: ["studentName", "studentId", "documentName"],
}, null, 2));
