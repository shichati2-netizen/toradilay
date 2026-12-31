const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const http = require("node:http");
const { createWindowsScriptFetch } = require("./windows-script-fetch.cjs");
const { randomUUID, timingSafeEqual } = require("node:crypto");

const appDirectory = path.resolve(__dirname, "..");
const installRoot = path.resolve(appDirectory, "../..");
const executable = path.join(installRoot, "Kinyan-Daat.exe");
const userDirectory = path.join(process.env.APPDATA || os.homedir(), "ToraDeliaKiosk-Tauri");
const dataDirectory = path.join(userDirectory, "data");
const cacheRoot = path.join(process.env.LOCALAPPDATA || userDirectory, "KitveiDaat", "tauri-runtime");
const { version } = require(path.join(appDirectory, "package.json"));
const { prepareDesktopRuntime, pruneDesktopRuntime } = require(path.join(appDirectory, "electron", "desktop-runtime.cjs"));
const { createNativeServices } = require(path.join(appDirectory, "electron", "native-services.cjs"));
const { checkPortableUpdate, preparePortableUpdate, markPortableUpdateReady, compareVersions } = require(path.join(appDirectory, "electron", "portable-update.cjs"));

const bridge = randomUUID() + randomUUID();
const internal = randomUUID() + randomUUID();
const launcherPid = Number(process.env.KITVEI_TAURI_LAUNCHER_PID);
const readyMarker = process.env.KINYAN_DAAT_UPDATE_READY_FILE;
delete process.env.KINYAN_DAAT_UPDATE_READY_FILE;

let origin, appPort, stationVersion, stationCheckedAt, startupVersion;
let startupCheck;
let progress = null, updating = false, stopAfterUpdate = false, wroteReady = false;
const resultsFile = path.join(dataDirectory, "logs", "tauri-diagnostics.jsonl");
let startupStage = "profile";

function log(level, event, details = {}) {
  try {
    // The shared native services may supply file names and scanner-specific errors.
    // Keep those details out of this diagnostic stream.
    const safe = Object.fromEntries(Object.entries(details).filter(([, value]) => typeof value === "number" || typeof value === "boolean"));
    fs.appendFileSync(resultsFile, JSON.stringify({ timestamp: new Date().toISOString(), level, event, appVersion: version, details: safe }) + "\n");
  } catch {}
}

const native = createNativeServices({
  nativeDirectory: path.join(appDirectory, "electron"), resourcesDirectory: path.dirname(appDirectory),
  tempDirectory: os.tmpdir(), writeDiagnosticLog: log,
});

function loadEnvironment() {
  const file = path.join(userDirectory, "app.env");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const pair = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!pair || process.env[pair[1]] !== undefined) continue;
    process.env[pair[1]] = pair[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}

async function listen(server, start) {
  const preferred = Array.from({ length: 25 }, (_, index) => start + index);
  for (const port of [...preferred, 0]) {
    try {
      await new Promise((resolve, reject) => {
        server.once("error", reject).listen(port, "127.0.0.1", () => {
          server.removeListener("error", reject);
          resolve();
        });
      });
      return server.address().port;
    } catch (error) {
      if (port === 0 || !["EADDRINUSE", "EACCES"].includes(error.code)) throw error;
    }
  }
  throw new Error("לא נמצא פורט פנוי להפעלת השרת המקומי.");
}

