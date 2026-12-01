const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { execFile, spawn } = require("node:child_process");
const { promisify } = require("node:util");
const { Readable, Transform } = require("node:stream");
const { pipeline } = require("node:stream/promises");
const { setTimeout: delay } = require("node:timers/promises");

const repo = "shichati2-netizen/toradilay";
const releaseApi = `https://api.github.com/repos/${repo}/releases?per_page=30`;
const tagPrefix = "portable-windows-v";
const exeName = "Kinyan-Daat.exe";
const downloadHosts = new Set(["github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"]);
const maxPackageBytes = 1024 ** 3;
const powershell = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");

function versionParts(version) {
  if (!/^\d{1,5}\.\d{1,5}\.\d{1,5}-\d{1,5}$/.test(version)) return null;
  return version.split(/[.-]/).map(Number);
}

function compareVersions(first, second) {
  const a = versionParts(first);
  const b = versionParts(second);
  if (!a || !b) throw new Error("מספר הגרסה אינו תקין.");
  for (let index = 0; index < a.length; index++) {
    if (a[index] !== b[index]) return a[index] - b[index];
  }
  return 0;
}

function selectUpdate(releases, installedVersion) {
  if (!Array.isArray(releases) || !versionParts(installedVersion)) throw new Error("לא ניתן לקרוא את רשימת הגרסאות.");
  let latest = null;
  for (const release of releases) {
    if (!release || release.draft || release.prerelease || !release.tag_name?.startsWith(tagPrefix)) continue;
    const version = release.tag_name.slice(tagPrefix.length);
    if (!versionParts(version) || compareVersions(version, installedVersion) <= 0 ||
        (latest && compareVersions(version, latest.version) <= 0)) continue;
    const name = `Kinyan-Daat-Windows-v${version}.zip`;
    const url = `https://github.com/${repo}/releases/download/${release.tag_name}/${name}`;
    const asset = release.assets?.find((candidate) => candidate.name === name && candidate.browser_download_url === url);
    latest = { version, url, asset };
  }
  if (!latest) return null;
  const { version, url, asset } = latest;
  if (!asset || !/^sha256:[a-f0-9]{64}$/i.test(asset.digest) ||
      !Number.isSafeInteger(asset.size) || asset.size < 1 || asset.size > maxPackageBytes) {
    throw new Error("הגרסה החדשה עדיין אינה זמינה להורדה מאומתת. נסה שוב בהמשך.");
  }
  return { version, url, size: asset.size, digest: asset.digest.slice(7).toLowerCase() };
}

async function getDownload(url, signal, request) {
  for (let redirects = 0; redirects < 5; redirects++) {
    const target = new URL(url);
    if (target.protocol !== "https:" || target.port || target.username || target.password || !downloadHosts.has(target.hostname)) {
      throw new Error("ההורדה הופנתה לכתובת שאינה מורשית.");
    }
    const response = await request(target.href, { signal, redirect: "manual" });
    if (response.status >= 300 && response.status < 400) {
      const next = response.headers.get("location");
      await response.body?.cancel();
      if (!next) throw new Error("כתובת ההורדה אינה זמינה.");
      url = new URL(next, target).href;
      continue;
    }
    if (response.ok && response.body) return response;
    await response.body?.cancel();
    throw new Error(`הורדת העדכון נכשלה (HTTP ${response.status}).`);
  }
  throw new Error("הורדת העדכון הופנתה יותר מדי פעמים.");
}

async function downloadUpdate(update, destination, request) {
  const response = await getDownload(update.url, AbortSignal.timeout(20 * 60 * 1000), request);
  const hash = createHash("sha256");
  let total = 0;
  const check = new Transform({
    transform(chunk, _encoding, done) {
      total += chunk.length;
      if (total > update.size) return done(new Error("גודל ההורדה חורג מגודל החבילה הרשמית."));
      hash.update(chunk);
      done(null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(response.body), check, fs.createWriteStream(destination, { flags: "wx" }));
  if (total !== update.size || hash.digest("hex") !== update.digest) {
    throw new Error("קובץ העדכון לא עבר אימות SHA-256. ההתקנה הקיימת נשארה ללא שינוי.");
  }
}

function powerShellArgs(script, action, stage, root, version) {
  return ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script,
    "-Action", action, "-Stage", stage, "-InstallDirectory", root, "-Version", version];
}

async function armUpdate(script, stage, root, version, logPath) {
  const args = powerShellArgs(script, "apply", stage, root, version);
  const child = spawn(powershell, [...args, "-OldPid", String(process.pid), "-LogPath", logPath], {
    cwd: root, detached: true, stdio: "ignore", windowsHide: true,
  });
  let childError;
  child.on("error", (error) => { childError = error; });
  for (let attempt = 0; attempt < 100; attempt++) {
    if (childError || child.exitCode !== null) break;
    if (fs.existsSync(path.join(stage, "armed"))) {
      child.unref();
      return;
    }
    await delay(100);
  }
  child.kill();
  throw new Error("רכיב ההתקנה לא הצליח להיערך להפעלה מחדש.", { cause: childError });
}

async function preparePortableUpdate({ executable, appPath, version, logPath, onStatus, request = fetch }) {
  const root = path.dirname(executable);
  if (path.basename(executable).toLowerCase() !== exeName.toLowerCase() ||
      path.relative(root, appPath).toLowerCase() !== path.join("resources", "app").toLowerCase()) {
    throw new Error("עדכון שקט זמין בגרסת Windows הניידת.");
  }
  onStatus("checking");
  const response = await request(releaseApi, {
    headers: { Accept: "application/vnd.github+json" }, redirect: "error", signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`לא ניתן לבדוק עדכונים כרגע (HTTP ${response.status}).`);
  const update = selectUpdate(await response.json(), version);
  if (!update) return null;

  let stage;
  try {
    stage = await fsp.mkdtemp(path.join(root, ".kinyan-daat-update-"));
    onStatus("downloading", update.version);
    await downloadUpdate(update, path.join(stage, "package.zip"), request);
    onStatus("preparing", update.version);
    const script = path.join(stage, "portable-update.ps1");
    await fsp.copyFile(path.join(appPath, "electron", "portable-update.ps1"), script);
    const execute = promisify(execFile);
    await execute(powershell, powerShellArgs(script, "prepare", stage, root, update.version), {
      cwd: root, windowsHide: true, timeout: 10 * 60 * 1000,
    });
    await armUpdate(script, stage, root, update.version, logPath);
    return update.version;
  } catch (error) {
    if (stage) await fsp.rm(stage, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
}

function markPortableUpdateReady(executable, marker, version) {
  if (!marker || !versionParts(version)) return;
  const stage = path.dirname(marker);
  if (path.basename(marker) !== "ready" || !path.basename(stage).startsWith(".kinyan-daat-update-") ||
      path.dirname(stage).toLowerCase() !== path.dirname(executable).toLowerCase()) return;
  fs.writeFileSync(marker, version, { flag: "wx" });
}

module.exports = { preparePortableUpdate, markPortableUpdateReady, selectUpdate };
