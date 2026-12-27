const { app, BrowserWindow, Menu, dialog, ipcMain, net: electronNet } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const os = require("node:os");
const net = require("node:net");
const { execFile } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const { promisify } = require("node:util");
const execFileAsync = promisify(execFile);
const { checkPortableUpdate, preparePortableUpdate, markPortableUpdateReady, compareVersions } = require("./portable-update.cjs");
const { isNedarimPaymentUrl, openNedarimPayment } = require("./nedarim-payment.cjs");
const { openHiSichosi } = require("./hi-sichosi.cjs");
const portableUpdateReadyFile = process.env.KINYAN_DAAT_UPDATE_READY_FILE;
delete process.env.KINYAN_DAAT_UPDATE_READY_FILE;

// Keep existing settings/logs under the original userData directory after rebranding.
// Keep existing settings/logs under the original userData directory after rebranding.
app.setPath("userData", path.join(app.getPath("appData"), "ToraDeliaKiosk"));
app.setName("Kitvei Daat");

process.env.NODE_ENV = "production";
process.env.NEXT_TELEMETRY_DISABLED = "1";
app.commandLine.appendSwitch("disable-dev-shm-usage");
// Print HTML documents silently to the default Windows printer, without Chrome print preview.
app.commandLine.appendSwitch("kiosk-printing");

let mainWindow = null;
let activePort = 3210;
let diagnosticLogDirectory = null;
let diagnosticLogFile = null;
let portableUpdateRunning = false;
let startupUpdateVersion = "";

const DIAGNOSTIC_LOG_MAX_BYTES = 5 * 1024 * 1024;
const DIAGNOSTIC_LOG_ARCHIVES = 4;

