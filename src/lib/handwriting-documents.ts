import type { TranscriptionDriveFile } from "@/lib/types";

export function isHandwritingWord(file: TranscriptionDriveFile): boolean {
  return /\.(docx?)$/i.test(file.name) ||
    file.mimeType === "application/msword" ||
    file.mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    file.mimeType === "application/vnd.google-apps.document";
}

export function isHandwritingPdf(file: TranscriptionDriveFile): boolean {
  return file.mimeType === "application/pdf" || /\.pdf$/i.test(file.name);
}

function describeVersion(name: string) {
  const stem = name.normalize("NFKC").replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/\.(?:docx?|pdf)$/i, "").trim()
    .replace(/\s*[-‐‑‒–—־]+\s*(?:כתבי\s+דעת\s*[-‐‑‒–—־]+\s*)?דעת\s+אהרן\s+\[?ישיב\s*[הת]\]?(?=\s*(?:\(\d+\))?$)/u, "").trim();
  const numbered = "(?:[\\s_#-]*\\d+)?";
  const proofreadSheet = "דף[\\s_-]+הגהה" + numbered;
  const corrected = "דף[\\s_-]+מוגה(?:ה)?[\\s,_-]+גי?רס[אה]" + numbered;
  const versionLabel = "(" + [corrected, proofreadSheet, "סריקה", "תמלול[\\s_-]+ראשוני", "הגהה" + numbered].join("|") + ")";
  const suffix = stem.match(new RegExp("^(.+?)(?:[\\s_\\-–—־:]+|(?=\\())(?:\\(\\s*" + versionLabel + "\\s*\\)|" + versionLabel + ")$"));
  const prefix = suffix ? null : stem.match(new RegExp("^" + versionLabel + "\\s*[-–—־:]\\s*(.+)$"));
  if (!suffix && !prefix) return { title: stem, kind: "other" as const, number: 0 };
  const title = (suffix?.[1] ?? prefix![2]).trim();
  const version = suffix?.[2] ?? suffix?.[3] ?? prefix![1];
  if (version === "סריקה") return { title, kind: "scan" as const, number: 0 };
  if (version.startsWith("תמלול")) return { title, kind: "initial" as const, number: 0 };
  const number = Number(version.match(/\d+$/)?.[0] || 0);
  if (/^דף[\s_-]+מוגה/.test(version)) return { title, kind: "corrected" as const, number };
  if (/^דף[\s_-]+הגהה/.test(version)) return { title, kind: "proofread-sheet" as const, number };
  return { title, kind: "proofread" as const, number };
}

export function handwritingDocumentTitle(name: string): string {
  return describeVersion(name).title;
}

export function handwritingDownloadName(file: Pick<TranscriptionDriveFile, "name" | "mimeType">): string {
  const extension = file.mimeType === "application/vnd.google-apps.document"
    ? ".docx" : file.name.match(/\.(?:docx?|pdf)$/i)?.[0] ?? "";
  return handwritingDocumentTitle(file.name) + extension;
}

type HandwritingDocument = {
  key: string;
  title: string;
  activeFile: TranscriptionDriveFile;
  activeVersion: ReturnType<typeof describeVersion>["kind"];
  wordFile?: TranscriptionDriveFile;
  downloadWordFile?: TranscriptionDriveFile;
  regularFile?: TranscriptionDriveFile;
  scanPdf?: TranscriptionDriveFile;
  proofreadPdf?: TranscriptionDriveFile;
  proofreadNumber?: number;
  ambiguous?: boolean;
};

export function groupHandwritingDocuments(files: TranscriptionDriveFile[], { includeProofreadVersions = true } = {}) {
  const groups = new Map<string, Array<{ file: TranscriptionDriveFile; version: ReturnType<typeof describeVersion> }>>();
  for (const file of files) {
    if (/^kitvei-hi-sichosi-[A-Za-z0-9_-]+-\d+\.pending$/.test(file.name)) continue;
    const version = describeVersion(file.name);
    if (!includeProofreadVersions && (version.kind === "corrected" || version.kind === "proofread-sheet" || version.kind === "proofread")) continue;
    const key = version.title.normalize("NFKC").replace(/\s+/g, " ").toLocaleLowerCase("he");
    const items = groups.get(key);
    if (items) items.push({ file, version });
    else groups.set(key, [{ file, version }]);
  }

  return [...groups.entries()].flatMap<HandwritingDocument>(([key, items]) => {
    items.sort((a, b) =>
      String(b.file.modifiedTime || "").localeCompare(String(a.file.modifiedTime || "")) ||
      a.file.name.localeCompare(b.file.name, "he") || a.file.id.localeCompare(b.file.id),
    );
    const slots = new Set<string>();
    const ambiguous = items.some(({ file, version }) => {
      const format = isHandwritingPdf(file) ? "pdf" : isHandwritingWord(file) ? "word" : "other";
      const slot = [version.kind, version.number, format].join(":");
      if (slots.has(slot)) return true;
      slots.add(slot);
      return false;
    });
    if (ambiguous) {
      return items.flatMap(({ file, version }, index) => {
        const proof = isHandwritingPdf(file) && (version.kind === "proofread-sheet" || version.kind === "proofread");
        const word = isHandwritingWord(file) ? file : undefined;
        if (version.kind === "scan" || (!word && !isHandwritingPdf(file))) return [];
        return [{
          key: key + ":" + file.id,
          ambiguous: true,
          title: `${version.title} · ${index + 1}`,
          activeFile: file,
          activeVersion: version.kind,
          wordFile: word,
          downloadWordFile: word,
          regularFile: proof ? undefined : file,
          scanPdf: undefined,
          proofreadPdf: proof ? file : undefined,
          proofreadNumber: proof ? version.number : undefined,
        }];
      });
    }
    const words = items.filter(({ file, version }) => isHandwritingWord(file) && (version.kind === "initial" || version.kind === "other"));
    const word = words.find(({ version }) => version.kind === "initial") ?? words[0];
    const correctedVersions = items
      .filter(({ file, version }) => (isHandwritingWord(file) || isHandwritingPdf(file)) && version.kind === "corrected")
      .sort((a, b) => b.version.number - a.version.number);
    const corrected = correctedVersions[0];
    const proofread = items
      .filter(({ file, version }) => isHandwritingPdf(file) && (version.kind === "proofread-sheet" || version.kind === "proofread"))
      .sort((a, b) => b.version.number - a.version.number ||
        Number(b.version.kind === "proofread-sheet") - Number(a.version.kind === "proofread-sheet"))[0];
    const scan = items.find(({ file, version }) => isHandwritingPdf(file) && version.kind === "scan");
    const initial = items.find(({ file, version }) => isHandwritingPdf(file) && version.kind === "initial");
    const legacyPreview = proofread?.version.kind === "proofread" &&
      !items.some(({ version }) => version.kind === "proofread-sheet") ? proofread : undefined;
    const other = items.find(({ version }) => version.kind === "other");
    const active = corrected ?? legacyPreview ?? word ?? initial ?? other;
    const regular = corrected ?? word ?? initial ?? other;
    if (!active) return [];
    return [{
      key,
      title: active.version.title,
      activeFile: active.file,
      activeVersion: active.version.kind,
      wordFile: word?.file,
      downloadWordFile: correctedVersions.find(({ file }) => isHandwritingWord(file))?.file ?? word?.file,
      regularFile: regular?.file,
      scanPdf: scan?.file,
      proofreadPdf: proofread?.file,
      proofreadNumber: proofread?.version.number,
    }];
  }).sort((a, b) => a.title.localeCompare(b.title, "he"));
}
