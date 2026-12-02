import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { getDriveSequence } from "@/lib/defaults";
import type { KioskConfig, KioskFile, RemovableDrive, TranscriptionDriveFile } from "@/lib/types";
import { getRegisteredLocalFile, isWordItem, normalizeFolderName, registerLocalFile, toKioskFile } from "./drive";

export const isWindows = process.platform === "win32";

const g = globalThis as typeof globalThis & {
  __kioskRemovable?: { ts: number; drives: RemovableDrive[] };
};

/** זיהוי דיסק און קי (DriveType=2) בווינדוס. בשאר המערכות מחזיר רשימה ריקה */
export function detectRemovableDrives(): RemovableDrive[] {
  if (!isWindows) return [];

  const cached = g.__kioskRemovable;
  if (cached && Date.now() - cached.ts < 3000) return cached.drives;

  const results: RemovableDrive[] = [];
  try {
    const command = [
      "try { Get-CimInstance Win32_LogicalDisk -Filter 'DriveType = 2' -ErrorAction Stop",
      "| Select-Object DeviceID, VolumeName | ConvertTo-Json -Compress }",
      "catch { [System.IO.DriveInfo]::GetDrives() | Where-Object -Property DriveType -eq Removable",
      "| Select-Object @{Name='DeviceID'; Expression={ $_.Name }} | ConvertTo-Json -Compress }",
    ].join(" ");
    const output = execFileSync("powershell", [
      "-NoProfile", "-NonInteractive", "-Command", command,
    ], { encoding: "utf8", timeout: 2500, windowsHide: true }).trim();
    if (output) {
      const parsed = JSON.parse(output);
      const items = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of items) {
        if (!item?.DeviceID) continue;
        const letter = String(item.DeviceID)
          .replace(/[^A-Za-z]/g, "")
          .toUpperCase();
        if (!letter) continue;
        results.push({
          letter,
          name: item.VolumeName
            ? `${item.VolumeName} (${letter}:)`
            : `דיסק און קי (${letter}:)`,
          isRemovable: true,
        });
      }
    }
  } catch {
    // Without drive-type information, fixed disks cannot safely be treated as USB.
  }

  g.__kioskRemovable = { ts: Date.now(), drives: results };
  return results;
}

export interface CopyOutcome {
  /** server = נכתב ישירות לכונן בשרת/עמדה; download = יש להוריד בדפדפן */
  mode: "server" | "download";
  success: boolean;
  path?: string;
  driveLetter?: string;
  isRemovable?: boolean;
  isFallback?: boolean;
  reason?: "usb-unavailable";
  message: string;
}

type TargetCfg = Pick<
  KioskConfig,
  | "targetDriveLetter"
  | "targetFolderName"
  | "fallbackDriveCount"
  | "autoDetectRemovableDrive"
  | "limitToDEOnly"
  | "localSearchEnabled"
  | "localSearchPath"
>;

function candidateDrives(cfg: TargetCfg): string[] {
  let candidates: string[] = [];
  if (cfg.autoDetectRemovableDrive) {
    for (const r of detectRemovableDrives()) {
      if (!candidates.includes(r.letter)) candidates.push(r.letter);
    }
  }
  for (const d of getDriveSequence(
    cfg.targetDriveLetter,
    cfg.fallbackDriveCount,
    cfg.limitToDEOnly,
  )) {
    if (!candidates.includes(d)) candidates.push(d);
  }
  if (cfg.limitToDEOnly) {
    candidates = candidates.filter((d) => d === "D" || d === "E");
  }
  return candidates;
}

const usbUnavailable: CopyOutcome = {
  mode: "server",
  success: false,
  reason: "usb-unavailable",
  message: "אין אונקי מחובר. חבר אונקי ונסה שוב.",
};

function connectedCopyDrives(cfg: TargetCfg, removables: RemovableDrive[]): string[] {
  const letters = cfg.autoDetectRemovableDrive
    ? removables.map((drive) => drive.letter).filter((letter) => !cfg.limitToDEOnly || letter === "D" || letter === "E")
    : candidateDrives(cfg);
  return letters.filter((letter) => fs.existsSync(`${letter}:\\`));
}

export function unavailableCopyTarget(cfg: TargetCfg): CopyOutcome | null {
  return isWindows && connectedCopyDrives(cfg, detectRemovableDrives()).length === 0 ? usbUnavailable : null;
}

