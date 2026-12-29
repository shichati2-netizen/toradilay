const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const { promisify } = require("node:util");
const execFileAsync = promisify(execFile);

function createNativeServices({ nativeDirectory, resourcesDirectory, tempDirectory, writeDiagnosticLog }) {
  function getWiaScriptPath() {
    return path.join(nativeDirectory, "wia-scan.ps1");
  }

  async function runWiaScript(args, timeout = 180000) {
    if (process.platform !== "win32") throw new Error("חיבור לסורק זמין בגרסת Windows בלבד.");
    const script = getWiaScriptPath();
    if (!fs.existsSync(script)) throw new Error("רכיב הסריקה של Windows חסר בהתקנה.");
    const result = await execFileAsync("powershell.exe", [
      "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script, ...args
    ], { windowsHide: true, timeout, maxBuffer: 8 * 1024 * 1024 });
    const output = String(result.stdout || "").trim().split(/\r?\n/).map((line) => line.trim()).filter((line) => line.startsWith("{")).pop();
    if (!output) throw new Error("רכיב הסריקה לא החזיר תשובה.");
    const parsed = JSON.parse(output);
    if (!parsed.ok) {
      throw Object.assign(new Error(parsed.error || "פעולת הסורק נכשלה."), { code: parsed.code });
    }
    return parsed;
  }

  async function listScanners() {
    try {
      const result = await runWiaScript(["-Action", "list"], 30000);
      writeDiagnosticLog("info", "scanner.devices.detected", { count: result.devices?.length || 0 });
      return { ok: true, devices: result.devices || [] };
    } catch (error) {
      writeDiagnosticLog("error", "scanner.devices.failed", { error });
      return { ok: false, devices: [], error: error instanceof Error ? error.message : "איתור הסורקים נכשל." };
    }
  }

  async function scanWithScanner(payload) {
    let outputDirectory = "";
    try {
      const deviceId = String(payload?.deviceId || "").slice(0, 512);
      const source = payload?.source ?? "auto";
      if (source !== "auto" && source !== "feeder" && source !== "flatbed") throw new Error("מקור הסריקה אינו תקין.");
      const duplex = source !== "flatbed" && payload?.duplex === true;
      const compatibilityMode = payload?.compatibilityMode === true;
      const fastMode = payload?.fastMode === true;
      const scale = Number(payload?.scale);
      if (!deviceId) throw new Error("יש לבחור סורק.");
      if (!Number.isInteger(scale) || scale < 50 || scale > 200) throw new Error("אחוז ההגדלה חייב להיות בין 50 ל-200.");
      outputDirectory = path.join(tempDirectory, "KinyanDaatScans", randomUUID());
      fs.mkdirSync(outputDirectory, { recursive: true });
      const result = await runWiaScript([
        "-Action", "scan", "-DeviceId", deviceId, "-OutputDirectory", outputDirectory,
        "-Source", source, "-Duplex", duplex ? "true" : "false", "-Scale", String(scale),
        "-CompatibilityMode", compatibilityMode ? "true" : "false", "-FastMode", fastMode ? "true" : "false"
      ], 15 * 60 * 1000);
      const files = [];
      let totalBytes = 0;
      for (const item of result.files || []) {
        const filePath = path.join(outputDirectory, path.basename(String(item.name || "")));
        if (!fs.existsSync(filePath)) continue;
        const stat = fs.statSync(filePath);
        totalBytes += stat.size;
        if (stat.size <= 0 || totalBytes > 100 * 1024 * 1024) throw new Error("נפח הסריקה חורג ממגבלת 100MB.");
        files.push({ name: path.basename(filePath), mimeType: "image/jpeg", base64: fs.readFileSync(filePath).toString("base64") });
      }
      if (!files.length) throw new Error("לא ניתן לקרוא את העמודים שהתקבלו מהסורק.");
      writeDiagnosticLog("info", "scanner.scan.completed", { pageCount: files.length, totalBytes, source, duplex, scale, compatibilityMode, fastMode });
      return { ok: true, files, pageCount: files.length };
    } catch (error) {
      if (error?.code === "no-paper") return { ok: false, files: [], code: "no-paper", error: error.message };
      writeDiagnosticLog("error", "scanner.scan.failed", { error, source: payload?.source, duplex: payload?.duplex, scale: payload?.scale, compatibilityMode: payload?.compatibilityMode === true });
      return { ok: false, files: [], error: error instanceof Error ? error.message : "הסריקה נכשלה." };
    } finally {
      if (outputDirectory && fs.existsSync(outputDirectory)) {
        try { fs.rmSync(outputDirectory, { recursive: true, force: true }); } catch {}
      }
    }
  }

  async function printOriginalFile(payload) {
    let tempFile = "";
    try {
      if (process.platform !== "win32") throw new Error("הדפסה מקורית זמינה בגרסת Windows בלבד.");
      const originalName = path.basename(String(payload?.fileName || ""));
      const mimeType = String(payload?.mimeType || "").toLowerCase();
      const mappedExtension = mimeType === "application/pdf" ? ".pdf"
        : mimeType === "application/msword" ? ".doc"
        : mimeType === "application/vnd.google-apps.document" || mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ? ".docx" : "";
      const existingExtension = path.extname(originalName).toLowerCase();
      const extension = mappedExtension || existingExtension;
      const fileName = mappedExtension && existingExtension !== mappedExtension
        ? path.basename(originalName, existingExtension) + mappedExtension
        : (existingExtension ? originalName : originalName + extension);
      if (![".pdf", ".doc", ".docx"].includes(extension)) throw new Error("סוג הקובץ אינו נתמך להדפסה מקורית.");
      const raw = payload?.bytes;
      const bytes = raw instanceof ArrayBuffer
        ? Buffer.from(new Uint8Array(raw))
        : ArrayBuffer.isView(raw)
          ? Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength)
          : Array.isArray(raw) ? Buffer.from(raw) : null;
      if (!bytes || bytes.length < 8) throw new Error("קובץ המקור ריק או לא תקין.");
      if (bytes.length > 120 * 1024 * 1024) throw new Error("קובץ המקור גדול מדי להדפסה מתוך התוכנה.");
      if (extension === ".pdf" && !bytes.subarray(0, 1024).toString("latin1").includes("%PDF-")) throw new Error("הקובץ שהתקבל אינו PDF מקורי תקין.");
      if (extension === ".docx" && bytes.subarray(0, 2).toString("ascii") !== "PK") throw new Error("הקובץ שהתקבל אינו DOCX מקורי תקין.");
      if (extension === ".doc" && bytes.subarray(0, 8).toString("hex").toLowerCase() !== "d0cf11e0a1b11ae1") throw new Error("הקובץ שהתקבל אינו DOC מקורי תקין.");
      const printDirectory = path.join(tempDirectory, "KinyanDaatOriginalPrint");
      fs.mkdirSync(printDirectory, { recursive: true });
      tempFile = path.join(printDirectory, Date.now() + "-" + randomUUID() + extension);
      fs.writeFileSync(tempFile, bytes, { flag: "wx" });
      if (extension === ".pdf") {
        const candidates = [
          path.join(resourcesDirectory, "SumatraPDF.exe"),
          path.join(nativeDirectory, "SumatraPDF.exe"),
          path.join(path.dirname(nativeDirectory), "SumatraPDF.exe"),
          path.join(process.env.LOCALAPPDATA || "", "SumatraPDF", "SumatraPDF.exe"),
          path.join(process.env.ProgramFiles || "C:\\Program Files", "SumatraPDF", "SumatraPDF.exe"),
          path.join(process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)", "SumatraPDF", "SumatraPDF.exe"),
        ];
        const sumatra = candidates.find((candidate) => candidate && fs.existsSync(candidate));
        if (!sumatra) throw new Error("לא נמצאה SumatraPDF במחשב. יש להתקין אותה כדי להדפיס PDF מקורי ללא חלון הדפסה של הדפדפן.");
        await execFileAsync(sumatra, ["-print-to-default", "-silent", "-exit-on-print", tempFile], { windowsHide: true, timeout: 120000, maxBuffer: 1024 * 1024 });
      } else {
        const script = [
          '$ErrorActionPreference = "Stop"',
          '$path = $env:KINYAN_DAAT_PRINT_FILE',
          '$word = $null',
          '$document = $null',
          'function Invoke-WordComRetry([scriptblock]$Action, [string]$Operation) {',
          '  for ($attempt = 1; $attempt -le 12; $attempt++) {',
          '    try { return (& $Action) } catch {',
          '      $hr = $_.Exception.HResult',
          '      if ($hr -ne -2147418111 -and $_.Exception.Message -notmatch "rejected by callee|0x80010001") { throw }',
          '      if ($attempt -eq 12) { throw "Word remained busy while $Operation after 12 attempts: $($_.Exception.Message)" }',
          '      Start-Sleep -Milliseconds ([Math]::Min(250 * $attempt, 2000))',
          '    }',
          '  }',
          '}',
          'try {',
          '  $word = New-Object -ComObject Word.Application',
          '  Invoke-WordComRetry { $word.Visible = $false } "initializing Word"',
          '  Invoke-WordComRetry { $word.DisplayAlerts = 0 } "disabling alerts"',
          '  $document = Invoke-WordComRetry { $word.Documents.Open($path, $false, $true, $false) } "opening the document"',
          '  Invoke-WordComRetry { $document.PrintOut($false) } "sending the document to the printer"',
          '  $deadline = (Get-Date).AddMinutes(3)',
          '  do {',
          '    $printing = Invoke-WordComRetry { $word.BackgroundPrintingStatus } "checking print status"',
          '    if ($printing -gt 0) { Start-Sleep -Milliseconds 300 }',
          '    if ((Get-Date) -gt $deadline) { throw "Word print job timed out after 3 minutes." }',
          '  } while ($printing -gt 0)',
          '  Invoke-WordComRetry { $document.Close(0) } "closing the document"',
          '  Invoke-WordComRetry { $word.Quit() } "closing Word"',
          '} catch {',
          '  if ($document -ne $null) { try { $document.Close(0) } catch {} }',
          '  if ($word -ne $null) { try { $word.Quit() } catch {} }',
          '  throw',
          '}'
        ].join("\n");
        await execFileAsync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script], {
          env: { ...process.env, KINYAN_DAAT_PRINT_FILE: tempFile },
          windowsHide: true, timeout: 120000, maxBuffer: 1024 * 1024,
        });
      }
      writeDiagnosticLog("info", "print.original-file.sent", { fileName, extension, size: bytes.length });
      return { success: true, fileName, message: "קובץ המקור נשלח למדפסת ברירת המחדל." };
    } catch (error) {
      const message = error instanceof Error ? error.message : "הדפסת קובץ המקור נכשלה.";
      writeDiagnosticLog("error", "print.original-file.failed", { message, fileName: payload?.fileName });
      return {
        success: false,
        message: "לא ניתן להדפיס את קובץ המקור. פרטי התקלה נשמרו ביומן האבחון שבהגדרות.",
      };
    } finally {
      if (tempFile && fs.existsSync(tempFile)) { try { fs.unlinkSync(tempFile); } catch {} }
    }
  }
  return { listScanners, scanWithScanner, printOriginalFile };
}

module.exports = { createNativeServices };
