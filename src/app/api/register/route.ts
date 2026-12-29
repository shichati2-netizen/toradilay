import { readdir } from "node:fs/promises";
import type { RegisteredStudent } from "@/lib/types";
import { normalizeFolderName, scrapeFolder } from "@/lib/server/drive";
import { getStoredConfig } from "@/lib/server/settings";
import { logActivity } from "@/lib/server/activity";
import { checkManagementRequest } from "@/lib/server/guard";
import { addStudentToHandwritingMapping, deleteRegisteredStudent, editRegisteredStudent, listRegisteredStudents, parseHandwritingMappingName } from "@/lib/server/sheets";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const check = await checkManagementRequest(req);
  if (!check.ok) return Response.json({ success: false, error: check.error }, { status: check.status });

  const body = await req.json().catch(() => null) as { idNumber?: unknown; fullName?: unknown } | null;
  const studentId = typeof body?.idNumber === "string" ? body.idNumber.trim() : "";
  const fullName = parseHandwritingMappingName(body?.fullName);
  if (!/^\d{9}$/.test(studentId) || !fullName) {
    return Response.json(
      { success: false, error: "יש להזין תעודת זהות בת 9 ספרות ושם פרטי ומשפחה." },
      { status: 400 },
    );
  }

  try {
    const result = await addStudentToHandwritingMapping(studentId, fullName);
    if (!result.ok) return Response.json({ success: false, error: result.error }, { status: result.status });
    if (!result.alreadyExists) await logActivity({ type: "register", studentId, detail: "הוספת תלמיד לגיליון המיפוי" });
    return Response.json({ success: true, alreadyExists: result.alreadyExists });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "שגיאת חיבור";
    return Response.json(
      { success: false, error: req.headers.has("x-station-pin") ? "שמירת התלמיד בגיליון נכשלה." : "שמירת התלמיד בגיליון נכשלה. " + detail },
      { status: 502 },
    );
  }
}

async function getHandwritingFolderKeys(): Promise<Set<string> | null> {
  const config = await getStoredConfig();
  let names: string[];
  if (config.localHandwritingSearchEnabled) {
    if (!config.localHandwritingSearchPath.trim()) return null;
    const entries = await readdir(config.localHandwritingSearchPath, { withFileTypes: true });
    names = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  } else {
    const rootId = config.transcriptionHandwritingRootFolderId;
    if (!/^[A-Za-z0-9_-]{10,120}$/.test(rootId)) return null;
    const root = await scrapeFolder(rootId, { fresh: true });
    if (!root.ok) return null;
    names = root.folders.map((folder) => folder.name);
  }
  return new Set(names.map(normalizeFolderName).filter(Boolean));
}

export async function GET(req: Request) {
  const check = await checkManagementRequest(req);
  if (!check.ok) return Response.json({ error: check.error }, { status: check.status });
  try {
    const includeFolders = new URL(req.url).searchParams.get("handwritingFolders") === "1";
    const [students, folderKeys] = await Promise.all([
      listRegisteredStudents(),
      includeFolders ? getHandwritingFolderKeys().catch((error: unknown) => {
        console.warn("[register] handwriting folders unavailable:", error);
        return null;
      }) : null,
    ]);
    return Response.json({
      students: folderKeys ? students.map((student) => {
        const name = parseHandwritingMappingName(student.fullName);
        return { ...student, handwritingFolderLinked: name !== null && folderKeys.has(normalizeFolderName(name)) };
      }) : students,
    });
  } catch (error) {
    console.error("[register] listing failed:", error);
    return Response.json({ error: "לא ניתן לטעון את רשימת התלמידים מגיליון המיפוי." }, { status: 502 });
  }
}

function readStudent(input: unknown, previous = false): RegisteredStudent | null {
  if (!input || typeof input !== "object") return null;
  const { id, fullName, blocked, hiSichosiAllowed } = input as Partial<RegisteredStudent>;
  const name = previous && typeof fullName === "string" ? fullName.trim().slice(0, 500) : parseHandwritingMappingName(fullName);
  if (typeof id !== "string" || !/^\d{9}$/.test(id) || name === null || typeof blocked !== "boolean") return null;
  if (hiSichosiAllowed !== undefined && typeof hiSichosiAllowed !== "boolean") return null;
  return { id, fullName: name, blocked, hiSichosiAllowed };
}

export async function PATCH(req: Request) {
  const check = await checkManagementRequest(req);
  if (!check.ok) return Response.json({ success: false, error: check.error }, { status: check.status });
  const body = await req.json().catch(() => null);
  const previous = readStudent(body?.previous, true);
  const candidate = readStudent(body?.student, true);
  const statusOnly = previous && candidate && previous.id === candidate.id && previous.fullName === candidate.fullName;
  const student = statusOnly ? candidate : readStudent(body?.student);
  if (!previous || !student) {
    return Response.json({ success: false, error: "יש להזין שם מלא ותעודת זהות בת 9 ספרות." }, { status: 400 });
  }
  try {
    const result = await editRegisteredStudent(previous, student);
    return result.student
      ? Response.json({ success: true, student: result.student })
      : Response.json({ success: false, error: result.error }, { status: 409 });
  } catch (error) {
    console.error("[register] update failed:", error);
    return Response.json({ success: false, error: "לא ניתן לעדכן את התלמיד בגיליון המיפוי." }, { status: 502 });
  }
}

export async function DELETE(req: Request) {
  const check = await checkManagementRequest(req);
  if (!check.ok) return Response.json({ success: false, error: check.error }, { status: check.status });
  const body = await req.json().catch(() => null);
  const student = readStudent(body?.student, true);
  if (!student || body.confirm !== student.id) {
    return Response.json({ success: false, error: "יש לאשר את מחיקת התלמיד." }, { status: 400 });
  }
  try {
    const result = await deleteRegisteredStudent(student);
    return result.success
      ? Response.json({ success: true })
      : Response.json({ success: false, error: result.error }, { status: 409 });
  } catch (error) {
    console.error("[register] deletion failed:", error);
    return Response.json({ success: false, error: "לא ניתן למחוק את התלמיד מגיליון המיפוי." }, { status: 502 });
  }
}
