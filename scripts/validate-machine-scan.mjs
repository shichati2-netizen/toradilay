import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import { PDFDocument } from "pdf-lib";

const hook = registerHooks({
  resolve(specifier, context, next) {
    return next(specifier === "./local-scans" && context.parentURL?.endsWith("/machine-scans.ts")
      ? "./local-scans.ts" : specifier, context);
  },
});
const { normalizeConfig } = await import("../src/lib/defaults.ts");
const { sharedKioskKeys } = await import("../src/lib/stations.ts");
const { createMachineIntake } = await import("../src/lib/server/machine-scans.ts");
hook.deregister();
const { readLocalScanPage } = await import("../src/lib/server/local-scans.ts");
const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), "kitvei-machine-scan-"));
const inbox = path.join(sandbox, "inbox");
await fs.mkdir(inbox);
process.env.KIOSK_DATA_DIR = path.join(sandbox, "app");
const migrated = normalizeConfig({ scannerMachineEnabled: true, scannerMachineInbox: "D:\\Scan\\First" });
assert.equal(migrated.scannerMachineProfiles[0].inbox, "D:\\Scan\\First");
assert.equal(migrated.scannerMachineActiveId, "legacy");
const profiles = [...migrated.scannerMachineProfiles, { id: "second", name: "מכונה שנייה", ip: "192.0.2.25", inbox: "D:\\Scan\\Second" }];
const configured = normalizeConfig({ ...migrated, scannerMachineProfiles: profiles, scannerMachineActiveId: "second" });
assert.deepEqual(configured.scannerMachineProfiles, profiles);
assert.equal(configured.scannerMachineInbox, profiles[1].inbox);
assert.equal(normalizeConfig({ ...configured, scannerMachineActiveId: "deleted" }).scannerMachineActiveId, "legacy");
assert.deepEqual(normalizeConfig({ ...configured, scannerMachineProfiles: [] }).scannerMachineProfiles, []);
assert.ok(sharedKioskKeys.every(key => !key.startsWith("scannerMachine")));
const owner = { studentId: "000000001" };
const other = { studentId: "000000002" };
let now = Date.now() - 1000;
const machine = createMachineIntake(() => now);
const pdf = await PDFDocument.create();
pdf.addPage();
pdf.addPage();
const bytes = await pdf.save();

try {
  await fs.writeFile(path.join(inbox, "previous.pdf"), bytes);
  const first = await machine.start(owner, inbox);
  assert.equal((await fs.readdir(path.join(inbox, ".kitvei-isolated"))).length, 1);
  await assert.rejects(machine.start(other, inbox), /כבר מתבצעת/);
  await assert.rejects(machine.run({ ...owner }, first.id, "poll"), /אינו פעיל/);
  await assert.rejects(machine.run(other, first.id, "finish"), /אינו פעיל/);
  await fs.writeFile(path.join(inbox, "current.pdf"), bytes.subarray(0, 200));
  assert.equal((await machine.run(owner, first.id, "poll")).pending, 1);
  now += 5000;
  assert.equal((await machine.run(owner, first.id, "poll")).pageCount, 0);
  await assert.rejects(machine.run(owner, first.id, "finish"), /עדיין מתקבל/);
  await fs.writeFile(path.join(inbox, "current.pdf"), bytes);
  assert.equal((await machine.run(owner, first.id, "poll")).pageCount, 0);
  now += 5000;
  const result = await machine.run(owner, first.id, "poll");
  assert.equal(result.pageCount, 2);
  assert.equal(result.files.length, 1);
  const fileId = result.files[0].id;
  assert.equal((await readLocalScanPage(owner.studentId, fileId)).file.mimeType, "application/pdf");
  assert.equal(await readLocalScanPage(other.studentId, fileId), null);
  // Keep the injected clock behind real filesystem time for this new arrival.
  now = Date.now() - 1000;
  await fs.writeFile(path.join(inbox, "copy.pdf"), bytes);
  await machine.run(owner, first.id, "poll");
  now += 5000;
  const finished = await machine.run(owner, first.id, "finish");
  assert.equal(finished.pageCount, 2);
  assert.match(finished.notices[0], /כפול/);
  assert.deepEqual(await machine.run(owner, first.id, "finish"), finished);
  await assert.rejects(machine.run(owner, first.id, "cancel"), /אינו פעיל/);
  assert.ok(await readLocalScanPage(owner.studentId, fileId));

  await fs.writeFile(path.join(inbox, "after-finish.pdf"), bytes);
  now = Date.now() - 1000;
  const second = await machine.start(other, inbox);
  assert.equal((await machine.run(other, second.id, "poll")).pageCount, 0);
  await fs.writeFile(path.join(inbox, "second.pdf"), bytes);
  await machine.run(other, second.id, "poll");
  now += 5000;
  const staged = await machine.run(other, second.id, "poll");
  assert.equal(staged.pageCount, 2);
  await machine.run(other, second.id, "cancel");
  assert.equal(await readLocalScanPage(other.studentId, staged.files[0].id), null);
  assert.ok(await readLocalScanPage(owner.studentId, fileId));
  const secondInbox = path.join(sandbox, "second-machine");
  await fs.mkdir(secondInbox);
  now = Date.now() - 1000;
  const switched = await machine.start(owner, secondInbox);
  await fs.writeFile(path.join(inbox, "wrong-machine.pdf"), bytes);
  assert.equal((await machine.run(owner, switched.id, "poll")).pageCount, 0);
  await fs.writeFile(path.join(secondInbox, "right-machine.pdf"), bytes);
  await machine.run(owner, switched.id, "poll");
  now += 5000;
  assert.equal((await machine.run(owner, switched.id, "finish")).pageCount, 2);
  assert.ok((await fs.readdir(inbox)).includes("wrong-machine.pdf"));
  console.log("Machine intake: account isolation, partial writes, multipage PDF, duplicate suppression, quarantine and cancellation passed.");
} finally {
  await fs.rm(sandbox, { recursive: true, force: true });
}
