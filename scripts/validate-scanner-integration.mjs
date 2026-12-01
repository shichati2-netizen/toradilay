import fs from "node:fs";
import assert from "node:assert/strict";

const read = (file) => fs.readFileSync(file, "utf8");
const route = read("src/app/api/transcription/scan-submit/route.ts");
const store = read("src/lib/server/transcription-store.ts");
const screen = read("src/components/StudentFilesScreen.tsx");
const appsScript = read("apps-script/ToraDelia_Combined_Mail_Transcription.gs");

function contains(source, pattern, message) {
  assert.match(source, pattern, message);
}

// Initial scans add the form; proofreading scans must not.
contains(route, /if\s*\(!isProofread\)\s*await appendScanFormPage/, "Initial scan form must be omitted for proofreading");
contains(route, /purpose:\s*isProofread\s*\?\s*["']proofread["']\s*:\s*["']initial["']/, "Scan purpose must be explicit");
contains(route, /targetFileId:\s*isProofread\s*\?\s*proofreadTargetFileId\s*:\s*undefined/, "Proofreading target ID must be recorded");
contains(route, /targetFileName:\s*isProofread\s*\?\s*documentName\s*:\s*undefined/, "Proofreading target name must be recorded");

contains(route, /targetFileName:\s*documentName/, "Initial and proofread scans must retain the stable document base name");

// Local request tracking must retain the metadata until result correlation is implemented.
contains(store, /purpose\?:\s*["']initial["']\s*\|\s*["']proofread["']/, "Request store must support scan purpose");
contains(store, /targetFileId\?:\s*string/, "Request store must retain target file ID");
contains(store, /targetFileName\?:\s*string/, "Request store must retain target file name");

// The document screen groups version suffixes and selects the highest proofread number.
contains(screen, /סריקה\|תמלול\\s\*ראשוני\|הגהה/, "Document grouping must recognize scan/transcription/proofread suffixes");
contains(screen, /versionNumber\(b\)\s*-\s*versionNumber\(a\)/, "Latest proofread version must be selected by version number");

// Guardrail: do not silently change the OCR vendor's attachment-only mail contract,
// or start routing handwriting replies through the audio/student-ID processor.
contains(appsScript, /const subject = '';\s*const bodyText = '';/, "OCR vendor mail format must remain attachment-only until verified");
contains(appsScript, /\[senders\.audioModel1,\s*senders\.audioModel2\]/, "Handwriting replies must stay out of the audio reply processor until safe correlation exists");

// Apps Script must retain metadata locally without changing the OCR vendor email contract.
assert.ok(appsScript.includes("purpose: purpose"), "Apps Script must persist request purpose");
assert.ok(appsScript.includes("targetFileId: targetFileId"), "Apps Script must persist target file ID");
assert.ok(appsScript.includes("targetFileName: targetFileName"), "Apps Script must persist target file name");
assert.ok(appsScript.includes("if (value.request && typeof value.request === 'object')"), "Request metadata must be stored only when supplied");
assert.ok(appsScript.includes("existingRequest"), "Request metadata must survive later OCR status updates");

console.log("Scanner integration invariants validated.");
