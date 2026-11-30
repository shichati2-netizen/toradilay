import fs from "node:fs";
import { PDFDocument, rgb } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";

const templateBytes = fs.readFileSync("public/טופס סריקה.pdf");
const fontBytes = fs.readFileSync("public/fonts/NotoSansHebrew.ttf");
const pdf = await PDFDocument.create();
pdf.registerFontkit(fontkit);
const template = await PDFDocument.load(templateBytes);
const [page] = await pdf.copyPages(template, [0]);
pdf.addPage(page);
const font = await pdf.embedFont(fontBytes, { subset: true });

function visualRtl(value) {
  return value.split(/(\s+)/).reverse()
    .map((part) => /[\u0590-\u05ff]/.test(part) ? [...part].reverse().join("") : part)
    .join("");
}
function drawFit(value, rightX, baselineY, maxWidth, preferredSize) {
  const text = visualRtl(value);
  let size = preferredSize;
  while (size > 8 && font.widthOfTextAtSize(text, size) > maxWidth) size -= 0.5;
  page.drawText(text, {
    x: rightX - font.widthOfTextAtSize(text, size),
    y: baselineY,
    size,
    font,
    color: rgb(0.08, 0.08, 0.08),
  });
}

// Sample Hebrew data is used only in this CI validation artifact.
drawFit("יוסף כהן", 540, 620, 475, 17);
drawFit("מסמך בדיקה", 540, 458, 220, 15);
const id = "123456789";
for (let index = 0; index < id.length; index += 1) {
  const digit = id[index];
  const size = 16;
  const width = font.widthOfTextAtSize(digit, size);
  page.drawText(digit, {
    x: 535 - index * 35.2 - width / 2,
    y: 535,
    size,
    font,
    color: rgb(0.08, 0.08, 0.08),
  });
}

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
