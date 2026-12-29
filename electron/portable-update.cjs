const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { spawn } = require("node:child_process");
const { Readable, Transform } = require("node:stream");
const { pipeline } = require("node:stream/promises");
const { setTimeout: delay } = require("node:timers/promises");

const repo = "shichati2-netizen/toradilay";
const releasesApi = `https://api.github.com/repos/${repo}/releases`;
const desktopChannels = {
  electron: { tagPrefix: "portable-windows-v", assetPrefix: "Kinyan-Daat" },
  tauri: { tagPrefix: "tauri-windows-v", assetPrefix: "Kinyan-Daat-Tauri" },
};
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

function selectUpdate(releases, installedVersion, targetVersion, channel = "electron") {
  const { tagPrefix, assetPrefix } = desktopChannels[channel];
  if (!Array.isArray(releases) || !versionParts(installedVersion)) throw new Error("לא ניתן לקרוא את רשימת הגרסאות.");
  let latest = null;
  for (const release of releases) {
    if (!release || release.draft || release.prerelease || !release.tag_name?.startsWith(tagPrefix)) continue;
    const version = release.tag_name.slice(tagPrefix.length);
    if (!versionParts(version) || (targetVersion && version !== targetVersion) || compareVersions(version, installedVersion) <= 0 ||
        (latest && compareVersions(version, latest.version) <= 0)) continue;
    latest = { version, release };
  }
  if (!latest) return null;
  const { version, release } = latest;
  const names = [
    `${assetPrefix}-Update-v${installedVersion}-to-v${version}.zip`,
    `${assetPrefix}-Windows-v${version}.zip`,
  ];
  for (const name of names) {
    const url = `https://github.com/${repo}/releases/download/${release.tag_name}/${name}`;
    const asset = release.assets?.find((candidate) => candidate.name === name && candidate.browser_download_url === url);
    if (asset && /^sha256:[a-f0-9]{64}$/i.test(asset.digest) &&
        Number.isSafeInteger(asset.size) && asset.size > 0 && asset.size <= maxPackageBytes) {
      return { version, url, size: asset.size, digest: asset.digest.slice(7).toLowerCase() };
    }
  }
  throw new Error("הגרסה החדשה עדיין אינה זמינה להורדה מאומתת. נסה שוב בהמשך.");
}

function verifyDownloadUrl(url) {
  const target = new URL(url);
  if (target.protocol !== "https:" || target.port || target.username || target.password || !downloadHosts.has(target.hostname)) {
    throw new Error("ההורדה הופנתה לכתובת שאינה מורשית.");
  }
}

function getDownload(url, signal, network) {
  verifyDownloadUrl(url);
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const request = network.request({ url, redirect: "manual", credentials: "omit" });
    const abort = () => {
      request.abort();
      reject(signal.reason);
    };
    let redirects = 0;
    signal.addEventListener("abort", abort, { once: true });
    request.once("close", () => signal.removeEventListener("abort", abort));
    request.once("error", reject);
    request.on("redirect", (_status, _method, target) => {
      try {
        if (++redirects > 5) throw new Error("הורדת העדכון הופנתה יותר מדי פעמים.");
        verifyDownloadUrl(target);
        request.followRedirect();
      } catch (error) {
        request.abort();
        reject(error);
      }
    });
    request.once("response", (response) => {
      if (response.statusCode !== 200) {
        response.resume();
        reject(new Error(`הורדת העדכון נכשלה (HTTP ${response.statusCode}).`));
        return;
      }
      resolve(response);
    });
    request.end();
  });
}

async function fetchDownload(initialUrl, signal, network) {
  let url = initialUrl;
  for (let redirects = 0; redirects <= 5; redirects++) {
    verifyDownloadUrl(url);
    const response = await network.fetch(url, { redirect: "manual", signal });
    if (response.status === 200 && response.body) return Readable.fromWeb(response.body);
    const location = response.headers.get("location");
    await response.body?.cancel();
    if (response.status < 300 || response.status >= 400 || !location) {
      throw new Error(`הורדת העדכון נכשלה (HTTP ${response.status}).`);
    }
    url = new URL(location, url).href;
  }
  throw new Error("הורדת העדכון הופנתה יותר מדי פעמים.");
}