function redactLogString(value) {
  return String(value)
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [REDACTED]")
    .replace(/([?&](?:access_token|refresh_token|token|key|api_key|pin)=)[^&\s]+/gi, "$1[REDACTED]")
    .replace(/\b(access_token|refresh_token|token|password|secret|api[_-]?key|authorization|pin)\s*[:=]\s*("[^"]*"|'[^']*'|[^\s,;]+)/gi, "$1=[REDACTED]")
    .replace(/\b\d{9,12}\b/g, "[ID]")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[EMAIL]");
}

function normalizeLogValue(value, depth = 0) {
  if (depth > 5) return "[MAX_DEPTH]";
  if (value instanceof Error) {
    return {
      name: redactLogString(value.name),
      message: redactLogString(value.message),
      stack: value.stack ? redactLogString(value.stack).slice(0, 12000) : undefined,
    };
  }
  if (typeof value === "string") return redactLogString(value).slice(0, 12000);
  if (typeof value === "number" || typeof value === "boolean" || value === null) return value;
  if (Array.isArray(value)) return value.slice(0, 30).map((item) => normalizeLogValue(item, depth + 1));
  if (value && typeof value === "object") {
    const result = {};
    for (const [key, item] of Object.entries(value).slice(0, 60)) {
      if (/token|secret|password|authorization|cookie|api.?key|^pin$/i.test(key)) {
        result[key] = "[REDACTED]";
      } else {
        result[key] = normalizeLogValue(item, depth + 1);
      }
    }
    return result;
  }
  return redactLogString(String(value));
}

function rotateDiagnosticLogIfNeeded() {
  try {
    if (!diagnosticLogFile || !fs.existsSync(diagnosticLogFile)) return;
    if (fs.statSync(diagnosticLogFile).size < DIAGNOSTIC_LOG_MAX_BYTES) return;
    const oldest = diagnosticLogFile + "." + DIAGNOSTIC_LOG_ARCHIVES;
    if (fs.existsSync(oldest)) fs.unlinkSync(oldest);
    for (let index = DIAGNOSTIC_LOG_ARCHIVES - 1; index >= 1; index--) {
      const from = diagnosticLogFile + "." + index;
      const to = diagnosticLogFile + "." + (index + 1);
      if (fs.existsSync(from)) fs.renameSync(from, to);
    }
    fs.renameSync(diagnosticLogFile, diagnosticLogFile + ".1");
  } catch {
    // Logging must never prevent the application from starting or running.
  }
}

function writeDiagnosticLog(level, event, details = {}) {
  try {
    if (!diagnosticLogFile) return;
    rotateDiagnosticLogIfNeeded();
    const record = {
      timestamp: new Date().toISOString(),
      level,
      event,
      appVersion: app.getVersion(),
      pid: process.pid,
      details: normalizeLogValue(details),
    };
    fs.appendFileSync(diagnosticLogFile, JSON.stringify(record) + "\n", { encoding: "utf8", mode: 0o600 });
  } catch {
    // Logging must never crash the application.
  }
}

function initializeDiagnosticLogging() {
  const dataDirectory = process.env.KIOSK_DATA_DIR || path.join(app.getPath("userData"), "data");
  diagnosticLogDirectory = path.join(dataDirectory, "logs");
  fs.mkdirSync(diagnosticLogDirectory, { recursive: true });
  diagnosticLogFile = path.join(diagnosticLogDirectory, "toradelia-diagnostics.jsonl");

  for (const method of ["log", "info", "warn", "error"]) {
    const original = console[method].bind(console);
    console[method] = (...args) => {
      const level = method === "error" ? "error" : method === "warn" ? "warn" : "info";
      writeDiagnosticLog(level, "console." + method, { arguments: args });
      original(...args);
    };
  }

  process.on("uncaughtExceptionMonitor", (error, origin) => {
    writeDiagnosticLog("fatal", "process.uncaughtException", { origin, error });
  });
  process.on("unhandledRejection", (reason) => {
    writeDiagnosticLog("error", "process.unhandledRejection", { reason });
  });
  process.on("warning", (warning) => {
    writeDiagnosticLog("warn", "process.warning", { warning });
  });

  writeDiagnosticLog("info", "application.start", {
    platform: process.platform,
    architecture: process.arch,
    userDataDirectory: app.getPath("userData"),
    logFile: diagnosticLogFile,
  });
}

function isLocalAppUrl(target) {
  try {
    const url = new URL(target);
    return ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  } catch {
    return false;
  }
}

function isTrustedAuthUrl(target) {
  try {
    const hostname = new URL(target).hostname.toLowerCase();
    return (
      hostname === "accounts.google.com" ||
      hostname === "google.com" || hostname.endsWith(".google.com") ||
      hostname.endsWith(".googleusercontent.com") ||
      hostname.endsWith(".gstatic.com") ||
      hostname.endsWith(".firebaseapp.com") ||
      hostname.endsWith(".web.app")
    );
  } catch {
    return false;
  }
}

function isAllowedPopupUrl(target) {
  return target === "about:blank" || target.startsWith("about:blank#") ||
    isLocalAppUrl(target) || isTrustedAuthUrl(target);
}

function loadUserEnvironment() {
  const configPath = path.join(app.getPath("userData"), "app.env");
  if (!fs.existsSync(configPath)) return configPath;
  for (const rawLine of fs.readFileSync(configPath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    const key = match[1];
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (process.env[key] === undefined) process.env[key] = value;
  }
  return configPath;
}

function findFreePort(start = 3210, tries = 25) {
  return new Promise((resolve, reject) => {
    let port = start;
    const attempt = () => {
      if (tries-- <= 0) return reject(new Error("לא נמצא פורט פנוי להפעלת השרת המקומי."));
      const probe = net.createServer();
      probe.once("error", () => { port++; attempt(); });
      probe.listen(port, "127.0.0.1", () => probe.close((err) => {
        if (err) { port++; attempt(); } else resolve(port);
      }));
    };
    attempt();
  });
}

function waitForServer(url, maxAttempts = 100) {
  return new Promise((resolve, reject) => {
    let attempts = 0;
    const retry = () => {
      attempts++;
      if (attempts >= maxAttempts) return reject(new Error("השרת המקומי לא עלה בזמן. בדוק שההתקנה מלאה ושאין תוכנת אבטחה שחוסמת את האפליקציה."));
      setTimeout(check, 350);
    };
    const check = () => {
      const req = http.get(url, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode < 500) resolve();
        else retry();
      });
      req.setTimeout(1200, () => req.destroy(new Error("timeout")));
      req.on("error", retry);
    };
    check();
  });
}


