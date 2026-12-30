const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Readable } = require("node:stream");
const { setTimeout: delay } = require("node:timers/promises");
const { checkPortableUpdate, preparePortableUpdate, selectUpdate } = require("../electron/portable-update.cjs");

const sourceScript = path.resolve(__dirname, "../electron/portable-update.ps1");
const version = "1.0.60000-1";
const installedVersion = "1.0.551-1";
const fullName = `Kinyan-Daat-Windows-v${version}.zip`;
const deltaName = `Kinyan-Daat-Update-v${installedVersion}-to-v${version}.zip`;
const zipUrl = (name) => `https://github.com/shichati2-netizen/toradilay/releases/download/portable-windows-v${version}/${name}`;
const asset = (name, size, digest) => ({ name, browser_download_url: zipUrl(name), size, digest: "sha256:" + digest });

function verifySelection() {
  const digest = "a".repeat(64);
  const full = asset(fullName, 10000, digest);
  const delta = asset(deltaName, 1000, digest);
  const release = { tag_name: "portable-windows-v" + version, assets: [full, delta] };
  assert.equal(selectUpdate([release], installedVersion).url, zipUrl(deltaName));
  assert.equal(selectUpdate([release], "1.0.550-1").url, zipUrl(fullName));
  assert.equal(selectUpdate([release], version), null);
  assert.equal(selectUpdate([{ ...release, assets: [full, { ...delta, digest: null }] }], installedVersion).url, zipUrl(fullName));
  const tauriTag = "tauri-windows-v" + version;
  const tauriAsset = (name, size) => ({
    ...asset(name, size, digest),
    browser_download_url: zipUrl(name).replace(release.tag_name, tauriTag),
  });
  const tauriFull = tauriAsset(`Kinyan-Daat-Tauri-Windows-v${version}.zip`, 10000);
  const tauriDelta = tauriAsset(`Kinyan-Daat-Tauri-Update-v${installedVersion}-to-v${version}.zip`, 1000);
  const tauri = { tag_name: tauriTag, assets: [tauriFull, tauriDelta] };
  assert.equal(selectUpdate([release, tauri], installedVersion, undefined, "tauri").url, tauriDelta.browser_download_url);
  assert.equal(selectUpdate([release, tauri], "1.0.550-1", undefined, "tauri").url, tauriFull.browser_download_url);
  assert.equal(selectUpdate([release, tauri], version, undefined, "tauri"), null);
  assert.equal(selectUpdate([release, tauri], installedVersion).url, zipUrl(deltaName));
}

async function verifyReleaseDiscovery() {
  const delta = asset(deltaName, 1000, "a".repeat(64));
  const release = { tag_name: "portable-windows-v" + version, assets: [delta] };
  const staleList = [{ tag_name: "portable-windows-v" + installedVersion, assets: [] }];
  const freshLatest = { fetch: async (url) => Response.json(url.endsWith("/latest") ? release : staleList) };
  assert.equal((await checkPortableUpdate(installedVersion, freshLatest)).url, zipUrl(deltaName));
  const nonPortableLatest = { fetch: async (url) => Response.json(url.endsWith("/latest")
    ? { tag_name: "windows-v1.0.60001-1", assets: [] } : [release]) };
  assert.equal((await checkPortableUpdate(installedVersion, nonPortableLatest)).url, zipUrl(deltaName));
  let requests = 0;
  const intermittent = { fetch: async (url) => {
    requests++;
    return requests <= 2 ? Response.json({}, { status: 503 }) : freshLatest.fetch(url);
  } };
  assert.equal((await checkPortableUpdate(installedVersion, intermittent)).url, zipUrl(deltaName));
  assert.equal(requests, 4);
  const failed = { fetch: async () => Response.json({}, { status: 503 }) };
  await assert.rejects(checkPortableUpdate(installedVersion, failed), /עדכונים/);
  const cancelled = AbortSignal.abort();
  let cancelledRequests = 0;
  const offline = { fetch: async (_url, options) => {
    cancelledRequests++;
    options.signal.throwIfAborted();
  } };
  await assert.rejects(checkPortableUpdate(installedVersion, offline, undefined, cancelled), /עדכונים/);
  assert.equal(cancelledRequests, 2);
}