/**
 * מעתיק קובץ לכונן היעד. בווינדוס: זיהוי אוטומטי של דיסק און קי וסריקת
 * אותיות חלופיות. בשרת שאינו ווינדוס: מחזיר mode=download והלקוח מוריד את הקובץ.
 */
export function copyToTarget(
  buffer: Buffer,
  fileName: string,
  cfg: TargetCfg,
  preserveExisting = false,
): CopyOutcome {
  const safeName = path.basename(fileName).replace(/[\\/:*?"<>|]/g, "_");

  if (!isWindows) {
    return {
      mode: "download",
      success: true,
      message: "השרת אינו ווינדוס, הקובץ יורד ישירות למחשב",
    };
  }

  const removables = detectRemovableDrives();
  const candidates = connectedCopyDrives(cfg, removables);
  if (!candidates.length) return usbUnavailable;

  for (const letter of candidates) {
    const root = `${letter}:\\`;
    const dir = `${letter}:\\${cfg.targetFolderName}`;
    let filePath = path.join(dir, safeName);
    try {
      if (fs.existsSync(root)) {
        fs.mkdirSync(dir, { recursive: true });
        if (preserveExisting) {
          const { name, ext } = path.parse(safeName);
          for (let number = 1; ; number++) {
            filePath = path.join(dir, number === 1 ? safeName : `${name} (${number})${ext}`);
            try {
              fs.writeFileSync(filePath, buffer, { flag: "wx" });
              break;
            } catch (error) {
              if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
              if (fs.statSync(filePath).isFile() && fs.readFileSync(filePath).equals(buffer)) break;
            }
          }
        } else {
          fs.writeFileSync(filePath, buffer);
        }
        const isRemovable = removables.some((r) => r.letter === letter);
        const isFallback = letter !== cfg.targetDriveLetter;
        return {
          mode: "server",
          success: true,
          path: filePath,
          driveLetter: letter,
          isRemovable,
          isFallback,
          message: isRemovable
            ? `הקובץ נשמר בדיסק און קי (כונן ${letter}:)`
            : isFallback
              ? `הקובץ הועתק לכונן ${letter}: (${filePath})`
              : `הקובץ הועתק לנתיב ${filePath}`,
        };
      }
    } catch (err) {
      console.warn(`[copy] cannot write to drive ${letter}:`, err);
    }
  }

  if (!connectedCopyDrives(cfg, removables).length) return usbUnavailable;

  return {
    mode: "server",
    success: false,
    message: "לא ניתן לכתוב לכונן המחובר. בדוק שהכונן זמין לכתיבה ונסה שוב.",
  };
}

/** חיפוש תיקיית תלמיד בכוננים מקומיים / דיסק און קי (גיבוי כשהדרייב לא זמין) */
function findLocalStudentFolder(cleanId: string, cfg: TargetCfg, studentName?: string): string | null {
  const folder = cfg.targetFolderName;
  const candidatePaths: string[] = [];

  // במצב חיפוש מקומי מפורש סורקים רק את התיקייה שנבחרה, בלי לפנות ל-Google Drive או לכוננים אחרים.
  if (cfg.localSearchEnabled) {
    if (cfg.localSearchPath) candidatePaths.push(path.resolve(cfg.localSearchPath));
  } else if (isWindows) {
    for (const d of candidateDrives(cfg)) {
      candidatePaths.push(`${d}:\\${folder}`, `${d}:\\`);
    }
  } else {
    const sim = path.join(process.cwd(), "drive_d_sim");
    candidatePaths.push(path.join(sim, `${cfg.targetDriveLetter}_${folder}`), sim);
  }

  for (const searchPath of candidatePaths) {
    try {
      if (!fs.existsSync(searchPath) || !fs.statSync(searchPath).isDirectory()) {
        continue;
      }
      const entries = fs.readdirSync(searchPath, { withFileTypes: true });
      const dirs = entries.filter((entry) => entry.isDirectory());
      const dirById =
        dirs.find((entry) => entry.name.trim() === cleanId) ||
        dirs.find((entry) => entry.name.trim().startsWith(cleanId)) ||
        dirs.find((entry) => entry.name.includes(cleanId));

      const nameParts = String(studentName ?? "").trim().split(/\s+/).filter(Boolean);
      const nameKeys = [...new Set([
        normalizeFolderName(studentName ?? ""),
        normalizeFolderName(nameParts.slice().reverse().join(" ")),
      ])].filter((key) => key.length >= 4);
      const dirByName = nameKeys.length
        ? dirs.find((entry) => {
            const key = normalizeFolderName(entry.name);
            return nameKeys.some((candidate) => key === candidate || key.includes(candidate));
          })
        : undefined;
      const dir = dirById || dirByName;
      if (!dir) continue;

      return path.join(searchPath, dir.name);
    } catch (err) {
      console.warn("[local-search] error in", searchPath, err);
    }
  }
  return null;
}

export function isLocalAudioFileForStudent(fileId: string, studentId: string, cfg: TargetCfg): boolean {
  const file = getRegisteredLocalFile(fileId);
  if (!file) return false;
  const folder = findLocalStudentFolder(studentId, cfg);
  return Boolean(folder && path.dirname(file.path) === folder);
}

export async function searchLocalFolder(
  cleanId: string,
  cfg: TargetCfg,
  studentName?: string,
): Promise<{ folderName: string; files: KioskFile[] } | null> {
  const folder = findLocalStudentFolder(cleanId, cfg, studentName);
  if (!folder) return null;
  try {
    const files = fs.readdirSync(folder, { withFileTypes: true })
      .filter((file) => file.isFile())
      .map((file) => {
        const full = path.join(folder, file.name);
        const stat = fs.statSync(full);
        return toKioskFile({
          id: registerLocalFile(full, file.name),
          name: file.name,
          mimeType: isWordItem(file.name, "")
            ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            : /\.pdf$/i.test(file.name) ? "application/pdf" : "application/octet-stream",
          size: stat.size,
          modifiedTime: stat.mtime.toISOString(),
        });
      });
    return { folderName: path.basename(folder), files };
  } catch (error) {
    console.warn("[local-search] error in", folder, error);
    return null;
  }
}

/** חיפוש תיקיית כתב יד מקומית לפי שם מלא, בנפרד מנתיב התמלול הקולי. */
export function searchLocalHandwritingFolder(
  rootPath: string,
  fullName: string,
): TranscriptionDriveFile[] {
  if (typeof rootPath !== "string" || !rootPath.trim()) {
    throw new TypeError("נתיב תיקיית כתב היד חייב להיות מחרוזת תקינה.");
  }
  const root = path.resolve(rootPath);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    throw new Error("תיקיית כתב היד המקומית שנבחרה אינה קיימת או אינה נגישה.");
  }
  const expected = normalizeFolderName(fullName);
  const folders = fs.readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory());
  const folder = folders.find((entry) => normalizeFolderName(entry.name) === expected);
  if (!folder) return [];
  const folderPath = path.join(root, folder.name);
  return fs.readdirSync(folderPath, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(pdf|docx?)$/i.test(entry.name))
    .map((entry) => {
      const fullPath = path.join(folderPath, entry.name);
      const stat = fs.statSync(fullPath);
      const id = registerLocalFile(fullPath, entry.name);
      const isPdf = /\.pdf$/i.test(entry.name);
      const isDoc = /\.doc$/i.test(entry.name);
      return {
        id,
        name: entry.name,
        mimeType: isPdf ? "application/pdf" : isDoc ? "application/msword" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        size: stat.size,
        modifiedTime: stat.mtime.toISOString(),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "he"));
}


/** מאמת שקובץ מקומי נרשם מתוך תיקיית כתב היד של התלמיד הנוכחי. */
export function getLocalHandwritingFile(
  fileId: string,
  rootPath: string,
  fullName: string,
): { path: string; name: string } | undefined {
  if (!/^local:[a-f0-9]{18}$/.test(fileId)) return undefined;
  const entry = getRegisteredLocalFile(fileId);
  if (
    !entry ||
    typeof entry.path !== "string" ||
    !entry.path.trim() ||
    typeof entry.name !== "string" ||
    !/\.(pdf|docx?)$/i.test(entry.name) ||
    typeof rootPath !== "string" ||
    !rootPath.trim()
  ) return undefined;
  const root = path.resolve(rootPath);
  const filePath = path.resolve(entry.path);
  const relative = path.relative(root, filePath);
  const parts = relative.split(path.sep);
  if (relative.startsWith("..") || path.isAbsolute(relative) || parts.length !== 2) return undefined;
  if (normalizeFolderName(parts[0]) !== normalizeFolderName(fullName)) return undefined;
  return { path: filePath, name: entry.name };
}