async function waitForNext() {
  for (let attempt = 0; attempt < 120; attempt++) {
    try {
      const response = await fetch(`http://127.0.0.1:${appPort}/api/health`, { signal: AbortSignal.timeout(1000) });
      if (response.ok) { await response.body?.cancel(); return; }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error("השרת המקומי לא עלה בזמן.");
}

function send(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  response.end(JSON.stringify(data));
}

async function body(request, limit) {
  const length = Number(request.headers["content-length"]);
  if (length > limit) throw new Error("נפח הבקשה חורג מהמגבלה.");
  const buffers = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw new Error("נפח הבקשה חורג מהמגבלה.");
    buffers.push(chunk);
  }
  return Buffer.concat(buffers);
}

function validBridge(request) {
  const supplied = Buffer.from(String(request.headers["x-kitvei-desktop"] || ""));
  const expected = Buffer.from(bridge);
  return request.method === "POST" && request.headers.origin === origin &&
    supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

async function stationReport(state, apply, timeout) {
  const idFile = path.join(dataDirectory, "station-id");
  let id;
  try {
    id = fs.readFileSync(idFile, "utf8").trim();
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    id = randomUUID();
    fs.writeFileSync(idFile, id, { mode: 0o600, flag: "wx" });
  }
  if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error("מזהה העמדה אינו תקין.");
  const response = await fetch(`${origin}/api/stations`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-kitvei-station-bridge": internal },
    body: JSON.stringify({ id, name: os.hostname(), version, state, apply }),
    redirect: "error", signal: AbortSignal.timeout(timeout),
  });
  return response.ok ? await response.json() : null;
}

const checkUpdate = target => checkPortableUpdate(version, globalThis, target, undefined, "tauri");

async function installUpdate(targetVersion) {
  if (updating) return null;
  updating = true;
  progress = null;
  try {
    const installed = await preparePortableUpdate({
      executable, appPath: appDirectory, version, targetVersion, launcherPid,
      logPath: path.join(dataDirectory, "logs", "portable-update.log"), network: globalThis, channel: "tauri",
      onStatus: (phase, target, percent) => { progress = { phase, version: target, percent }; },
    });
    if (installed) {
      stopAfterUpdate = true;
      // Wait for the response to reach the UI before handing over to the updater.
      setTimeout(() => console.log("KITVEI_RESTART"), 500);
    }
    return installed;
  } finally {
    if (!stopAfterUpdate) {
      updating = false;
      progress = null;
    }
  }
}

async function handleBridge(request, response, url) {
  if (!validBridge(request)) return send(response, 403, { error: "בקשת Windows לא מורשית." });
  const operation = url.pathname.slice("/_kitvei_desktop/".length);
  if (operation === "print") {
    const bytes = await body(request, 120 * 1024 * 1024);
    return send(response, 200, await native.printOriginalFile({ fileName: url.searchParams.get("name"), mimeType: url.searchParams.get("mime"), bytes }));
  }
  const payload = JSON.parse((await body(request, 64 * 1024)).toString("utf8") || "null");
  switch (operation) {
    case "ready":
      if (!wroteReady) {
        if (readyMarker) markPortableUpdateReady(executable, readyMarker, version);
        if (process.env.KITVEI_TAURI_SMOKE_FILE) {
          await fsp.writeFile(process.env.KITVEI_TAURI_SMOKE_FILE + ".bridge", "ready");
        }
        wroteReady = true;
      }
      return send(response, 200, true);
    case "version": return send(response, 200, version);
    case "scanners": return send(response, 200, await native.listScanners());
    case "scan": return send(response, 200, await native.scanWithScanner(payload));
    case "update-progress": return send(response, 200, progress);
    case "check-update": {
      const result = updating ? null : await checkUpdate().catch(() => null);
      return send(response, 200, result?.version ?? null);
    }
    case "install-update": {
      const pin = payload?.pin;
      if (typeof pin !== "string" || !/^\d{4,12}$/.test(pin)) return send(response, 200, { ok: false, error: "נדרש קוד מנהל תקין." });
      const auth = await fetch(`${origin}/api/admin/login`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pin }),
        redirect: "error", signal: AbortSignal.timeout(10000),
      });
      if (!auth.ok || (await auth.json()).ok !== true) return send(response, 200, { ok: false, error: "אימות קוד המנהל נכשל." });
      if (updating) return send(response, 200, { ok: false, error: "עדכון כבר נמצא בתהליך." });
      return send(response, 200, { ok: true, version: (await installUpdate()) ?? undefined });
    }
    case "check-startup": {
      if (process.env.KITVEI_TAURI_SMOKE_FILE || readyMarker || updating) return send(response, 200, null);
      startupCheck ??= checkPortableUpdate(version, globalThis, undefined, AbortSignal.timeout(8000), "tauri")
        .then(result => result?.version ?? null)
        .catch(() => null);
      startupVersion = await startupCheck;
      return send(response, 200, startupVersion);
    }
    case "install-startup": {
      if (!startupVersion) return send(response, 200, false);
      const target = startupVersion;
      startupVersion = undefined;
      return send(response, 200, Boolean(await installUpdate(target)));
    }
    case "station": {
      if (updating) return send(response, 200, null);
      const idle = payload?.idle === true;
      const result = await stationReport(idle ? "available" : "busy", idle, payload?.startup === true ? 15000 : 50000).catch(() => null);
      const target = result?.targetVersion;
      const candidate = idle && /^\d{1,5}\.\d{1,5}\.\d{1,5}-\d{1,5}$/.test(target || "") && compareVersions(target, version) > 0
        ? await checkUpdate(target).catch(() => null) : null;
      stationVersion = candidate?.version;
      stationCheckedAt = Date.now();
      return send(response, 200, result ? { config: result.config, updateReady: Boolean(stationVersion) } : null);
    }
    case "install-station": {
      if (!stationVersion || Date.now() - stationCheckedAt > 60000) return send(response, 200, false);
      const target = stationVersion;
      stationVersion = undefined;
      const report = await stationReport("updating", false, 15000).catch(() => null);
      return send(response, 200, report?.targetVersion === target && Boolean(await installUpdate(target)));
    }
    default: return send(response, 404, { error: "פעולה לא קיימת." });
  }
}

