const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Readable } = require("node:stream");
const { setTimeout: delay } = require("node:timers/promises");
const { preparePortableUpdate } = require("../electron/portable-update.cjs");

const sourceScript = path.resolve(__dirname, "../electron/portable-update.ps1");
const version = "1.0.60000-1";
const zipUrl = "https://github.com/shichati2-netizen/toradilay/releases/download/portable-windows-v" + version +
  "/Kinyan-Daat-Windows-v" + version + ".zip";

async function runUpdate(root, zip) {
  const archive = fs.readFileSync(zip);
  const digest = createHash("sha256").update(archive).digest("hex");
  const network = {
    fetch: async () => Response.json([{
      tag_name: "portable-windows-v" + version,
      assets: [{
        name: "Kinyan-Daat-Windows-v" + version + ".zip",
        browser_download_url: zipUrl,
        size: archive.length,
        digest: "sha256:" + digest,
      }],
    }]),
    request: () => {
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
    version: "1.0.551-1",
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

function makePackage(base) {
  const payload = path.join(base, "fixture");
  const files = {
    "Kinyan-Daat.exe": "invalid executable to exercise rollback",
    "resources/app/package.json": JSON.stringify({ version }),
    "resources/app/standalone/server.js": "",
    "resources/app/electron/main.cjs": "",
    "resources/app/electron/portable-update.cjs": "",
    "resources/app/electron/portable-update.ps1": "",
  };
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

async function verify() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "kinyan-updater-"));
  try {
    const root = path.join(base, "עמדת בדיקה");
    const electron = path.join(root, "resources", "app", "electron");
    fs.mkdirSync(electron, { recursive: true });
    fs.copyFileSync(sourceScript, path.join(electron, "portable-update.ps1"));
    const exe = path.join(root, "Kinyan-Daat.exe");
    fs.writeFileSync(exe, "previous build");
    const zip = makePackage(base);
    const worker = spawnSync(process.execPath, [__filename, root, zip], { encoding: "utf8", timeout: 30000 });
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
    assert.match(fs.readFileSync(path.join(base, "update.log"), "utf8"), /Update to .* failed:/);
    console.log("Download progress, installer in a path with spaces and Hebrew, restart handshake, and rollback passed.");
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
}

const task = process.argv[2] ? runUpdate(process.argv[2], process.argv[3]) : verify();
task.catch((error) => { console.error(error); process.exitCode = 1; });