function assertTrustedMainFrame(event) {
  if (!mainWindow || event.sender !== mainWindow.webContents || event.senderFrame !== event.sender.mainFrame) {
    throw new Error("בקשת סורק לא מורשית.");
  }
}

ipcMain.handle("toradelia:hi-sichosi-open", async event => {
  assertTrustedMainFrame(event);
  try {
    const url = `http://localhost:${activePort}/api/transcription/hi-sichosi`;
    const [cookie] = await event.sender.session.cookies.get({ url, name: "kitvei-feedback-session" });
    if (!cookie) return { opened: false, error: "יש להיכנס מחדש לחשבון הרשום." };
    const response = await fetch(url, {
      headers: { Cookie: cookie.name + "=" + cookie.value }, redirect: "error", signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) return { opened: false, error: response.status === 503
      ? "לא ניתן לבדוק את הרשאת היא שיחתי כרגע." : "הבחירה בהיא שיחתי אינה זמינה לחשבון זה." };
    const access = await response.json();
    if (access.allowed !== true || !Number.isFinite(access.idleSeconds)) return { opened: false };
    return await openHiSichosi(mainWindow, Math.max(15, access.idleSeconds));
  } catch (error) {
    writeDiagnosticLog("warn", "hi-sichosi.open.failed", { name: error?.name });
    return { opened: false, error: "לא ניתן לפתוח את היא שיחתי כרגע." };
  }
});

ipcMain.handle("toradelia:update-version", (event) => {
  assertTrustedMainFrame(event);
  return app.getVersion();
});

ipcMain.handle("toradelia:update-check", async (event) => {
  assertTrustedMainFrame(event);
  if (process.platform !== "win32" || !app.isPackaged || portableUpdateRunning) return null;
  try {
    return (await checkPortableUpdate(app.getVersion(), electronNet))?.version ?? null;
  } catch (error) {
    writeDiagnosticLog("warn", "update.check.failed", {
      error,
      githubFailures: error.cause?.errors?.map((failure) => failure.message),
    });
    return null;
  }
});

ipcMain.handle("toradelia:update-install", async (event, pin) => {
  assertTrustedMainFrame(event);
  if (portableUpdateRunning) return { ok: false, error: "עדכון כבר נמצא בתהליך." };
  if (process.platform !== "win32" || !app.isPackaged) {
    return { ok: false, error: "עדכון שקט זמין בגרסת Windows הניידת." };
  }
  if (typeof pin !== "string" || !/^\d{4,12}$/.test(pin)) return { ok: false, error: "נדרש קוד מנהל תקין." };
  portableUpdateRunning = true;
  let restarting = false;
  try {
    const auth = await fetch(`http://localhost:${activePort}/api/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin }),
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    if (!auth.ok || (await auth.json()).ok !== true) return { ok: false, error: "אימות קוד המנהל נכשל." };
    const sendStatus = (phase, version, percent) => {
      if (!event.sender.isDestroyed()) event.sender.send("toradelia:update-status", { phase, version, percent });
    };
    const version = await preparePortableUpdate({
      executable: process.execPath,
      appPath: app.getAppPath(),
      version: app.getVersion(),
      logPath: path.join(diagnosticLogDirectory, "portable-update.log"),
      onStatus: sendStatus,
      network: electronNet,
    });
    if (!version) return { ok: true };
    restarting = true;
    writeDiagnosticLog("info", "update.restarting", { version });
    setTimeout(() => app.quit(), 300);
    return { ok: true, version };
  } catch (error) {
    writeDiagnosticLog("error", "update.prepare.failed", { error });
    const message = error instanceof Error && /[א-ת]/.test(error.message)
      ? error.message
      : "הכנת העדכון נכשלה. בדוק את החיבור ל-GitHub ואת הרשאות הכתיבה בתיקיית התוכנה.";
    return { ok: false, error: message };
  } finally {
    if (!restarting) portableUpdateRunning = false;
  }
});

let fleetVersion = "";
let fleetCheckedAt = 0;
let fleetFailedAt = 0;
let fleetStationId;

function getFleetStationId() {
  if (fleetStationId) return fleetStationId;
  const file = path.join(process.env.KIOSK_DATA_DIR, "station-id");
  try {
    const saved = fs.readFileSync(file, "utf8").trim();
    if (/^[a-f0-9-]{36}$/.test(saved)) return fleetStationId = saved;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const id = randomUUID();
  fs.writeFileSync(file, id, { mode: 0o600 });
  return fleetStationId = id;
}

function fleetRetryFile() {
  return path.join(process.env.KIOSK_DATA_DIR, "station-update-attempt.json");
}

function previousFleetAttempt() {
  try {
    return JSON.parse(fs.readFileSync(fleetRetryFile(), "utf8"));
  } catch {
    return null;
  }
}

function fleetRetryPending(targetVersion) {
  const previous = previousFleetAttempt();
  return previous?.targetVersion === targetVersion &&
    compareVersions(targetVersion, app.getVersion()) > 0 &&
    Date.now() - previous.at < 30 * 60_000;
}

async function reportFleetStatus(state, apply = false, timeout = 50000) {
  const response = await fetch(`http://localhost:${activePort}/api/stations`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-kitvei-station-bridge": process.env.KITVEI_STATION_BRIDGE },
    body: JSON.stringify({ id: getFleetStationId(), name: os.hostname(), version: app.getVersion(), state, apply }),
    redirect: "error",
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) return null;
  return response.json();
}

ipcMain.handle("toradelia:startup-update-install", async (event) => {
  assertTrustedMainFrame(event);
  const targetVersion = startupUpdateVersion;
  if (!targetVersion || portableUpdateRunning || fleetRetryPending(targetVersion)) return false;
  startupUpdateVersion = "";
  portableUpdateRunning = true;
  let restarting = false;
  try {
    fs.writeFileSync(fleetRetryFile(), JSON.stringify({ targetVersion, at: Date.now() }), { mode: 0o600 });
    const version = await preparePortableUpdate({
      executable: process.execPath,
      appPath: app.getAppPath(),
      version: app.getVersion(),
      targetVersion,
      logPath: path.join(diagnosticLogDirectory, "portable-update.log"),
      onStatus: (phase, version, percent) => {
        if (!event.sender.isDestroyed()) event.sender.send("toradelia:update-status", { phase, version, percent });
      },
      network: electronNet,
    });
    if (!version) return false;
    restarting = true;
    writeDiagnosticLog("info", "update.startup.restarting", { version });
    setTimeout(() => app.quit(), 300);
    return true;
  } catch (error) {
    writeDiagnosticLog("warn", "update.startup.failed", { error });
    return false;
  } finally {
    if (!restarting) portableUpdateRunning = false;
  }
});

ipcMain.handle("toradelia:stations-sync", async (event, idle, startup) => {
  assertTrustedMainFrame(event);
  if (process.platform !== "win32" || !app.isPackaged || portableUpdateRunning) return null;
  try {
    const safeToApply = idle === true;
    const failedRecently = Date.now() - fleetFailedAt < 10 * 60_000 || Boolean(fleetRetryPending(fleetVersion));
    const result = await reportFleetStatus(failedRecently ? "failed" : safeToApply ? "available" : "busy", safeToApply, startup === true ? 15000 : 50000);
    if (!result) return null;
    fleetVersion = /^\d{1,5}\.\d{1,5}\.\d{1,5}-\d{1,5}$/.test(result.targetVersion) ? result.targetVersion : "";
    fleetCheckedAt = Date.now();
    return {
      config: result.config,
      updateReady: safeToApply && !failedRecently && fleetVersion !== "" && !fleetRetryPending(fleetVersion) &&
        compareVersions(fleetVersion, app.getVersion()) > 0,
    };
  } catch {
    return null;
  }
});

ipcMain.handle("toradelia:stations-install", async (event) => {
  assertTrustedMainFrame(event);
  if (process.platform !== "win32" || !app.isPackaged || portableUpdateRunning || !fleetVersion ||
      Date.now() - fleetCheckedAt > 60000 || Date.now() - fleetFailedAt < 10 * 60_000 ||
      compareVersions(fleetVersion, app.getVersion()) <= 0 || fleetRetryPending(fleetVersion)) return false;
  const targetVersion = fleetVersion;
  portableUpdateRunning = true;
  let restarting = false;
  let heartbeat;
  try {
    const current = await reportFleetStatus("updating");
    if (current?.targetVersion !== targetVersion) return false;
    heartbeat = setInterval(() => { void reportFleetStatus("updating", false, 15000).catch(() => {}); }, 60000);
    fs.writeFileSync(fleetRetryFile(), JSON.stringify({ targetVersion, at: Date.now() }), { mode: 0o600 });
    const version = await preparePortableUpdate({
      executable: process.execPath,
      appPath: app.getAppPath(),
      version: app.getVersion(),
      targetVersion,
      logPath: path.join(diagnosticLogDirectory, "portable-update.log"),
      onStatus: (phase, version, percent) => {
        if (!event.sender.isDestroyed()) event.sender.send("toradelia:update-status", { phase, version, percent });
      },
      network: electronNet,
    });
    if (!version) return false;
    restarting = true;
    writeDiagnosticLog("info", "stations.update.restarting", { version });
    setTimeout(() => app.quit(), 300);
    return true;
  } catch (error) {
    fleetFailedAt = Date.now();
    writeDiagnosticLog("warn", "stations.update.failed", { error });
    void reportFleetStatus("failed").catch(() => {});
    return false;
  } finally {
    if (heartbeat) clearInterval(heartbeat);
    if (!restarting) portableUpdateRunning = false;
  }
});

function getWiaScriptPath() {
  return path.join(app.getAppPath(), "electron", "wia-scan.ps1");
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

ipcMain.handle("toradelia:scanner-list", async (event) => {
  assertTrustedMainFrame(event);
  try {
    const result = await runWiaScript(["-Action", "list"], 30000);
    writeDiagnosticLog("info", "scanner.devices.detected", { count: result.devices?.length || 0 });
    return { ok: true, devices: result.devices || [] };
  } catch (error) {
    writeDiagnosticLog("error", "scanner.devices.failed", { error });
    return { ok: false, devices: [], error: error instanceof Error ? error.message : "איתור הסורקים נכשל." };
  }
});

ipcMain.handle("toradelia:scanner-scan", async (event, payload) => {
  assertTrustedMainFrame(event);
  let outputDirectory = "";
  try {
    const deviceId = String(payload?.deviceId || "").slice(0, 512);
    const duplex = payload?.duplex === true;
    const compatibilityMode = payload?.compatibilityMode === true;
    const fastMode = payload?.fastMode === true;
    const scale = Number(payload?.scale);
    if (!deviceId) throw new Error("יש לבחור סורק.");
    if (!Number.isInteger(scale) || scale < 50 || scale > 200) throw new Error("אחוז ההגדלה חייב להיות בין 50 ל-200.");
    outputDirectory = path.join(app.getPath("temp"), "KinyanDaatScans", randomUUID());
    fs.mkdirSync(outputDirectory, { recursive: true });
    const result = await runWiaScript([
      "-Action", "scan", "-DeviceId", deviceId, "-OutputDirectory", outputDirectory,
      "-Duplex", duplex ? "true" : "false", "-Scale", String(scale),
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
    writeDiagnosticLog("info", "scanner.scan.completed", { pageCount: files.length, totalBytes, duplex, scale, compatibilityMode, fastMode });
    return { ok: true, files, pageCount: files.length };
  } catch (error) {
    if (error?.code === "no-paper") return { ok: false, files: [], code: "no-paper", error: error.message };
    writeDiagnosticLog("error", "scanner.scan.failed", { error, duplex: payload?.duplex, scale: payload?.scale, compatibilityMode: payload?.compatibilityMode === true });
    return { ok: false, files: [], error: error instanceof Error ? error.message : "הסריקה נכשלה." };
  } finally {
    if (outputDirectory && fs.existsSync(outputDirectory)) {
      try { fs.rmSync(outputDirectory, { recursive: true, force: true }); } catch {}
    }
  }
});

ipcMain.handle("toradelia:select-folder", async () => {
  if (!mainWindow) return { canceled: true };
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "בחירת תיקיית תלמידים",
    properties: ["openDirectory"],
  });
  return result.canceled || !result.filePaths[0]
    ? { canceled: true }
    : { canceled: false, path: result.filePaths[0] };
});
ipcMain.handle("toradelia:print-original", async (event, payload) => {
  let tempFile = "";
  try {
    if (process.platform !== "win32") throw new Error("הדפסה מקורית זמינה בגרסת Windows בלבד.");
    if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error("בקשת הדפסה לא מורשית.");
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
    const tempDirectory = path.join(app.getPath("temp"), "KinyanDaatOriginalPrint");
    fs.mkdirSync(tempDirectory, { recursive: true });
    tempFile = path.join(tempDirectory, Date.now() + "-" + randomUUID() + extension);
    fs.writeFileSync(tempFile, bytes, { flag: "wx" });
    if (extension === ".pdf") {
      const candidates = [
        path.join(process.resourcesPath || "", "SumatraPDF.exe"),
        path.join(app.getAppPath(), "electron", "SumatraPDF.exe"),
        path.join(app.getAppPath(), "SumatraPDF.exe"),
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
});

function createStartupSplash() {
  const splash = new BrowserWindow({
    width: 420, height: 360, show: false, center: true, frame: false, transparent: true,
    backgroundColor: "#00000000", alwaysOnTop: true, focusable: false, resizable: false,
    skipTaskbar: true, hasShadow: false, webPreferences: { sandbox: true, contextIsolation: true },
  });
  const minimumDisplay = new Promise(resolve => {
    const showSplash = () => {
      clearTimeout(loadTimeout);
      if (splash.isDestroyed()) {
        resolve();
        return;
      }
      splash.showInactive();
      setTimeout(resolve, 3500);
    };
    const loadTimeout = setTimeout(() => {
      splash.removeListener("ready-to-show", showSplash);
      resolve();
    }, 5000);
    splash.once("ready-to-show", showSplash);
    splash.loadFile(path.join(app.getAppPath(), "electron", "startup-splash.html")).catch(error => {
      clearTimeout(loadTimeout);
      splash.removeListener("ready-to-show", showSplash);
      writeDiagnosticLog("warn", "window.splash.failed", { error });
      resolve();
    });
  });
  return { splash, minimumDisplay };
}

async function findStartupUpdate() {
  if (process.platform !== "win32" || !app.isPackaged || portableUpdateReadyFile) return "";
  try {
    const available = await checkPortableUpdate(app.getVersion(), electronNet, undefined, AbortSignal.timeout(8000));
    return available && !fleetRetryPending(available.version) ? available.version : "";
  } catch (error) {
    writeDiagnosticLog("warn", "update.startup.check-failed", { error });
    return "";
  }
}

function createWindow(url, startup) {
  Menu.setApplicationMenu(null);
  mainWindow = new BrowserWindow({
    width: 1366, height: 850, minWidth: 1024, minHeight: 640,
    show: false, backgroundColor: "#f9ece0", title: "כתבי דעת",
    icon: path.join(app.getAppPath(), "182b1da6-2942-43c4-8971-c140c46ee0b8.jfif"),
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      preload: path.join(app.getAppPath(), "electron", "preload.cjs"),
      backgroundThrottling: true,
    }
  });
  mainWindow.once("ready-to-show", async () => {
    if (startup) await startup.minimumDisplay;
    if (!mainWindow || mainWindow.isDestroyed()) return;
    writeDiagnosticLog("info", "window.ready-to-show", { url });
    mainWindow.show();
    if (startup && !startup.splash.isDestroyed()) startup.splash.destroy();
    mainWindow.focus();
  });
  mainWindow.webContents.on("did-finish-load", () => {
    writeDiagnosticLog("info", "renderer.did-finish-load", { url: mainWindow?.webContents.getURL() });
  });
  mainWindow.webContents.on("did-fail-load", (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    writeDiagnosticLog("error", "renderer.did-fail-load", { errorCode, errorDescription, url: validatedURL, isMainFrame });
  });
  mainWindow.webContents.on("render-process-gone", (_event, details) => {
    writeDiagnosticLog("fatal", "renderer.process-gone", details);
  });
  mainWindow.webContents.on("unresponsive", () => {
    writeDiagnosticLog("error", "renderer.unresponsive", {});
  });
  mainWindow.webContents.on("responsive", () => {
    writeDiagnosticLog("info", "renderer.responsive", {});
  });
  mainWindow.webContents.on("console-message", (_event, detailsOrLevel, legacyMessage, lineNumber, sourceId) => {
    const details = detailsOrLevel && typeof detailsOrLevel === "object"
      ? detailsOrLevel
      : { level: detailsOrLevel, message: legacyMessage, lineNumber, sourceId };
    const rawLevel = String(details.level ?? "info").toLowerCase();
    const level = rawLevel === "3" || rawLevel === "error" ? "error"
      : rawLevel === "2" || rawLevel === "warning" || rawLevel === "warn" ? "warn" : "info";
    writeDiagnosticLog(level, "renderer.console", details);
  });

  // Firebase Auth פותח תחילה about:blank ואז מנווט לחלון ההזדהות.
  // חסימת about:blank משאירה חלון לבן או מונעת מהחלון להתחלף למסך Google.
  mainWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    if (isNedarimPaymentUrl(target)) {
      void openNedarimPayment(mainWindow, target).catch(() => {
        writeDiagnosticLog("warn", "unit-topup.open.failed", {});
        dialog.showErrorBox("הטענת יחידות", "לא ניתן לטעון את נדרים פלוס בחלון התשלום.");
      });
      return { action: "deny" };
    }
    return isAllowedPopupUrl(target) ? { action: "allow" } : { action: "deny" };
  });
  mainWindow.webContents.on("did-create-window", (popupWindow) => {
    // גם חלונות התחברות נשארים מוגבלים ל-Google/Firebase ולשרת המקומי.
    popupWindow.webContents.setWindowOpenHandler(({ url: target }) => {
      return isAllowedPopupUrl(target) ? { action: "allow" } : { action: "deny" };
    });
    const guardPopupNavigation = (event, target) => {
      // התחל עם about:blank מותר, אחרת Firebase Auth עלול להיתקע בחלון לבן.
      // אחרי כן מותרות רק כתובות של היישום המקומי או ספקי Google/Firebase.
      if (!isAllowedPopupUrl(target)) {
        event.preventDefault();
        try {
          const blockedOrigin = new URL(target).origin;
          console.warn("[auth-popup] blocked navigation origin:", blockedOrigin);
        } catch {
          console.warn("[auth-popup] blocked non-URL navigation");
        }
      }
    };
    popupWindow.webContents.on("will-navigate", guardPopupNavigation);
    popupWindow.webContents.on("will-redirect", guardPopupNavigation);
  });
  mainWindow.webContents.on("will-navigate", (event, target) => {
    let u;
    try { u = new URL(target); } catch { event.preventDefault(); return; }
    if (!["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)) event.preventDefault();
  });
  mainWindow.on("unresponsive", () => writeDiagnosticLog("error", "window.unresponsive", {}));
  mainWindow.on("closed", () => { writeDiagnosticLog("info", "window.closed", {}); mainWindow = null; app.quit(); });
  mainWindow.loadURL(url).then(() => {
    try {
      markPortableUpdateReady(process.execPath, portableUpdateReadyFile, app.getVersion());
    } catch (error) {
      writeDiagnosticLog("error", "update.ready-marker.failed", { error });
    }
  }).catch((err) => {
    writeDiagnosticLog("fatal", "window.load-url-failed", { error: err });
    if (!portableUpdateReadyFile) dialog.showErrorBox("כתבי דעת", `לא ניתן לפתוח את האפליקציה: ${err.message}`);
    app.quit();
  });
}

app.whenReady().then(async () => {
  if (!app.requestSingleInstanceLock()) { writeDiagnosticLog("warn", "application.second-instance-blocked", {}); app.quit(); return; }
  // app.env נשאר אופציונלי להגדרות מתקדמות בלבד. נתוני הקיוסק נשמרים מקומית.
  loadUserEnvironment();
  process.env.KITVEI_STATION_BRIDGE = randomUUID() + randomUUID();
  process.env.KIOSK_DATA_DIR = path.join(app.getPath("userData"), "data");
  initializeDiagnosticLogging();
  // קובץ הרישומים נגיש למשתמש בתיקיית המסמכים, ונותר גם אחרי עדכון התוכנה.
  process.env.KIOSK_REGISTRATIONS_FILE = path.join(app.getPath("documents"), "ToraDelia-Registrations.csv");
  try {
    const startup = process.platform === "win32" && app.isPackaged ? createStartupSplash() : null;
    const update = findStartupUpdate();
    const standaloneDir = path.join(app.getAppPath(), "standalone");
    const serverScript = path.join(standaloneDir, "server.js");
    if (!fs.existsSync(serverScript)) throw new Error(`קובץ השרת לא נמצא: ${serverScript}`);
    writeDiagnosticLog("info", "server.starting", { standaloneDir, serverScript });
    activePort = await findFreePort();
    writeDiagnosticLog("info", "server.port-selected", { port: activePort });
    process.env.PORT = String(activePort);
    process.env.HOSTNAME = "localhost";
    process.env.NEXT_TELEMETRY_DISABLED = "1";
    process.chdir(standaloneDir);
    // Next.js runs in the main process. Use Chromium's system proxy for Google Workspace requests.
    globalThis.__kitveiGoogleWorkspaceFetch = (url, options) =>
      electronNet.fetch(url, { ...options, credentials: "omit", bypassCustomProtocolHandlers: true });
    require(serverScript);
    const appUrl = `http://localhost:${activePort}`;
    const [, available] = await Promise.all([waitForServer(appUrl), update]);
    startupUpdateVersion = available;
    writeDiagnosticLog("info", "server.ready", { url: appUrl });
    createWindow(startupUpdateVersion ? appUrl + "/?startupUpdate=1" : appUrl, startup);
  } catch (err) {
    writeDiagnosticLog("fatal", "application.startup-failed", { error: err, port: activePort, cwd: process.cwd() });
    if (!portableUpdateReadyFile) dialog.showErrorBox("שגיאה בהפעלת כתבי דעת", err instanceof Error ? err.stack || err.message : String(err));
    app.quit();
  }
});
app.on("second-instance", () => writeDiagnosticLog("info", "application.second-instance", {}));
app.on("before-quit", () => writeDiagnosticLog("info", "application.before-quit", {}));
app.on("window-all-closed", () => { writeDiagnosticLog("info", "application.window-all-closed", {}); app.quit(); });
