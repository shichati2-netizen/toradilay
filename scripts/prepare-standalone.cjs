const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const source = path.join(root, ".next", "standalone");
const target = path.join(root, "standalone");

if (!fs.existsSync(path.join(source, "server.js"))) {
  console.error("Next.js standalone output was not found. Ensure next.config.ts has output: 'standalone'.");
  process.exit(1);
}
fs.rmSync(target, { recursive: true, force: true });
// Next.js tracing can include repository metadata when a route uses process.cwd().
fs.cpSync(source, target, { recursive: true, filter: (entry) => path.basename(entry) !== ".git" });
// Turbopack can emit absolute aliases for external packages. Materialize
// them from the traced dependency tree so they work after relocation.
const aliasSource = path.join(source, ".next", "node_modules");
if (fs.existsSync(aliasSource)) {
  const tracedDependencies = fs.realpathSync(path.join(source, "node_modules"));
  for (const entry of fs.readdirSync(aliasSource, { withFileTypes: true })) {
    const input = path.join(aliasSource, entry.name);
    if (!fs.lstatSync(input).isSymbolicLink()) continue;
    const linked = fs.realpathSync(input);
    let relative = path.relative(tracedDependencies, linked);
    if (!relative || relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative)) {
      // Windows builds may leave the alias as a junction into the build's
      // original npm directory. Copy only the matching traced package.
      relative = /^(mammoth|pdfjs-dist)-[a-f0-9]{16}$/i.exec(entry.name)?.[1];
      if (!relative) throw new Error("Unknown external package alias: " + entry.name);
      if (relative === "pdfjs-dist") {
        // Next traces only the PDF.js files that the server references, so the
        // traced directory does not necessarily contain package.json.
        const pdfBuild = path.join(target, "node_modules", relative, "legacy", "build");
        fs.mkdirSync(pdfBuild, { recursive: true });
        fs.copyFileSync(path.join(root, "node_modules", relative, "legacy", "build", "pdf.mjs"), path.join(pdfBuild, "pdf.mjs"));
      }
      if (!fs.existsSync(path.join(target, "node_modules", relative))) {
        throw new Error("External package was omitted from the standalone runtime: " + entry.name);
      }
    }
    const output = path.join(target, ".next", "node_modules", entry.name);
    fs.unlinkSync(output);
    fs.cpSync(path.join(target, "node_modules", relative), output, { recursive: true });
  }
}
const staticSource = path.join(root, ".next", "static");
const staticTarget = path.join(target, ".next", "static");
if (fs.existsSync(staticSource)) {
  fs.mkdirSync(path.dirname(staticTarget), { recursive: true });
  fs.cpSync(staticSource, staticTarget, { recursive: true });
}
const publicSource = path.join(root, "public");
if (fs.existsSync(publicSource)) fs.cpSync(publicSource, path.join(target, "public"), { recursive: true });
fs.copyFileSync(path.join(root, "הוראות להגהה.pdf"), path.join(target, "public", "הוראות להגהה.pdf"));
for (const name of ["הוראות כתיבה.pdf", "הוראות להגהה.pdf", "טופס סריקה.pdf"]) {
  const file = fs.readFileSync(path.join(target, "public", name));
  if (file.subarray(0, 5).toString() !== "%PDF-") throw new Error("Invalid PDF: " + name);
}
// PDF.js loads its worker dynamically at runtime. Ensure the worker is present
// in the Portable standalone package even when Next's file tracer omits it.
const pdfWorkerRelative = path.join("node_modules", "pdfjs-dist", "legacy", "build", "pdf.worker.mjs");
const pdfWorkerSource = path.join(root, pdfWorkerRelative);
const pdfWorkerTarget = path.join(target, pdfWorkerRelative);
if (fs.existsSync(pdfWorkerSource)) {
  fs.mkdirSync(path.dirname(pdfWorkerTarget), { recursive: true });
  fs.copyFileSync(pdfWorkerSource, pdfWorkerTarget);
  console.log("Included PDF.js worker at", pdfWorkerTarget);
} else {
  console.warn("PDF.js worker was not found at", pdfWorkerSource);
}
const quotaSetup = path.join(target, "apps-script-quota-setup");
fs.mkdirSync(quotaSetup, { recursive: true });
for (const name of ["ToraDelia_Combined_Mail_Transcription.gs", "Kitvei_Daat_Usage_Quotas.gs", "QUOTAS.md"]) {
  fs.copyFileSync(path.join(root, "apps-script", name), path.join(quotaSetup, name));
}
console.log("Prepared Next.js standalone app at", target);
