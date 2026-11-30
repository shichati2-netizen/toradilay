import fs from "node:fs";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";

const file = "טופס סריקה.pdf";
const bytes = new Uint8Array(fs.readFileSync(file));
const pdf = await pdfjs.getDocument({
  data: bytes,
  useSystemFonts: true,
  isEvalSupported: false,
  disableFontFace: true,
}).promise;

for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
  const page = await pdf.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const items = content.items
    .filter((item) => "str" in item && item.str.trim())
    .map((item) => {
      const transform = item.transform;
      return {
        text: item.str,
        x: Math.round(transform[4] * 10) / 10,
        yFromTop: Math.round((viewport.height - transform[5]) * 10) / 10,
        width: Math.round(item.width * 10) / 10,
        height: Math.round(item.height * 10) / 10,
      };
    });
  console.log(JSON.stringify({
    file,
    pageNumber,
    width: viewport.width,
    height: viewport.height,
    textItems: items,
  }, null, 2));
  await page.cleanup();
}
await pdf.destroy();
