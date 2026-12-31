const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const box = vm.createContext({ console, Date, Set, Map });
for (const file of ['Kitvei_Daat_Usage_Quotas.gs', 'Kitvei_Daat_Monthly_Report.gs']) {
  vm.runInContext(fs.readFileSync('apps-script/' + file, 'utf8'), box);
}
const quotaName = 'הגדרות התראות מכסה';
const reportName = 'הגדרות דוח חודשי';
const values = { alert: 'alerts@example.test', report: 'לפי הגדרות התראות המכסה' };
const quotaSheet = { getDataRange: () => ({ getDisplayValues: () => [['email'], [values.alert]] }) };
const cell = { getDisplayValue: () => values.report, setNumberFormat: () => cell, setNote: () => cell,
  setValue: value => { values.report = value; return cell; } };
const reportSheet = { getRange: () => cell };
const master = { getSheetByName: name => name === quotaName ? quotaSheet : name === reportName ? reportSheet : null };
box.SpreadsheetApp = { flush() {} };
const arr = v => Array.from(v);
assert.deepEqual(arr(box.kdMonthlyReportRecipients_(master)), ['alerts@example.test']);
box.kdEnsureMonthlyReportSettings_(master);
values.alert = '';
assert.deepEqual(arr(box.kdMonthlyReportRecipients_(master)), ['alerts@example.test']);
assert.deepEqual(arr(box.kdSaveMonthlyReportRecipients_(master, '', ['alerts@example.test'])), []);
values.alert = 'other@example.test';
box.kdEnsureMonthlyReportSettings_(master);
assert.deepEqual(arr(box.kdMonthlyReportRecipients_(master)), []);
assert.throws(() => box.kdSaveMonthlyReportRecipients_(master, 'invalid', []));
assert.throws(() => box.kdSaveMonthlyReportRecipients_(master, 'new@example.test', ['old@example.test']));
let triggers = [];
let locked = false;
const lock = { waitLock() { assert(!locked); locked = true; }, tryLock() { if (locked) return false; locked = true; return true; },
  releaseLock() { assert(locked); locked = false; } };
box.LockService = { getScriptLock: () => lock };
box.PropertiesService = { getScriptProperties: () => ({ getProperty: () => 'yes' }) };
box.kdQuotaMaster_ = () => master;
box.ScriptApp = {
  getProjectTriggers: () => triggers.slice(),
  deleteTrigger: t => { triggers = triggers.filter(x => x !== t); },
  newTrigger: name => ({ timeBased: () => ({ everyMinutes: () => ({ create: () => {
    triggers.push({ getHandlerFunction: () => name });
  } }) }) })
};
triggers.push({ getHandlerFunction: () => 'syncKitveiDaatUsageQuotas' });
const names = () => triggers.map(t => t.getHandlerFunction()).sort();
box.installKitveiDaatSeparateMailTriggers();
box.installKitveiDaatSeparateMailTriggers();
assert.deepEqual(names(), ['sendKitveiDaatMonthlyReports', 'sendKitveiDaatQuotaAlerts', 'syncKitveiDaatUsageQuotas']);
box.installKitveiDaatCombinedMailTrigger();
assert.deepEqual(names(), ['sendKitveiDaatAllNotifications', 'syncKitveiDaatUsageQuotas']);
box.installKitveiDaatSeparateMailTriggers();
assert.deepEqual(names(), ['sendKitveiDaatMonthlyReports', 'sendKitveiDaatQuotaAlerts', 'syncKitveiDaatUsageQuotas']);
let alerts = 0, reports = 0, syncs = 0, declarations = 0;
box.kdQuotaConfig_ = () => ({ enabled: true, requireScanOverageDeclaration: true });
box.kdScanOverageReviews_ = () => [{}];
box.kdNotifyScanOverage_ = () => declarations++;
box.kdTryQuotaMail_ = () => alerts++;
box.kdCurrentMonth_ = () => '5787-04';
box.kdMonthlyReportIsDue_ = () => false;
box.kdMonthlyReportAfterSync_ = () => reports++;
box.kdSyncUsage_ = () => syncs++;
box.kdQuotaOverrides_ = () => new Map();
values.alert = '';
box.sendKitveiDaatQuotaAlerts();
assert.equal(alerts, 0);
assert.equal(declarations, 0);
values.alert = 'other@example.test';
box.sendKitveiDaatAllNotifications();
assert.equal(alerts, 1);
assert.equal(declarations, 1);
assert.equal(reports, 0);
assert.equal(syncs, 0);
box.kdMonthlyReportIsDue_ = () => true;
box.sendKitveiDaatMonthlyReports();
assert.equal(reports, 0);
values.report = 'report@example.test';
box.sendKitveiDaatMonthlyReports();
assert.equal(reports, 1);
assert.equal(syncs, 1);
assert.equal(alerts, 1);
assert.equal(locked, false);
console.log('Independent recipients, migration, trigger exclusivity, and disabled mail jobs passed.');
