import fs from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import type { Stats } from "node:fs";
import { PDFDocument } from "pdf-lib";
import type { TranscriptionDriveFile } from "@/lib/types";
import { discardLocalScanPages, stageScanFiles } from "./local-scans";

const maxBytes = 20 * 1024 * 1024;
const settledMs = 4000;
const sessionMs = 10 * 60_000;
const pdfName = /\.pdf$/i;

type Owner = Readonly<{ studentId: string }>;
export class MachineIntakeEnded extends Error {}

type Observed = { fingerprint: string; since: number };
type Intake = {
  id: string;
  owner: Owner;
  directory: string;
  holding: string;
  created: number;
  files: TranscriptionDriveFile[];
  observed: Map<string, Observed>;
  excluded: Set<string>;
  digests: Set<string>;
  notices: Set<string>;
  pageCount: number;
  bytes: number;
  pageLimit: number;
  byteLimit: number;
  pending: number;
};

function fingerprint(stat: Stats) {
  return [stat.ino, stat.birthtimeMs, stat.mtimeMs, stat.size].join(":");
}

async function pdfNames(directory: string) {
  const entries = await fs.readdir(directory, { withFileTypes: true });
  return entries.filter(entry => entry.isFile() && pdfName.test(entry.name)).map(entry => entry.name);
}

function isolate(directory: string, holding: string, name: string) {
  const target = path.join(holding, randomUUID() + ".pdf");
  return fs.rename(path.join(directory, name), target).then(() => target);
}

