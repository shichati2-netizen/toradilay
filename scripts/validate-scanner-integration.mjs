import fs from "node:fs";
import assert from "node:assert/strict";
import os from "node:os";
import { PDFDocument } from "pdf-lib";
import { embedScannerImage, scannerImagePageSize } from "../src/lib/server/scan-image.ts";
import path from "node:path";
import { stageScanPages, discardLocalScanPages, readLocalScanPage } from "../src/lib/server/local-scans.ts";
import { groupHandwritingDocuments, handwritingDocumentTitle, handwritingDownloadName } from "../src/lib/handwriting-documents.ts";
import { findScanBottomEdge, findScanTopEdge } from "../src/lib/client/scan-preview-edge.ts";

const read = (file) => fs.readFileSync(file, "utf8");
const route = read("src/app/api/transcription/scan-submit/route.ts");
const store = read("src/lib/server/transcription-store.ts");
const appsScript = read("apps-script/ToraDelia_Combined_Mail_Transcription.gs");

function contains(source, pattern, message) {
  assert.match(source, pattern, message);
}

const dialog = read("src/components/ScannerHardwareDialog.tsx");
const documents = read("src/components/StudentFilesScreen.tsx");
assert.doesNotMatch(documents, /onMachineIntake|קליטה מהמכונה/, "Machine intake stays inside the scan dialog");
contains(dialog, /"machine", "כפתור המכונה"/, "The machine source remains in the scan dialog");
const nativeServices = read("electron/native-services.cjs");
const wia = read("electron/wia-scan.ps1");
const nativeWia = read("electron/NativeDuplexScan.cs");
contains(dialog, /source === "feeder" && duplex/, "The dialog disables duplex for the flatbed");
contains(dialog, /scanWithScanner\(\{ deviceId, source, duplex: scanDuplex/, "The selected source reaches Electron");
contains(nativeServices, /"-Source", source, "-Duplex"/, "The desktop bridge passes the source to the scanner");
contains(wia, /if \(\$flatbedRequested\) \{\s*\$paths = \[NativeDuplexScan\]::CaptureFlatbed/, "Flatbed uses its own WIA path");
contains(wia, /\$handling\.Value = 2/, "Legacy flatbed explicitly selects the glass");
contains(wia, /\$Source -eq "feeder" -and -not \$feederEnabled/, "An explicit feeder request cannot fall back to the glass");
contains(nativeWia, /DownloadPages\(item, directory, 1, false\)/, "Flatbed transfers a single page");

// Only initial Kitvei Daat scans add a form page.
contains(route, /const includeScanForm = !isProofread && !hiSichosi;\s*if \(includeScanForm\) await appendScanFormPage/, "Only initial Kitvei Daat scans add the form");
contains(route, /mergedPdf\.getPageCount\(\) - \(includeScanForm \? 1 : 0\)/, "A scan without a form keeps its full page count");
contains(route, /if \(hiSichosi && isProofread\) return rejectSubmission/, "Hi Sichosi rejects proofreading submissions");
contains(route, /purpose:\s*isProofread\s*\?\s*["']proofread["']\s*:\s*["']initial["']/, "Scan purpose must be explicit");
contains(route, /targetFileId:\s*isProofread\s*\?\s*proofreadTargetFileId\s*:\s*undefined/, "Proofreading target ID must be recorded");
contains(route, /targetFileName:\s*documentName/, "Initial and proofread scans must retain the stable document base name");

// Local request tracking must retain the metadata until result correlation is implemented.
contains(store, /purpose\?:\s*["']initial["']\s*\|\s*["']proofread["']/, "Request store must support scan purpose");
contains(store, /targetFileId\?:\s*string/, "Request store must retain target file ID");
contains(store, /targetFileName\?:\s*string/, "Request store must retain target file name");

// Titles can contain version words. Only a version suffix changes the group or active preview.
const file = (id, name, mimeType, modifiedTime = "") => ({ id, name, mimeType, modifiedTime });
const pdf = "application/pdf";
const word = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const groups = groupHandwritingDocuments([
  file("scan", "דוח הגהה 4 - סריקה.pdf", pdf),
  file("word", "דוח הגהה 4 - תמלול ראשוני.docx", word),
  file("proof2", "דוח הגהה 4 הגהה 2.pdf", pdf, "2026-12-01"),
  file("proof10", "דוח הגהה 4 (הגהה 10).pdf", pdf, "2026-11-30"),
  file("other", "כללי הגהה במסמכים.pdf", pdf),
]);
assert.equal(groups.length, 2);
const groupedScan = groups.find(({ title }) => title === "דוח הגהה 4");
assert.equal(groupedScan?.activeFile.id, "proof10");
assert.equal(groupedScan?.proofreadPdf?.id, "proof10");
assert.equal(groupedScan?.wordFile?.id, "word");
const hiSichosiDocuments = groupHandwritingDocuments([
  file("word", "מחברת - תמלול ראשוני.docx", word),
  file("corrected", "מחברת - דף מוגה גרסה 2.docx", word),
  file("proof", "מחברת - דף הגהה 2.pdf", pdf),
  file("legacy", "מחברת - הגהה 1.pdf", pdf),
  file("proofOnly", "ספר - דף הגהה 1.pdf", pdf),
  file("unrelated", "כללי הגהה במסמכים.pdf", pdf),
  file("uploading", "kitvei-hi-sichosi-1a2b3c-0.pending", word),
], { includeProofreadVersions: false });
assert.equal(hiSichosiDocuments.length, 2);
const hiSichosiDocument = hiSichosiDocuments.find(({ title }) => title === "מחברת");
assert.equal(hiSichosiDocument?.activeFile.id, "word");
assert.equal(hiSichosiDocument?.regularFile?.id, "word");
assert.equal(hiSichosiDocument?.proofreadPdf, undefined);
assert.equal(groups.find(({ title }) => title === "כללי הגהה במסמכים")?.activeVersion, "other");
assert.equal(groupHandwritingDocuments([file("scan", "מסמך - סריקה.pdf", pdf)]).length, 0);
assert.equal(groupHandwritingDocuments([
  file("scan", "מסמך - סריקה.pdf", pdf),
  file("word", "מסמך - תמלול ראשוני.docx", word),
]).at(0)?.activeFile.id, "word");

contains(appsScript, /const subject = hiSichosi \? studentId : '';\s*const bodyText = '';/, "Only Hi Sichosi scanner mail uses the student ID as subject");
contains(appsScript, /\[senders\.audioModel1,\s*senders\.audioModel2\]/, "The mail reply processor serves audio");
assert.ok(!appsScript.includes("processHandwritingReplies_"), "Handwriting results arrive directly in Drive");

// Apps Script must retain metadata locally without changing the OCR vendor email contract.
assert.ok(appsScript.includes("purpose: purpose"), "Apps Script must persist request purpose");
assert.ok(appsScript.includes("targetFileId: targetFileId"), "Apps Script must persist target file ID");
assert.ok(appsScript.includes("targetFileName: targetFileName"), "Apps Script must persist target file name");
assert.ok(appsScript.includes("value.request && typeof value.request === 'object'"), "New request metadata must be an object");
assert.ok(appsScript.includes("existingRequest"), "Request metadata must survive later OCR status updates");

const versionFiles = [
  file("original", "כותרת - סריקה.pdf", "application/pdf"),
  file("transcription", "כותרת(תמלול ראשוני).docx", "application/msword"),
  file("proof-two", "הגהה 2 - כותרת.pdf", "application/pdf"),
  file("proof-ten", "כותרת — הגהה #10.pdf", "application/pdf"),
  file("word-proof", "כותרת - הגהה 11.docx", "application/msword"),
];
const [versions] = groupHandwritingDocuments(versionFiles);
assert.equal(groupHandwritingDocuments(versionFiles).length, 1);
assert.equal(versions.activeFile.id, "proof-ten");
assert.equal(versions.wordFile.id, "transcription");
assert.equal(versions.scanPdf?.id, "original");
assert.equal(versions.proofreadNumber, 10);

const work = "2026-12-01 - מסמך לדוגמה";
const modernFiles = [
  file("modern-scan", work + " - סריקה.pdf", pdf),
  file("modern-initial", work + " - תמלול ראשוני.docx", word),
  file("sheet-1", work + " - דף הגהה 1.pdf", pdf),
  file("sheet-9", work + " - דף הגהה 9.pdf", pdf, "2026-12-01"),
  file("sheet-10", work + " - דף הגהה 10.pdf", pdf, "2026-11-30"),
  file("corrected-2", work + " - דף מוגה, גירסא 2.docx", word, "2026-12-01"),
  file("corrected-11", work + " - דף מוגה, גירסא 11.docx", word, "2026-11-30"),
];
const modern = groupHandwritingDocuments(modernFiles);
assert.equal(modern.length, 1);
assert.equal(modern[0].title, work);
assert.equal(modern[0].activeFile.id, "corrected-11");
assert.equal(modern[0].regularFile.id, "corrected-11");
assert.equal(modern[0].proofreadPdf.id, "sheet-10");
assert.equal(modern[0].wordFile.id, "modern-initial");
assert.equal(modern[0].downloadWordFile.id, "corrected-11");
const [newerPdf] = groupHandwritingDocuments([
  ...modernFiles,
  file("corrected-12-pdf", work + " - דף מוגה, גירסא 12.pdf", pdf),
]);
assert.equal(newerPdf.regularFile.id, "corrected-12-pdf");
assert.equal(newerPdf.downloadWordFile.id, "corrected-11");
assert.equal(modern[0].scanPdf.id, "modern-scan");
assert.equal(handwritingDocumentTitle(modern[0].activeFile.name), work);

const beforeCorrection = groupHandwritingDocuments(modernFiles.slice(0, 5));
assert.equal(beforeCorrection[0].activeFile.id, "modern-initial");
assert.equal(beforeCorrection[0].regularFile.id, "modern-initial");
assert.equal(beforeCorrection[0].downloadWordFile.id, "modern-initial");
assert.equal(beforeCorrection[0].proofreadPdf.id, "sheet-10");
assert.equal(groupHandwritingDocuments([modernFiles[0], modernFiles[2]]).length, 0);
assert.equal(groupHandwritingDocuments([
  ...modernFiles,
  file("other-day", "2026-12-02 - מסמך לדוגמה - תמלול ראשוני.docx", word),
]).length, 2);


assert.equal(handwritingDownloadName(modernFiles[6]), work + ".docx");
assert.equal(handwritingDownloadName(file("google", work + " - תמלול ראשוני", "application/vnd.google-apps.document")), work + ".docx");
const colliding = groupHandwritingDocuments([
  ...modernFiles,
  file("duplicate-initial", work + " - תמלול ראשוני.docx", word),
]);
assert.ok(colliding.length > 1);
for (const document of colliding) {
  assert.equal(document.ambiguous, true);
  for (const action of [document.regularFile, document.downloadWordFile, document.proofreadPdf]) {
    if (action) assert.equal(action.id, document.activeFile.id);
  }
}
assert.ok(route.includes('action: hiSichosi ? "hi-sichosi-scan-submit" : "send"') && !route.includes("archivedFileId"));

const scanHeader = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0,
  1, 2, 1, 1, 44, 1, 44, 0, 0,
]);
assert.deepEqual(scannerImagePageSize(scanHeader, 2550, 3300), [612, 792]);
scanHeader[13] = 2;
scanHeader.writeUInt16BE(100, 14);
scanHeader.writeUInt16BE(100, 16);
assert.deepEqual(scannerImagePageSize(scanHeader, 2540, 2540), [720, 720]);
scanHeader[13] = 0;
const [fallbackWidth, fallbackHeight] = scannerImagePageSize(scanHeader, 2550, 3300);
assert.ok(Math.abs(fallbackWidth / fallbackHeight - 2550 / 3300) < 0.0001 && fallbackWidth <= 595.28);

const previewWidth = 320;
const previewHeight = 500;
const preview = new Uint8ClampedArray(previewWidth * previewHeight * 4).fill(255);
const setPreviewPixel = (x, y, value) => {
  const i = 4 * (y * previewWidth + x);
  preview.fill(value, i, i + 3);
};
assert.equal(findScanBottomEdge(preview, previewWidth, previewHeight), previewHeight);
for (let x = 9; x < previewWidth - 9; x++) {
  setPreviewPixel(x, 410 + Math.floor(x / 160), 195);
}
const previewEdge = findScanBottomEdge(preview, previewWidth, previewHeight);
assert.ok(previewEdge >= 404 && previewEdge < 410);
setPreviewPixel(20, 460, 65);
assert.equal(findScanBottomEdge(preview, previewWidth, previewHeight), previewHeight);

preview.fill(255);
assert.equal(findScanTopEdge(preview, previewWidth, previewHeight), 0);
for (let x = 9; x < previewWidth - 9; x++) setPreviewPixel(x, 48 + Math.floor(x / 160), 186);
assert.equal(findScanTopEdge(preview, previewWidth, previewHeight), 0, "Preserve a ruled line on a white page");
for (let y = 65; y < 95; y++) {
  for (let x = 9; x < previewWidth - 9; x++) setPreviewPixel(x, y, 233);
}
assert.ok(findScanTopEdge(preview, previewWidth, previewHeight) >= 60, "Remove the seam above a visibly separate sheet");
for (let x = 25; x < 50; x++) setPreviewPixel(x, 29, 65);
assert.equal(findScanTopEdge(preview, previewWidth, previewHeight), 0, "Preserve visible content above a possible seam");

const dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "scanner-staging-test-"));
const previousDataDirectory = process.env.KIOSK_DATA_DIR;
process.env.KIOSK_DATA_DIR = dataDirectory;
try {
  const studentId = "000000001";
  const requestId = "11111111-0000-4000-8000-000000000000";
  const pages = ["fixture-page-one", "fixture-page-two"].map((text) => ({
    mimeType: "image/jpeg", base64: Buffer.from(text).toString("base64"),
  }));
  const [first, second] = await stageScanPages(studentId, requestId, pages);
  assert.deepEqual(await stageScanPages(studentId, requestId, pages), [first, second]);
  assert.equal((await readLocalScanPage(studentId, second.id))?.buffer.toString(), "fixture-page-two");
  assert.equal(await readLocalScanPage("000000002", first.id), null);
  await assert.rejects(stageScanPages(studentId, requestId, pages.toReversed()));
  await discardLocalScanPages(studentId, [first.id, second.id]);
  assert.equal(await readLocalScanPage(studentId, first.id), null);
} finally {
  if (previousDataDirectory === undefined) delete process.env.KIOSK_DATA_DIR;
  else process.env.KIOSK_DATA_DIR = previousDataDirectory;
  fs.rmSync(dataDirectory, { recursive: true, force: true });
}

const jpeg = Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAADAAIDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AL+AD//Z", "base64");
// A pooled scan can have a nonzero offset, even though its first visible byte is the JPEG header.
const backing = Buffer.alloc(jpeg.length + 7);
jpeg.copy(backing, 7);
const padded = backing.subarray(7);
const imageDocument = await PDFDocument.create();
await assert.rejects(imageDocument.embedJpg(padded), /SOI not found in JPEG/);
const embedded = await embedScannerImage(imageDocument, padded);
assert.deepEqual([embedded.width, embedded.height], [2, 3]);
const imagePage = imageDocument.addPage([embedded.width, embedded.height]);
imagePage.drawImage(embedded);
const reloaded = await PDFDocument.load(await imageDocument.save());
assert.equal(reloaded.getPageCount(), 1);
assert.throws(() => embedScannerImage(imageDocument, Buffer.from("BM")), /JPEG or PNG signature/);

console.log("Scanner integration invariants validated.");