async function runUpdate(root, zip, incremental) {
  const archive = fs.readFileSync(zip);
  const digest = createHash("sha256").update(archive).digest("hex");
  const assets = incremental ? [asset(fullName, archive.length, digest), asset(deltaName, archive.length, digest)] : [asset(fullName, archive.length, digest)];
  const network = {
    fetch: async () => Response.json([{
      tag_name: "portable-windows-v" + version,
      assets,
    }]),
    request: ({ url }) => {
      assert.equal(url, zipUrl(incremental ? deltaName : fullName));
      const request = new EventEmitter();
      request.abort = () => {};
      request.end = () => {
        const half = Math.floor(archive.length / 2);
        const response = Readable.from([archive.subarray(0, half), archive.subarray(half)]);
        response.statusCode = 200;
        request.emit("response", response);
      };
      return request;
    },
  };

  const progress = [];
  const extraction = [];
  const result = await preparePortableUpdate({
    executable: path.join(root, "Kinyan-Daat.exe"),
    appPath: path.join(root, "resources", "app"),
    version: installedVersion,
    logPath: path.join(path.dirname(root), "update.log"),
    network,
    onStatus: (phase, _version, percent) => {
      if (phase === "downloading") progress.push(percent);
      if (phase === "preparing") extraction.push(percent);
    },
  });
  assert.equal(result, version);
  assert.equal(extraction[0], 0);
  assert.equal(extraction.at(-1), 100);
  assert.equal(progress[0], 0);
  assert.ok(progress.some((percent) => percent >= 49 && percent <= 50));
  assert.equal(progress.at(-1), 100);
  assert.ok(progress.every((percent, index) => index === 0 || percent > progress[index - 1]));
  assert.equal(fs.readFileSync(path.join(root, "Kinyan-Daat.exe"), "utf8"), "previous build");
}

function makePackage(base, incremental) {
  const payload = path.join(base, "fixture");
  const files = {
    "Kinyan-Daat.exe": "invalid executable to exercise rollback",
    "resources/app/package.json": JSON.stringify({ version }),
    "resources/app/standalone/server.js": "",
    "resources/app/electron/main.cjs": "",
    "resources/app/electron/portable-update.cjs": "",
    "resources/app/electron/portable-update.ps1": "",
  };
  if (incremental) {
    files["portable-update-delta.json"] = JSON.stringify({
      format: 1, from: installedVersion, to: version, remove: ["resources/app/obsolete.txt"],
    });
    files["resources/app/new/added.txt"] = "new file";
    delete files["resources/app/standalone/server.js"];
    delete files["resources/app/electron/main.cjs"];
    delete files["resources/app/electron/portable-update.cjs"];
    delete files["resources/app/electron/portable-update.ps1"];
  }
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(payload, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
  const zip = path.join(base, "fixture.zip");
  const powershell = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  execFileSync(powershell, ["-NoProfile", "-NonInteractive", "-Command",
    "Compress-Archive -Path (Join-Path $env:KINYAN_UPDATE_FIXTURE '*') -DestinationPath $env:KINYAN_UPDATE_ZIP"], {
    env: { ...process.env, KINYAN_UPDATE_FIXTURE: payload, KINYAN_UPDATE_ZIP: zip },
  });
  return zip;
}

async function verify(incremental) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "kinyan-updater-"));
  try {
    const root = path.join(base, "עמדת בדיקה");
    const electron = path.join(root, "resources", "app", "electron");
    fs.mkdirSync(electron, { recursive: true });
    fs.copyFileSync(sourceScript, path.join(electron, "portable-update.ps1"));
    const exe = path.join(root, "Kinyan-Daat.exe");
    fs.writeFileSync(exe, "previous build");
    const appPath = path.join(root, "resources", "app");
    fs.writeFileSync(path.join(appPath, "package.json"), JSON.stringify({ version: installedVersion }));
    fs.writeFileSync(path.join(appPath, "obsolete.txt"), "previous file");
    fs.writeFileSync(path.join(appPath, "untouched.txt"), "retained file");
    const zip = makePackage(base, incremental);
    const worker = spawnSync(process.execPath, [__filename, root, zip, incremental ? "delta" : "full"], { encoding: "utf8", timeout: 30000 });
    const readLogs = () => ["update.log", "portable-update-launch.log"].map((name) => {
      const file = path.join(base, name);
      return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
    }).filter(Boolean).join("\n");
    if (worker.status !== 0) {
      assert.fail([worker.error?.message, worker.stderr, worker.stdout, readLogs()].filter(Boolean).join("\n"));
    }

    const until = Date.now() + 55000;
    while (fs.readdirSync(root).some((entry) => entry.startsWith(".kinyan-daat-update-"))) {
      if (Date.now() >= until) assert.fail("Updater did not finish restoring the test installation.\n" + readLogs());
      await delay(150);
    }
    assert.equal(fs.readFileSync(exe, "utf8"), "previous build");
    assert.equal(JSON.parse(fs.readFileSync(path.join(appPath, "package.json"), "utf8")).version, installedVersion);
    assert.equal(fs.readFileSync(path.join(appPath, "obsolete.txt"), "utf8"), "previous file");
    assert.equal(fs.readFileSync(path.join(appPath, "untouched.txt"), "utf8"), "retained file");
    assert.equal(fs.existsSync(path.join(appPath, "new")), false);
    assert.match(fs.readFileSync(path.join(base, "update.log"), "utf8"), /Update to .* failed:/);
    console.log(`${incremental ? "Incremental" : "Full"} update download, installer handoff and rollback passed.`);
  } finally {
    // The detached installer may still be exiting after it removes its staging folder.
    await fs.promises.rm(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  }
}

verifySelection();
const task = verifyReleaseDiscovery().then(() => process.argv[2]
  ? runUpdate(process.argv[2], process.argv[3], process.argv[4] === "delta")
  : process.platform === "win32" ? verify(false).then(() => verify(true)) : Promise.resolve());
task.catch((error) => { console.error(error); process.exitCode = 1; });