export function createMachineIntake(clock = Date.now) {
  let active: Intake | undefined;
  let finished: Intake | undefined;
  let tail: Promise<unknown> = Promise.resolve();
  function serial<T>(work: () => Promise<T>): Promise<T> {
    const next = tail.then(work);
    tail = next.catch(() => {});
    return next;
  }
  const response = (session: Intake) => ({
    id: session.id, files: session.files.slice(), pageCount: session.pageCount,
    notices: [...session.notices], pending: session.pending,
  });
  async function discard(session: Intake) {
    await discardLocalScanPages(session.owner.studentId, session.files.map(file => file.id));
    if (active === session) active = undefined;
  }
  async function expire() {
    if (active && clock() - active.created >= sessionMs) await discard(active);
    if (finished && clock() - finished.created >= sessionMs) finished = undefined;
  }

  async function collect(session: Intake) {
    const names = await pdfNames(session.directory);
    session.pending = 0;
    const candidates = await Promise.all(names.map(async name => ({
      name, stat: await fs.lstat(path.join(session.directory, name)).catch(() => null),
    })));
    candidates.sort((a, b) => (a.stat?.mtimeMs ?? 0) - (b.stat?.mtimeMs ?? 0) || a.name.localeCompare(b.name));
    for (const { name, stat } of candidates) {
      if (!stat?.isFile()) continue;
      if (session.excluded.has(name) || (stat.birthtimeMs || stat.mtimeMs) < session.created) {
        await isolate(session.directory, session.holding, name).catch(() => {});
        continue;
      }
      const key = fingerprint(stat);
      const observed = session.observed.get(name);
      if (observed?.fingerprint !== key) {
        session.observed.set(name, { fingerprint: key, since: clock() });
        session.pending++;
        continue;
      }
      if (clock() - observed.since < settledMs) { session.pending++; continue; }
      const source = path.join(session.directory, name);
      const buffer = stat.size > 0 && stat.size <= maxBytes ? await fs.readFile(source).catch(() => null) : null;
      const latest = await fs.lstat(source).catch(() => null);
      if (!latest?.isFile() || fingerprint(latest) !== key) { session.pending++; continue; }
      if (stat.size <= maxBytes && (!buffer || buffer.length !== stat.size ||
          !buffer.subarray(-2048).includes(Buffer.from("%%EOF")))) {
        session.pending++;
        continue;
      }
      const file = await isolate(session.directory, session.holding, name).catch(() => null);
      if (!file) { session.pending++; continue; }
      session.observed.delete(name);
      try {
        const moved = await fs.lstat(file);
        if (!moved.isFile() || fingerprint(moved) !== key || !buffer || buffer.length !== moved.size) {
          throw new Error("קובץ חסר, פגום או גדול מ־20MB הועבר לתיקיית הבידוד.");
        }
        const digest = createHash("sha256").update(buffer).digest("hex");
        if (session.digests.has(digest)) {
          session.notices.add("קובץ כפול הועבר לתיקיית הבידוד.");
          continue;
        }
        const pdf = await PDFDocument.load(buffer, { updateMetadata: false });
        if (pdf.isEncrypted) throw new Error("קובץ PDF נעול הועבר לתיקיית הבידוד.");
        const pageCount = pdf.getPageCount();
        if (!pageCount || session.pageCount + pageCount > session.pageLimit || session.bytes + buffer.length > session.byteLimit) {
          throw new Error("קובץ שחורג ממכסת העמודים או מנפח הסריקה הזמין הועבר לתיקיית הבידוד.");
        }
        const [staged] = await stageScanFiles(session.owner.studentId, randomUUID(), [{ mimeType: "application/pdf", buffer }]);
        session.files.push({ ...staged, name, pageCount });
        session.digests.add(digest);
        session.pageCount += pageCount;
        session.bytes += buffer.length;
        if (fingerprint(await fs.lstat(file).catch(() => moved)) === key) await fs.unlink(file).catch(() => {});
      } catch (error) {
        session.notices.add(error instanceof Error && /[\u0590-\u05ff]/.test(error.message)
          ? error.message : "קובץ PDF שלא ניתן לקרוא הועבר לתיקיית הבידוד.");
      }
    }
    for (const name of session.observed.keys()) {
      if (!names.includes(name)) session.observed.delete(name);
    }
  }

  return {
    start(owner: Owner, configured: string, pageLimit = 200, byteLimit = maxBytes) {
      return serial(async () => {
        await expire();
        if (active) throw new Error("כבר מתבצעת קליטה מהמכונה בעמדה.");
        const directory = await fs.realpath(configured).catch(() => null);
        if (!directory || !(await fs.stat(directory)).isDirectory()) throw new Error("תיקיית הקליטה מהמכונה אינה זמינה.");
        const holding = path.join(directory, ".kitvei-isolated");
        await fs.mkdir(holding, { recursive: true });
        if (!(await fs.lstat(holding)).isDirectory()) throw new Error("תיקיית הבידוד של הסורק אינה זמינה.");
        const excluded = new Set<string>();
        for (const name of await pdfNames(directory)) {
          await isolate(directory, holding, name).catch(() => { excluded.add(name); });
        }
        active = {
          pageLimit, byteLimit,
          id: randomUUID(), owner, directory, holding, created: clock(), files: [],
          observed: new Map(), excluded, digests: new Set(), notices: new Set(), pageCount: 0, bytes: 0, pending: 0,
        };
        return response(active);
      });
    },
    run(owner: Owner, id: string, action: "poll" | "finish" | "cancel") {
      return serial(async () => {
        await expire();
        if (action === "finish" && finished?.owner === owner && finished.id === id) return response(finished);
        const session = active;
        if (!session || session.owner !== owner || session.id !== id) throw new MachineIntakeEnded("חלון הקליטה אינו פעיל בחשבון הנוכחי.");
        if (action === "cancel") {
          await discard(session);
          return { id, files: [], pageCount: 0, notices: [], pending: 0 };
        }
        await collect(session);
        if (action === "finish") {
          if (session.pending) throw new Error("קובץ עדיין מתקבל מהמכונה. המתן לסיום הקליטה.");
          if (!session.files.length) throw new Error("עדיין לא נקלטו דפים מהמכונה.");
          finished = session;
          active = undefined;
        }
        return response(session);
      });
    },
  };
}

const state = globalThis as typeof globalThis & { kitveiMachineIntake?: ReturnType<typeof createMachineIntake> };
export const machineIntake = (state.kitveiMachineIntake ??= createMachineIntake());
