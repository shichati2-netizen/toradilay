const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { createHash } = require("node:crypto");
const { promisify } = require("node:util");
const run = promisify(execFile);

const archiveNames = ["application.zip", "dependencies.zip"];

async function verifyArchive(file, manifest) {
  const size = (await fsp.stat(file)).size;
  const hash = createHash("sha256");
  if (size !== manifest.bytes) throw new Error("גודל קובץ השרת אינו תואם לחבילה.");
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  if (hash.digest("hex") !== manifest.sha256) throw new Error("קובץ השרת לא עבר אימות.");
}

async function extractWindowsArchive(archive, destination) {
  const powershell = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  await run(powershell, [
    "-NoProfile", "-NonInteractive", "-Command",
    "$ErrorActionPreference = 'Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem; " +
    "[IO.Compression.ZipFile]::ExtractToDirectory($env:KITVEI_RUNTIME_ARCHIVE, $env:KITVEI_RUNTIME_OUTPUT)",
  ], {
    windowsHide: true, timeout: 10 * 60 * 1000,
    env: { ...process.env, KITVEI_RUNTIME_ARCHIVE: archive, KITVEI_RUNTIME_OUTPUT: destination },
  });
}

function runtimeExists(directory, digest) {
  try {
    return fs.readFileSync(path.join(directory, ".ready"), "utf8") === digest &&
      fs.statSync(path.join(directory, "server.js")).isFile() &&
      fs.statSync(path.join(directory, "node_modules", "next", "package.json")).isFile();
  } catch {
    return false;
  }
}

async function prepareDesktopRuntime(packageDir, cacheRoot, extract = extractWindowsArchive) {
  const manifestPath = path.join(packageDir, "runtime.json");
  if (!fs.existsSync(manifestPath)) return packageDir;
  const manifest = JSON.parse(await fsp.readFile(manifestPath, "utf8"));
  if (manifest.format !== 1 || archiveNames.some(name => {
    const entry = manifest.archives?.[name];
    return !entry || !/^[a-f0-9]{64}$/.test(entry.sha256) || !Number.isSafeInteger(entry.bytes) || entry.bytes < 1;
  })) throw new Error("פרטי חבילת השרת אינם תקינים.");
  const digest = createHash("sha256").update(archiveNames.map(name => manifest.archives[name].sha256).join(":")).digest("hex");
  const destination = path.join(cacheRoot, digest);
  if (runtimeExists(destination, digest)) return destination;

  await fsp.mkdir(cacheRoot, { recursive: true });
  const staging = await fsp.mkdtemp(path.join(cacheRoot, "extract-"));
  try {
    for (const name of archiveNames) {
      const file = path.join(packageDir, name);
      await verifyArchive(file, manifest.archives[name]);
      await extract(file, staging);
    }
    await fsp.writeFile(path.join(staging, ".ready"), digest, { flag: "wx" });
    if (!runtimeExists(staging, digest)) throw new Error("בחבילת השרת חסרים קובצי הפעלה.");
    if (runtimeExists(destination, digest)) return destination;
    await fsp.rm(destination, { recursive: true, force: true });
    try {
      await fsp.rename(staging, destination);
    } catch (error) {
      if (!runtimeExists(destination, digest)) throw error;
    }
    return destination;
  } finally {
    await fsp.rm(staging, { recursive: true, force: true });
  }
}

async function pruneDesktopRuntime(cacheRoot, current) {
  const entries = await fsp.readdir(cacheRoot, { withFileTypes: true }).catch(() => []);
  const cached = await Promise.all(entries.filter(entry => entry.isDirectory() && /^[a-f0-9]{64}$/.test(entry.name))
    .map(async ({ name }) => {
      const directory = path.join(cacheRoot, name);
      const stat = await fsp.stat(directory).catch(() => null);
      return { directory, age: stat?.mtimeMs || 0 };
    }));
  const newestOther = cached.filter(entry => entry.directory !== current).sort((a, b) => b.age - a.age)[0];
  await Promise.all(cached.filter(entry => entry.directory !== current && entry !== newestOther)
    .map(entry => fsp.rm(entry.directory, { recursive: true, force: true }).catch(() => {})));
}

module.exports = { prepareDesktopRuntime, pruneDesktopRuntime };
