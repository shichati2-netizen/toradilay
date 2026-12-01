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
  const stem = name.replace(/\.(?:docx?|pdf)$/i, "").trim();
  const suffix = stem.normalize("NFKC").match(
    /^(.+?)[\s_\-–—־]+(?:\(\s*(סריקה|תמלול\s+ראשוני|הגהה(?:\s*\d+)?)\s*\)|(סריקה|תמלול\s+ראשוני|הגהה(?:\s*\d+)?))$/,
  );
  if (!suffix) return { title: stem, kind: "other" as const, number: 0 };
  const title = suffix[1].trim();
  const version = suffix[2] || suffix[3];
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

  return [...groups.entries()].map(([key, items]) => {
    items.sort((a, b) =>
      String(b.file.modifiedTime || "").localeCompare(String(a.file.modifiedTime || "")) ||
      a.file.name.localeCompare(b.file.name, "he") || a.file.id.localeCompare(b.file.id),
    );
    const words = items.filter(({ file }) => isHandwritingWord(file));
    const word = words.find(({ version }) => version.kind === "initial") ?? words[0];
    const proofread = items
      .filter(({ file, version }) => isHandwritingPdf(file) && version.kind === "proofread")
      .sort((a, b) => b.version.number - a.version.number)[0];
    const scan = items.find(({ file, version }) => isHandwritingPdf(file) && version.kind === "scan");
    const active = proofread ?? word ?? scan ?? items[0];
    return {
      key,
      title: active.version.title,
      activeFile: active.file,
      activeVersion: active.version.kind,
      wordFile: word?.file,
      proofreadPdf: proofread?.file,
    };
  }).sort((a, b) => a.title.localeCompare(b.title, "he"));
}
