import fs from "node:fs/promises";
import path from "node:path";
import type { TranscriptionDriveFile } from "@/lib/types";

const uuidPattern = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
export const scanBatchIdPattern = new RegExp("^" + uuidPattern + "$");
const localPagePattern = new RegExp("^local-scan-(" + uuidPattern + ")-([0-9]{3})-(jpg|png|pdf)$");
const maxPageBytes = 8 * 1024 * 1024;

export function isLocalScanPage(fileId: string): boolean {
  return localPagePattern.test(fileId);
}

function accountDirectory(studentId: string) {
  if (!/^\d{9}$/.test(studentId)) throw new Error("מספר תעודת הזהות אינו תקין.");
  const data = process.env.KIOSK_DATA_DIR?.trim() || path.join(process.cwd(), ".toradelay-data");
  return path.join(data, "scan-sorting", studentId);
}

type ScanPage = { mimeType: string; base64: string };

export function stageScanPages(studentId: string, requestId: string, pages: ScanPage[]) {
  return stageScanFiles(studentId, requestId, pages.map(page => ({
    mimeType: page.mimeType, buffer: Buffer.from(page.base64, "base64"),
  })));
}

export async function stageScanFiles(studentId: string, requestId: string, pages: { mimeType: string; buffer: Buffer }[]): Promise<TranscriptionDriveFile[]> {
  if (!scanBatchIdPattern.test(requestId)) throw new Error("מזהה בקשת הסריקה אינו תקין.");
  const account = accountDirectory(studentId);
  const destination = path.join(account, requestId);
  await fs.mkdir(account, { recursive: true, mode: 0o700 });
  const staging = await fs.mkdtemp(path.join(account, "incoming-"));
  try {
    const files: TranscriptionDriveFile[] = [];
    for (const [index, page] of pages.entries()) {
      const extension = page.mimeType === "application/pdf" ? "pdf" : page.mimeType === "image/png" ? "png" : "jpg";
      const number = String(index + 1).padStart(3, "0");
      const name = number + "." + extension;
      const buffer = page.buffer;
      await fs.writeFile(path.join(staging, name), buffer, { flag: "wx", mode: 0o600 });
      files.push({ id: "local-scan-" + requestId + "-" + number + "-" + extension, name: "סריקה-" + name, mimeType: page.mimeType, size: buffer.length });
    }
    try {
      await fs.rename(staging, destination);
    } catch (error) {
      // A retry can arrive after the original request has already staged the same pages.
      if (!(await fs.stat(destination).catch(() => null))?.isDirectory()) throw error;
      const existingNames = await fs.readdir(destination);
      if (existingNames.length !== files.length) throw error;
      for (const file of files) {
        const match = file.id.match(localPagePattern)!;
        const name = match[2] + "." + match[3];
        const existing = await fs.readFile(path.join(destination, name));
        if (!existing.equals(await fs.readFile(path.join(staging, name)))) throw error;
      }
    }
    return files;
  } finally {
    await fs.rm(staging, { force: true, recursive: true });
  }
}

export async function readLocalScanPage(studentId: string, fileId: string): Promise<{ file: TranscriptionDriveFile; buffer: Buffer } | null> {
  const match = fileId.match(localPagePattern);
  if (!match) return null;
  const [, requestId, number, extension] = match;
  const filename = path.join(accountDirectory(studentId), requestId, number + "." + extension);
  const stat = await fs.stat(filename).catch(() => null);
  if (!stat?.isFile() || stat.size < 1 || stat.size > (extension === "pdf" ? 20 * 1024 * 1024 : maxPageBytes)) return null;
  const buffer = await fs.readFile(filename).catch(() => null);
  if (!buffer) return null;
  const mimeType = extension === "pdf" ? "application/pdf" : extension === "png" ? "image/png" : "image/jpeg";
  return { file: { id: fileId, name: "סריקה-" + number + "." + extension, mimeType, size: buffer.length }, buffer };
}

export async function discardLocalScanPages(studentId: string, fileIds: string[]) {
  const batches = new Set(fileIds.map((id) => id.match(localPagePattern)?.[1]).filter((id): id is string => Boolean(id)));
  const account = accountDirectory(studentId);
  await Promise.all([...batches].map((id) => fs.rm(path.join(account, id), { force: true, recursive: true })));
}