async function downloadUpdate(update, destination, network, onProgress) {
  let percent = 0;
  onProgress(percent);
  const signal = AbortSignal.timeout(20 * 60 * 1000);
  const response = typeof network.request === "function"
    ? await getDownload(update.url, signal, network)
    : await fetchDownload(update.url, signal, network);
  const hash = createHash("sha256");
  let total = 0;
  const check = new Transform({
    transform(chunk, _encoding, done) {
      total += chunk.length;
      if (total > update.size) return done(new Error("גודל ההורדה חורג מגודל החבילה הרשמית."));
      hash.update(chunk);
      const nextPercent = Math.min(99, Math.floor(total * 100 / update.size));
      if (nextPercent > percent) {
        percent = nextPercent;
        onProgress(percent);
      }
      done(null, chunk);
    },
  });
  await pipeline(response, check, fs.createWriteStream(destination, { flags: "wx" }), { signal });
  if (total !== update.size || hash.digest("hex") !== update.digest) {
    throw new Error("קובץ העדכון לא עבר אימות SHA-256. ההתקנה הקיימת נשארה ללא שינוי.");
  }
  onProgress(100);
}

function powerShellArgs(script, action, stage, root, version) {
  return ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script,
    "-Action", action, "-Stage", stage, "-InstallDirectory", root, "-Version", version];
}

async function startInstaller(script, stage, root, version, logPath, onProgress, launcherPid) {
  // On Windows the bootstrap starts PowerShell outside Node's child-process job.
  const args = powerShellArgs(script, process.platform === "win32" ? "launch" : "install", stage, root, version);
  const launchLog = path.join(path.dirname(logPath), "portable-update-launch.log");
  const output = await fsp.open(launchLog, "w");
  const child = spawn(powershell, [...args, "-OldPid", String(launcherPid), "-LogPath", logPath], {
    cwd: root, stdio: ["ignore", output.fd, output.fd], windowsHide: true,
  });
  let launchError;
  child.on("error", (error) => { launchError = error; });
  await output.close();
  const stopped = () => Boolean(launchError) || child.exitCode !== null || child.signalCode !== null;
  const marker = path.join(stage, "armed");
  const deadline = Date.now() + 10 * 60 * 1000;
  let percent = 0;
  onProgress(percent);
  while (!stopped() && Date.now() < deadline) {
    const progress = await fsp.readFile(path.join(stage, "extract-progress"), "utf8").catch(() => "");
    if (/^\d{1,3}$/.test(progress) && Number(progress) > percent && Number(progress) <= 100) {
      percent = Number(progress);
      onProgress(percent);
    }
    const readyVersion = await fsp.readFile(marker, "utf8").catch((error) => {
      if (error.code !== "ENOENT") throw error;
      return null;
    });
    if (readyVersion === version && !stopped()) {
      await fsp.writeFile(path.join(stage, "approved"), version, { flag: "wx" });
      if (percent < 100) onProgress(100);
      child.unref();
      return;
    }
    await delay(250);
  }

  const timedOut = !stopped();
  if (timedOut) {
    child.kill();
    for (let attempt = 0; attempt < 20 && !stopped(); attempt++) await delay(100);
  }
  const details = await fsp.readFile(launchLog, "utf8").catch(() => "");
  const technical = [launchError?.message, child.exitCode === null ? null : `exit ${child.exitCode}`, details.trim()]
    .filter(Boolean).join(" | ").slice(-2000);
  if (technical) await fsp.appendFile(logPath, `${new Date().toISOString()} Installer startup: ${technical}\n`).catch(() => {});
  throw new Error(timedOut
    ? "הכנת העדכון ארכה יותר מעשר דקות. העדכון נעצר לפני ההתקנה."
    : "רכיב ההתקנה נעצר בזמן הכנת העדכון. פרטי השגיאה נשמרו ביומן העדכון."
  );
}

