import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync("apps-script/Kitvei_Daat_Usage_Quotas.gs", "utf8");
const q = vm.runInNewContext(source + `
  ({config: kdQuotaConfig_, count: kdCreditCount_, limit: kdStudentQuotaLimit_,
    cells: kdQuotaReportCells_, balance: kdQuotaBalance_, validate: kdQuotaValidate_,
    afterReset: kdCreditsAfterReset_, store: kdStoreQuotaConfig_, raw: kdQuotaToStorage_, read: kdQuotaFromStorage_, convert: kdConvertedUsage_, rows: kdSourceUsageRows_})
`, { td_normalizeHeader_: value => value, Utilities: { newBlob: (s) => ({ getBytes: () => Buffer.from(s) }) } });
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
assert.equal(q.convert(adjusted).get("5787-04")[0][1], 200);
for (const [credit, expected] of [["0.15",100], ["1.5",1000], ["15",10000], ["15.75",10500], ["1",667]]) {
  const sourceRows = new Map([["5787-04", [["student",q.count(credit)]]]]);
  assert.equal(q.convert(sourceRows).get("5787-04")[0][1], expected);
  assert.equal(sourceRows.get("5787-04")[0][1], q.count(credit));
}
for (const [label, value] of [["קרדיטים","15"],["תווים","10000"]]) {
  const sheet = { getDataRange: () => ({getDisplayValues: () => [["תלמיד",label],["student",value]]}) };
  const rows = q.rows(sheet, false, label !== "תווים");
  assert.equal(label === "תווים" ? rows[0][1] : q.convert(new Map([["m",rows]])).get("m")[0][1],10000);
}
let stored;
q.store({setProperty: (_, value) => { stored = JSON.parse(value); }}, migrated);
assert.equal(stored.personalUnits,15);
assert.equal(q.config(props(stored)).personalUnits,10);
assert.equal(q.raw(10.1,migrated),15.15);
assert.equal(q.read(15.15,migrated),10.1);
assert.equal(q.raw(0.1,migrated),0.15);
assert.equal(q.read(15,defaults),15);
assert.equal(q.read(15,migrated),10);
console.log("Monthly unit checks passed");
