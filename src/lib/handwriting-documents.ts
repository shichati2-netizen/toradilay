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
    .replace(/\.(?:docx?|pdf)$/i, "").trim();
  const versionLabel = "(סריקה|תמלול[\\s_-]+ראשוני|הגהה(?:[\\s_#-]*\\d+)?)";
  const suffix = stem.match(new RegExp("^(.+?)(?:[\\s_\\-–—־:]+|(?=\\())(?:\\(\\s*" + versionLabel + "\\s*\\)|" + versionLabel + ")$"));
  const prefix = suffix ? null : stem.match(new RegExp("^" + versionLabel + "\\s*[-–—־:]\\s*(.+)$"));
  if (!suffix && !prefix) return { title: stem, kind: "other" as const, number: 0 };
  const title = (suffix?.[1] ?? prefix![2]).trim();
  const version = suffix?.[2] ?? suffix?.[3] ?? prefix![1];
  if (version === "סריקה") return { title, kind: "scan" as const, number: 0 };
  if (version.startsWith("תמלול")) return { title, kind: "initial" as const, number: 0 };
  const number = Number(version.match(/\d+$/)?.[0] || 0);
  return { title, kind: "proofread" as const, number };
}

export function handwritingDocumentTitle(name: string): string {
  return describeVersion(name).title;
}

export function groupHandwritingDocuments(files: TranscriptionDriveFile[]) {
  const groups = new Map<string, Array<{ file: TranscriptionDriveFile; version: ReturnType<typeof describeVersion> }>>();
  for (const file of files) {
    const version = describeVersion(file.name);
    const key = version.title.normalize("NFKC").replace(/\s+/g, " ").toLocaleLowerCase("he");
    const items = groups.get(key);
    if (items) items.push({ file, version });
    else groups.set(key, [{ file, version }]);
  }

  return [...groups.entries()].flatMap(([key, items]) => {
    items.sort((a, b) =>
      String(b.file.modifiedTime || "").localeCompare(String(a.file.modifiedTime || "")) ||
      a.file.name.localeCompare(b.file.name, "he") || a.file.id.localeCompare(b.file.id),
    );
    const words = items.filter(({ file, version }) => isHandwritingWord(file) && (version.kind === "initial" || version.kind === "other"));
    const word = words.find(({ version }) => version.kind === "initial") ?? words[0];
    const proofread = items
      .filter(({ file, version }) => isHandwritingPdf(file) && version.kind === "proofread")
      .sort((a, b) => b.version.number - a.version.number)[0];
    const scan = items.find(({ file, version }) => isHandwritingPdf(file) && version.kind === "scan");
    const initial = items.find(({ file, version }) => isHandwritingPdf(file) && version.kind === "initial");
    const active = proofread ?? word ?? initial ?? items.find(({ version }) => version.kind !== "scan");
    if (!active) return [];
    return [{
      key,
      title: active.version.title,
      activeFile: active.file,
      activeVersion: active.version.kind,
      wordFile: word?.file,
      scanPdf: scan?.file,
      proofreadPdf: proofread?.file,
      proofreadNumber: proofread?.version.number,
    }];
  }).sort((a, b) => a.title.localeCompare(b.title, "he"));
}
