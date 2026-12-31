const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { build, Platform } = require("electron-builder");

const root = path.resolve(__dirname, "..");
const output = path.join(root, "dist-electron");
const staging = path.join(output, "compact-project");
const metadata = require("../package.json");

async function main() {
  fs.rmSync(staging, { recursive: true, force: true });
  fs.mkdirSync(staging, { recursive: true });
  try {
    execFileSync(process.env.PYTHON || "python", [
      path.join(__dirname, "archive-desktop-runtime.py"), path.join(root, "standalone"), path.join(staging, "standalone"),
    ], { stdio: "inherit" });
    fs.cpSync(path.join(root, "electron"), path.join(staging, "electron"), { recursive: true });
    const branding = metadata.build.files.find(item => typeof item === "string" && item.endsWith(".jfif"));
    if (branding) fs.copyFileSync(path.join(root, branding), path.join(staging, branding));
    fs.writeFileSync(path.join(staging, "package.json"), JSON.stringify({
      name: metadata.name, version: metadata.version, private: true, main: metadata.main,
    }));

    // Next's traced runtime already contains its dependencies. Giving the packager
    // this separate project also prevents it from copying the root npm tree.
    await build({
      projectDir: staging,
      targets: Platform.WINDOWS.createTarget("dir", require("builder-util").Arch.x64),
      config: {
        ...metadata.build,
        directories: { output },
        electronVersion: require("electron/package.json").version,
        npmRebuild: false,
      },
      publish: "never",
    });
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
