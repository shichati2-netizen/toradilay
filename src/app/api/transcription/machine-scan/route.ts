import path from "node:path";
import { getFeedbackStudent } from "@/lib/server/feedback-session";
import { getStoredConfig, isHandwritingAccessAllowed } from "@/lib/server/settings";
import { getStudentMappingForLogin } from "@/lib/server/sheets";
import { machineIntake, MachineIntakeEnded } from "@/lib/server/machine-scans";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const owner = getFeedbackStudent(req);
  if (!owner) return Response.json({ ok: false, error: "יש להיכנס מחדש לחשבון לפני הסריקה." }, { status: 401 });
  try {
    const { action, id, proofread, pageLimit, byteLimit } = await req.json();
    if (action === "cancel") return Response.json({ ok: true, ...await machineIntake.run(owner, id, action) });
    const config = await getStoredConfig();
    if (process.platform !== "win32" || !config.scannerMachineEnabled || !isHandwritingAccessAllowed(owner.studentId, config)) {
      return Response.json({ ok: false, error: "קליטה מהמכונה אינה זמינה בעמדה זו." }, { status: 403 });
    }
    if (action === "start") {
      if (!(proofread === true ? config.scannerProofreadEnabled : config.scannerNewEnabled)) {
        return Response.json({ ok: false, error: "פעולת הסריקה מושבתת בעמדה." }, { status: 403 });
      }
      if ((await getStudentMappingForLogin(owner.studentId, true))?.blocked) {
        return Response.json({ ok: false, error: "חשבונך נחסם. לשחרור אנא פנה לאחראי." }, { status: 403 });
      }
      const machine = config.scannerMachineProfiles.find(profile => profile.id === config.scannerMachineActiveId);
      const directory = machine?.inbox ?? "";
      if (!/^[A-Za-z]:[\\/].+/.test(directory) || path.parse(directory).root === path.resolve(directory)) {
        throw new Error("יש להגדיר תיקיית קליטה מקומית ייעודית בעמדה.");
      }
      if (!Number.isSafeInteger(pageLimit) || pageLimit < 1 || pageLimit > 200 ||
          !Number.isSafeInteger(byteLimit) || byteLimit < 1 || byteLimit > 20 * 1024 * 1024) {
        throw new Error("לא נשאר מקום להוסיף דפים למסמך זה.");
      }
      return Response.json({ ok: true, machineName: machine?.name || "המכונה הפעילה", ...await machineIntake.start(owner, directory, pageLimit, byteLimit) });
    }
    if (action !== "poll" && action !== "finish") return Response.json({ ok: false, error: "פעולה לא תקינה." }, { status: 400 });
    return Response.json({ ok: true, ...await machineIntake.run(owner, id, action) });
  } catch (error) {
    return Response.json({ ok: false, error: error instanceof Error ? error.message : "קליטת הסריקה נכשלה." }, { status: error instanceof MachineIntakeEnded ? 410 : 409 });
  }
}
