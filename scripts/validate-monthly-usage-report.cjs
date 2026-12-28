const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const sent = [];
const stored = new Map();
const props = {
  getProperty: key => stored.get(key) ?? null,
  setProperty: (key, value) => stored.set(key, value),
  getKeys: () => [...stored.keys()],
  setProperties: entries => Object.entries(entries).forEach(([key, value]) => stored.set(key, value)),
};
const box = vm.createContext({
  console,
  PropertiesService: { getScriptProperties: () => props },
  LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
  ScriptApp: { getService: () => ({ getUrl: () => "https://example.test/exec" }) },
  MailApp: { sendEmail: message => sent.push(message), getRemainingDailyQuota: () => 1 },
  HtmlService: { createHtmlOutput: html => ({ setTitle: () => html }) },
  Utilities: { getUuid: () => "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", formatDate: () => "08" },
});
for (const file of ["ToraDelia_Combined_Mail_Transcription.gs", "Kitvei_Daat_Usage_Quotas.gs", "Kitvei_Daat_Monthly_Report.gs"]) {
  vm.runInContext(fs.readFileSync("apps-script/" + file, "utf8"), box);
}

assert.equal(box.kdMonthlyReportPrevious_("5787-01"), "5786-13");
assert.equal(box.kdMonthlyReportPrevious_("5787-07"), "5787-06");
assert.equal(box.kdMonthlyReportPrevious_("5787-08"), "5787-07");
assert.equal(box.kdMonthlyReportPrevious_("5786-07"), "5786-05");
assert.equal(box.kdMonthlyReportPrevious_("5784-07"), "5784-06");

const month = "5787-04";
const budget = [[month, "*", 10000, 1.8], [month, "000000001", 10000], [month, "000000002", 14000], [month, "000000003", 10000]];
const usage = [{ id: "000000001", pages: 6 }, { id: "000000001", pages: 4 },
  { id: "000000002", pages: 12 }, { id: "", pages: 2 }];
const payments = { available: true, byStudent: new Map([
  ["000000001", { chars: 3000, cents: 540 }],
  ["000000003", { chars: 25000, cents: 4500 }],
]) };
const result = box.kdMonthlyReportTotals_(budget, usage, payments, 7);
assert.equal(result.users, 7);
assert.equal(result.students, 3);
assert.equal(result.defaultAmount, 18);
assert.equal(result.budgetAmount, 61.2);
assert.equal(result.scannedPages, 24);
assert.equal(result.usageAmount, 60.48);
assert.equal(result.overCount, 2);
assert.equal(result.overPercent, 30);
assert.equal(result.overPages, 6800 / 1400);
assert.equal(result.paidCount, 1);
assert.equal(result.paidAmount, 5.4);
assert.equal(result.paidPages, 3000 / 1400);
assert.equal(result.remainingPages, 3800 / 1400);
assert.equal(result.unmatchedPages, 2);

const overpaid = { available: true, byStudent: new Map([["000000001", { chars: 25000, cents: 4500 }]]) };
assert.equal(box.kdMonthlyReportTotals_(budget, usage, overpaid, 7).remainingPages, 2);
assert.equal(box.kdMonthlyReportTotals_(budget, usage, { available: false, byStudent: new Map() }, 7).remainingPages, "");

const report = { ...result, monthLabel: box.kdMonthLabel_(month), notes: [] };
box.kdQuotaMaster_ = () => ({});
box.kdMonthlyReportPreferences_ = () => ({ email: "manager@example.test", rate: 1.8 });
box.kdMonthlySaveBudget_ = () => budget;
box.kdMonthlyReportSource_ = () => report;
props.setProperty("KD_MONTHLY_REPORT_STARTED_AT", "2026-12-28T08:00:00.000Z");
box.kdMonthlyReportAfterSync_(props, {}, {}, "5787-05", new Map());
box.kdMonthlyReportAfterSync_(props, {}, {}, "5787-05", new Map());
assert.equal(sent.length, 1);
assert.equal(sent[0].to, "manager@example.test");
const code = /[?&]code=([a-f0-9]{64})/.exec(sent[0].body)[1];
const form = box.kdMonthlyReportEditPage_({ code }, false);
assert.match(form, /name="scannedPages"/);
assert.match(form, /name="paidAmount"/);
assert.doesNotMatch(box.kdMonthlyReportEditPage_({ code: "invalid" }, false), /name="scannedPages"/);

const fields = vm.runInContext("KD_MONTHLY_REPORT_FIELDS", box);
const edited = Object.fromEntries(fields.map(([key, , digits]) => [key, box.kdMonthlyReportFormat_(report[key], digits)]));
Object.assign(edited, { code, revision: "0", monthLabel: report.monthLabel, rate: "1.8",
  scannedPages: "25", paidAmount: "7.2", email: "other@example.test", notes: "<script>note</script>" });
assert.match(box.kdMonthlyReportEditPage_(edited, true), /הדוח המתוקן נשלח/);
assert.equal(sent.length, 2);
assert.equal(sent[1].to, "manager@example.test");
assert.match(sent[1].body, /63/);
assert.match(sent[1].body, /7\.2/);
assert.doesNotMatch(sent[1].htmlBody, /<script>note/);
assert.match(box.kdMonthlyReportEditPage_(edited, true), /גרסת הדוח כבר השתנתה/);
assert.equal(sent.length, 2);
console.log("Monthly report: Hebrew rollover, pages and costs, per-student coverage and editing passed.");