function handleRequest(request, response) {
  if (request.headers.host !== new URL(origin).host) return send(response, 403, { error: "כתובת מקומית לא מורשית." });
  const url = new URL(request.url || "/", origin);
  if (url.origin !== origin) return send(response, 403, { error: "כתובת מקומית לא מורשית." });
  if (url.pathname.startsWith("/_kitvei_desktop/")) {
    void handleBridge(request, response, url).catch(error => {
      log("error", "desktop.bridge.failed");
      if (!response.headersSent && !response.destroyed) send(response, 500, { error: error.message || "פעולת Windows נכשלה." });
    });
    return;
  }
  const endpoint = http.request({ host: "127.0.0.1", port: appPort, path: request.url, method: request.method, headers: request.headers },
    upstream => {
      response.writeHead(upstream.statusCode, upstream.headers);
      upstream.pipe(response);
      response.on("close", () => upstream.destroy());
    });
  endpoint.on("error", () => {
    if (!response.headersSent) send(response, 503, { error: "השרת המקומי אינו זמין." });
    else response.destroy();
  });
  request.on("aborted", () => endpoint.destroy());
  request.pipe(endpoint);
}

async function main() {
  if (!Number.isSafeInteger(launcherPid) || launcherPid < 1) throw new Error("A desktop launcher is required.");
  const master = path.join(path.dirname(userDirectory), "ToraDeliaKiosk");
  if (!fs.existsSync(userDirectory) && fs.existsSync(master)) {
    await fsp.mkdir(userDirectory, { recursive: true });
    for (const relative of ["app.env", "data/kiosk-settings.json"]) {
      const from = path.join(master, relative), to = path.join(userDirectory, relative);
      if (fs.existsSync(from)) {
        await fsp.mkdir(path.dirname(to), { recursive: true });
        await fsp.copyFile(from, to, fs.constants.COPYFILE_EXCL);
      }
    }
  }
  await fsp.mkdir(path.dirname(resultsFile), { recursive: true });
  loadEnvironment();
  process.env.KIOSK_DATA_DIR = dataDirectory;
  process.env.KIOSK_REGISTRATIONS_FILE = path.join(userDirectory, "ToraDelia-Registrations.csv");
  process.env.KITVEI_STATION_BRIDGE = internal;
  process.env.NODE_ENV = "production";
  process.env.NEXT_TELEMETRY_DISABLED = "1";
  const parentCheck = setInterval(() => {
    try { process.kill(launcherPid, 0); } catch { process.exit(); }
  }, 2000);
  parentCheck.unref();

  startupStage = "ports";
  const server = http.createServer(handleRequest);
  const publicPort = await listen(server, 3210);
  origin = `http://localhost:${publicPort}`;
  const probe = http.createServer();
  appPort = await listen(probe, 39100);
  await new Promise(resolve => probe.close(resolve));
  process.env.HOSTNAME = "127.0.0.1";
  process.env.PORT = String(appPort);
  startupStage = "runtime";
  const runtime = await prepareDesktopRuntime(path.join(appDirectory, "standalone"), cacheRoot);
  process.chdir(runtime);
  startupStage = "local-server";
  globalThis.__kitveiGoogleWorkspaceFetch = createWindowsScriptFetch();
  require(path.join(runtime, "server.js"));
  await waitForNext();
  void pruneDesktopRuntime(cacheRoot, runtime).catch(() => {});
  console.log("KITVEI_READY " + JSON.stringify({ origin, bridge }));
}
main().catch(error => {
  const detail = error instanceof Error ? error.message : String(error);
  process.stderr.write("KITVEI_STARTUP_ERROR [" + startupStage + "] " + detail.replace(/[\r\n]+/g, " ") + "\n",
    () => process.exit(1));
});
