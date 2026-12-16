import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { checkAdmin } from "@/lib/server/guard";
import { readUiCopyEdits, UI_COPY_LIMIT, type UiCopy } from "@/lib/ui-copy";

export const dynamic = "force-dynamic";

function storagePath() {
  const dataDirectory = process.env.KIOSK_DATA_DIR?.trim() || path.join(process.cwd(), ".toradilay-data");
  return path.join(dataDirectory, "ui-copy.json");
}

export async function GET() {
  try {
    const copy = JSON.parse(await readFile(storagePath(), "utf8")) as UiCopy;
    return Response.json({ copy }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ copy: {} }, { headers: { "Cache-Control": "no-store" } });
  }
}

export async function POST(request: Request) {
  const auth = await checkAdmin(request.headers.get("x-admin-pin"));
  if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status });
  if (Number(request.headers.get("content-length")) > UI_COPY_LIMIT || !request.body) {
    return Response.json({ error: "יש לבחור קובץ נוסחים עד 1MB." }, { status: 413 });
  }

  const decoder = new TextDecoder("utf-8", { fatal: true });
  const reader = request.body.getReader();
  let text = "";
  let size = 0;
  let edits: UiCopy;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > UI_COPY_LIMIT) {
        await reader.cancel();
        return Response.json({ error: "יש לבחור קובץ נוסחים עד 1MB." }, { status: 413 });
      }
      text += decoder.decode(value, { stream: true });
    }
    edits = readUiCopyEdits(text + decoder.decode());
  } catch (error) {
    return Response.json({ error: error instanceof TypeError ? "יש לשמור את הקובץ בפורמט CSV UTF-8." : (error as Error).message }, { status: 400 });
  } finally {
    reader.releaseLock();
  }

  const copy = Object.fromEntries(Object.entries(edits).filter(([original, replacement]) => original !== replacement));
  const destination = storagePath();
  const temporary = destination + "." + randomUUID() + ".tmp";
  try {
    await mkdir(path.dirname(destination), { recursive: true });
    await writeFile(temporary, JSON.stringify(copy), { encoding: "utf8", mode: 0o600 });
    await rename(temporary, destination);
  } catch {
    return Response.json({ error: "שמירת הנוסחים בעמדה נכשלה." }, { status: 500 });
  } finally {
    await rm(temporary, { force: true }).catch(() => undefined);
  }
  return Response.json({ count: Object.keys(copy).length });
}
