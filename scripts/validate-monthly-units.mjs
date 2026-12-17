import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync("apps-script/Kitvei_Daat_Usage_Quotas.gs", "utf8");
const q = vm.runInNewContext(source + `
  ({config: kdQuotaConfig_, count: kdCreditCount_, limit: kdStudentQuotaLimit_,
    cells: kdQuotaReportCells_, balance: kdQuotaBalance_, validate: kdQuotaValidate_,
    afterReset: kdCreditsAfterReset_, index: kdQuotaUsageIndex_})
`, { Utilities: { newBlob: (s) => ({ getBytes: () => Buffer.from(s) }) } });
const props = (config) => ({ getProperty: key => key.endsWith("V3") ? JSON.stringify(config) : null });
const defaults = q.config(props());
assert.equal(defaults.personalUnits, 10);
const legacy = {...defaults, personalUnits: 30, usageBasis: "credits", unitVersion: undefined};
const migrated = q.config(props(legacy));
assert.equal(migrated.personalUnits, 10);
const changed = q.validate({...migrated,personalUnits:12});
assert.equal(q.config(props(changed)).personalUnits,12);
const limits = new Map([["5787-04:123456789",10.5]]);
assert.equal(q.limit(migrated, limits,"5787-04","123456789"),10500);
assert.equal(q.limit(migrated, limits,"5787-05","123456789"),10000);
assert.equal(q.count("0.1"),100);
assert.equal(q.count("2.375"),2375);
const b=q.balance(2375,10500,[50,75,100]);
assert.deepEqual([...q.cells(b,true)],[10.5,2.375,8.125,0]);
assert.deepEqual([...q.cells(b,false)],[10500,2375,8125,0]);
assert.equal(q.balance(9999,10000,[]).reached,false);
assert.equal(q.balance(10000,10000,[]).reached,true);
const usage = new Map([["5787-04", [["student", 5400]]], ["5787-05", [["student", 1200]]]]);
const adjusted = q.afterReset(usage, {month:"5787-04"}, [["student", 5100]]);
assert.equal(adjusted.get("5787-04")[0][1], 300);
assert.equal(adjusted.get("5787-05")[0][1], 1200);
console.log("Monthly unit checks passed");
