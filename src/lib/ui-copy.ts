export const UI_COPY_FILE = "Kitvei-Daat-Text-Catalog.csv";
export const UI_COPY_LIMIT = 1024 * 1024;
export type UiCopy = Record<string, string>;

export const normalizeUiCopy = (text: string) => text.replace(/\s+/gu, " ").trim();

const marker = /\{(\d+)\}/g;

function excerptPattern(original: string) {
  return original.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function createUiCopyLookup(copy: UiCopy) {
  const exact = new Map(Object.entries(copy).filter(([original]) => !original.match(marker)));
  const templates = Object.entries(copy).flatMap(([original, replacement]) => {
    const placeholders = Array.from(original.matchAll(marker));
    if (!placeholders.length) return [];
    const literals = original.split(/\{\d+\}/);
    const pattern = new RegExp("^" + literals.map(excerptPattern).join("(.{1,200}?)") + "$", "u");
    return [{ pattern, replacement, keys: placeholders.map((item) => item[1]), specificity: literals.join("").length }];
  }).sort((a, b) => b.specificity - a.specificity);

  return (original: string): string => {
    const normalized = normalizeUiCopy(original);
    let result = exact.get(normalized);
    if (result === undefined) {
      for (const { pattern, replacement, keys } of templates) {
        const match = pattern.exec(normalized);
        if (!match) continue;
        result = replacement.replace(marker, (placeholder, key: string) => {
          const index = keys.indexOf(key);
          return index < 0 ? placeholder : match[index + 1];
        });
        break;
      }
    }
    if (result === undefined) return original;
    return (original.match(/^\s*/u)?.[0] ?? "") + result + (original.match(/\s*$/u)?.[0] ?? "");
  };
}

function parseRows(text: string) {
  const content = text.replace(/^\uFEFF/, "");
  const separator = content.startsWith('"מזהה";') || content.startsWith("מזהה;") ? ";" : ",";
  const field = separator === ";"
    ? /(?:"((?:[^"]|"")*)"|([^";\r\n]*))(;|\r\n|\r|\n|$)/gy
    : /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n|\r|\n|$)/gy;
  const rows: string[][] = [];
  let row: string[] = [];
  let offset = 0;
  while (offset < content.length) {
    const match = field.exec(content);
    if (!match || field.lastIndex <= offset) throw new Error("מבנה קובץ הנוסחים אינו תקין.");
    offset = field.lastIndex;
    row.push(match[1] !== undefined ? match[1].replaceAll('""', '"') : match[2]);
    if (match[3] === separator && offset < content.length) continue;
    if (match[3] === separator) row.push("");
    rows.push(row);
    row = [];
  }
  return rows;
}

export function readUiCopyEdits(csv: string): UiCopy {
  const [headers, ...rows] = parseRows(csv);
  const originalIndex = headers?.indexOf("נוסח קיים") ?? -1;
  const replacementIndex = headers?.indexOf("נוסח חדש") ?? -1;
  if (originalIndex < 0 || replacementIndex < 0 || rows.length > 3000) {
    throw new Error("יש לבחור את קובץ הנוסחים עם העמודות ״נוסח קיים״ ו״נוסח חדש״.");
  }

  const edits = Object.create(null) as UiCopy;
  for (const [index, row] of rows.entries()) {
    const replacement = row[replacementIndex]?.trim();
    if (!replacement) continue;
    const original = normalizeUiCopy(row[originalIndex] ?? "");
    if (original.length < 2 || original.length > 2000 || replacement.length > 2000) {
      throw new Error("נוסח לא תקין בשורה " + (index + 2) + ".");
    }
    const literals = original.split(/\{\d+\}/);
    if (literals.length > 6 || literals.slice(1, -1).some((literal) => !literal.trim()) ||
        (literals.length > 1 && !/\p{L}/u.test(literals.join("")))) {
      throw new Error("מבנה הערכים המשתנים אינו נתמך בשורה " + (index + 2) + ".");
    }
    const originalMarkers = Array.from(new Set(original.match(marker))).sort().join(",");
    const replacementMarkers = Array.from(new Set(replacement.match(marker))).sort().join(",");
    if (originalMarkers !== replacementMarkers) {
      throw new Error("יש לשמור את הסימונים לערכים משתנים בשורה " + (index + 2) + ".");
    }
    if (Object.hasOwn(edits, original) && edits[original] !== replacement) {
      throw new Error("נוסח כפול עם שתי הצעות שונות בשורה " + (index + 2) + ".");
    }
    edits[original] = replacement;
  }
  return edits;
}