async function checkPortableUpdate(version, network, targetVersion, signal, channel = "electron") {
  const { tagPrefix } = desktopChannels[channel];
  const get = async (url, single) => {
    const response = await network.fetch(url, {
      headers: { Accept: "application/vnd.github+json", "Cache-Control": "no-cache" },
      cache: "no-store", redirect: "error",
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000),
    });
    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }
    const data = await response.json();
    if (single && data && !Array.isArray(data) && typeof data.tag_name === "string") return [data];
    if (Array.isArray(data)) return data;
    throw new Error("Invalid release response.");
  };

  if (targetVersion) {
    if (compareVersions(targetVersion, version) <= 0) return null;
    const releases = await get(`${releasesApi}/tags/${tagPrefix}${targetVersion}`, true);
    const update = selectUpdate(releases, version, targetVersion, channel);
    if (!update) throw new Error("הגרסה שאושרה אינה זמינה להורדה מאומתת.");
    return update;
  }

  // GitHub's release list can lag behind the latest stable release endpoint.
  // Read both so a cached list cannot hide a newly published portable build.
  const fetchReleases = () => Promise.allSettled([
    get(`${releasesApi}/latest`, true),
    get(`${releasesApi}?per_page=30&page=1`, false),
  ]);
  const retryable = (result) => result.status === "rejected" &&
    (result.reason?.status >= 500 ||
     ["TypeError", "TimeoutError", "AbortError"].includes(result.reason?.name));
  let [latest, list] = await fetchReleases();
  if (!signal?.aborted && retryable(latest) && retryable(list)) {
    await delay(1000);
    [latest, list] = await fetchReleases();
  }
  if (latest.status === "rejected" && list.status === "rejected") {
    throw new Error("לא ניתן לבדוק עדכונים כרגע. נסה שוב או בדוק את החיבור ל־GitHub.", {
      cause: new AggregateError([latest.reason, list.reason], "GitHub release lookup failed"),
    });
  }
  if (list.status === "rejected" &&
      (latest.status !== "fulfilled" || !latest.value.some((release) => release.tag_name?.startsWith(tagPrefix)))) {
    throw new Error("רשימת עדכוני Windows אינה זמינה כרגע. נסה שוב.");
  }
  const releases = [latest, list].flatMap((result) => result.status === "fulfilled" ? result.value : []);
  return selectUpdate(releases, version, undefined, channel);
}

async function preparePortableUpdate({ executable, appPath, version, logPath, onStatus, network, targetVersion, channel = "electron", launcherPid = process.pid }) {
  const root = path.dirname(executable);
  if (path.basename(executable).toLowerCase() !== exeName.toLowerCase() ||
      path.relative(root, appPath).toLowerCase() !== path.join("resources", "app").toLowerCase()) {
    throw new Error("עדכון שקט זמין בגרסת Windows הניידת.");
  }
  onStatus("checking");
  const update = await checkPortableUpdate(version, network, targetVersion, undefined, channel);
  if (!update) return null;

  let stage;
  try {
    stage = await fsp.mkdtemp(path.join(root, ".kinyan-daat-update-"));
    await downloadUpdate(update, path.join(stage, "package.zip"), network,
      (percent) => onStatus("downloading", update.version, percent));
    const script = path.join(stage, "portable-update.ps1");
    await fsp.copyFile(path.join(appPath, "electron", "portable-update.ps1"), script);
    await startInstaller(script, stage, root, update.version, logPath,
      (percent) => onStatus("preparing", update.version, percent), launcherPid);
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

module.exports = { checkPortableUpdate, preparePortableUpdate, markPortableUpdateReady, selectUpdate, compareVersions };
