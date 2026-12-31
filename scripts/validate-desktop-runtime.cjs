const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { prepareDesktopRuntime } = require("../electron/desktop-runtime.cjs");

const run = promisify(execFile);
const python = process.env.PYTHON || (process.platform === "win32" ? "python" : "python3");

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "kitvei-runtime-test-"));
  try {
    const source = path.join(root, "standalone");
    const output = path.join(root, "packaged");
    const cache = path.join(root, "cache");
    await fs.mkdir(path.join(source, "node_modules", "next"), { recursive: true });
    await fs.mkdir(path.join(source, "public"), { recursive: true });
    await fs.writeFile(path.join(source, "server.js"), "process.exitCode = 0;");
    await fs.writeFile(path.join(source, "node_modules", "next", "package.json"), '{"name":"next"}');
    await fs.writeFile(path.join(source, "public", "הוראות כתיבה.pdf"), "asset");
    const archive = path.join(__dirname, "archive-desktop-runtime.py");
    await run(python, [archive, source, output]);

    assert.equal(await prepareDesktopRuntime(source, cache), source);
    let extractions = 0;
    const extractor = process.platform === "win32" ? undefined : async (file, destination) => {
      extractions++;
      await run(python, ["-m", "zipfile", "-e", file, destination]);
    };
    const runtime = await prepareDesktopRuntime(output, cache, extractor);
    assert.equal(await fs.readFile(path.join(runtime, "server.js"), "utf8"), "process.exitCode = 0;");
    assert.equal(await fs.readFile(path.join(runtime, "public", "הוראות כתיבה.pdf"), "utf8"), "asset");
    assert.equal(await prepareDesktopRuntime(output, cache, () => {
      throw new Error("A prepared runtime must not be extracted again.");
    }), runtime);
    if (extractor) assert.equal(extractions, 2);

    await fs.appendFile(path.join(output, "dependencies.zip"), "invalid");
    const corruptCache = path.join(root, "corrupt");
    await assert.rejects(prepareDesktopRuntime(output, corruptCache, extractor), /גודל קובץ השרת/);
    assert.deepEqual(await fs.readdir(corruptCache), []);
    console.log("Desktop runtime: original layout, Unicode paths, cache reuse, and failed extraction cleanup passed.");
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
