export function countDocumentCharacters(text: string): number {
  let count = 0;
  for (const character of text) {
    if (!/[\t\r\n\f\u200e\u200f\u202a-\u202e\u2066-\u2069]/u.test(character)) count++;
  }
  return count;
}

type PdfRun = {
  str: string;
  transform: number[];
  width: number;
  height: number;
  hasEOL: boolean;
};

// PDFs can position words independently without encoding a space character.
export function countPdfPageCharacters(items: readonly (PdfRun | { type: string })[]): number {
  let count = 0;
  let previous: PdfRun | undefined;
  for (const item of items) {
    if (!("str" in item)) continue;
    count += countDocumentCharacters(item.str);
    if (previous && item.str && !/\s$/u.test(previous.str) && !/^\s/u.test(item.str)) {
      const [a, b, , , x, y] = previous.transform;
      const [c, d, , , nextX, nextY] = item.transform;
      const em = Math.min(previous.height, item.height);
      const gap = Math.max(nextX - x - previous.width, x - nextX - item.width);
      // Either reading direction. Ignore rotated text, kerning and column gaps.
      if (a > 0 && c > 0 && b === 0 && d === 0 && em > 0 &&
          Math.abs(y - nextY) < em * 0.2 && gap >= em * 0.16 && gap <= em * 0.8) {
        count++;
      }
    }
    if (item.hasEOL) previous = undefined;
    else if (item.str) previous = item;
  }
  return count;
}
