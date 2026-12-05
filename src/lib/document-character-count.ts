export function countDocumentCharacters(text: string): number {
  let count = 0;
  for (const character of text) {
    if (!/[\t\r\n\f\u200e\u200f\u202a-\u202e\u2066-\u2069]/u.test(character)) count++;
  }
  return count;
}
