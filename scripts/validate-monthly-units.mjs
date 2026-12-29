import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync("apps-script/Kitvei_Daat_Usage_Quotas.gs", "utf8");
const q = vm.runInNewContext(source + `
  ({config: kdQuotaConfig_, count: kdCreditCount_, limit: kdStudentQuotaLimit_,
    cells: kdQuotaReportCells_, scanOverageMonth: kdScanQuotaMonth_, balance: kdQuotaBalance_, validate: kdQuotaValidate_,
    afterReset: kdCreditsAfterReset_, store: kdStoreQuotaConfig_, raw: kdQuotaToStorage_, read: kdQuotaFromStorage_, convert: kdConvertedUsage_, rows: kdSourceUsageRows_, month: kdMonth_, label: kdMonthLabel_, yearLabel: kdHebrewYearLabel_})
`, { td_normalizeHeader_: value => String(value).replace(/[\s"'״׳]/g, ""), Utilities: { newBlob: (s) => ({ getBytes: () => Buffer.from(s) }) } });
const props = (config) => ({ getProperty: key => key.endsWith("V3") ? JSON.stringify(config) : null });
const defaults = q.config(props());
assert.equal(q.label("5787-04"), "טבת תשפ״ז");
assert.equal(q.month('טבת תשפ"ז'), "5787-04");
assert.equal(q.month("טבת 5787"), "5787-04");
assert.equal(q.month("5787-04"), "5787-04");
assert.equal(q.month(q.label("5787-04")), "5787-04");
assert.equal(q.month("אדר ב תשפ״ד"), "5784-07");
assert.equal(q.yearLabel(5815), "תתט״ו");
assert.equal(q.month("טבת ה׳ה׳"), "5005-04");
assert.equal(q.month("דצמבר 2026"), "");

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
const overageSettings = { enabled: true, requireScanOverageDeclaration: true };
const reachedQuota = { balance: q.balance(10000, 10000, []) };
const declarations = new Map();
const declarationProps = { getProperty: key => declarations.get(key) ?? null };
assert.equal(q.scanOverageMonth(declarationProps, { ...defaults, enabled: true }, "5787-04", "123456789", reachedQuota), null);
assert.equal(q.scanOverageMonth(declarationProps, overageSettings, "5787-04", "123456789", { balance: b }), null);
assert.equal(q.scanOverageMonth(declarationProps, overageSettings, "5787-04", "123456789", reachedQuota), "5787-04");
declarations.set("KD_SCAN_OVERAGE:5787-04:123456789", "{}");
assert.equal(q.scanOverageMonth(declarationProps, overageSettings, "5787-04", "123456789", reachedQuota), null);
assert.equal(q.scanOverageMonth(declarationProps, overageSettings, "5787-04", "987654321", reachedQuota), "5787-04");
assert.equal(q.scanOverageMonth(declarationProps, overageSettings, "5787-05", "123456789", reachedQuota), "5787-05");
declarations.set("KD_SCAN_OVERAGE:5787-04:123456789", '{"revokedAt":"2026-12-22T12:00:00Z"}');
assert.equal(q.scanOverageMonth(declarationProps, overageSettings, "5787-04", "123456789", reachedQuota), "5787-04");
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
const buildReport = (purchases) => vm.runInNewContext(source + `
  (function() {
    const output = {};
    const master = { getId: () => 'master', getSheetByName: (name) => name === KD_CREDIT_PURCHASES_SHEET ? {
      getLastRow: () => purchases.length + 1,
      getDataRange: () => ({ getValues: () => [['חודש', 'תיאור', 'קרדיטים'], ...purchases] })
    } : null };
    const shared = { getId: () => 'shared', getSheetByName: () => null };
    const month = '5787-04';
    const settings = { usageBasis: 'credits', sourceId: 'source', institutionUnits: 1000, alerts: [] };
    kdQuotaRoster_ = () => ({ a: { name: 'A', ids: new Set(['123456789']) }, c: { name: 'C', ids: new Set(['111111111']) } });
    kdQuotaShareId_ = () => 'shared';
    kdStoredQuotaConfig_ = () => ({});
    kdStudentQuotaLimit_ = () => 10000;
    kdArchiveQuotaHistory_ = () => {};
    kdMonthLabel_ = (value) => value;
    kdImportQuotaUsage_ = () => ({ detail: new Map([[month, [['A', 18160], ['B', 1501]]], ['5787-03', [['A', 3000]]]]) });
    kdWriteQuotaOverview_ = (book, rows) => { output[book.getId() + ':overview'] = rows; };
    kdWriteUsageReport_ = (book, name, rows) => {
      output[book.getId() + ':' + name] = rows;
      return { getRange: () => ({ setNote() {} }) };
    };
    kdSyncUsage_({ getProperty: () => null, setProperty() {} }, master, settings, month, new Map());
    return {
      detail: output['master:' + KD_CREDIT_DETAIL],
      monthly: output['master:' + KD_CREDIT_MONTHLY],
      sharedDetail: output['shared:' + KD_CREDIT_DETAIL],
      sharedMonthly: output['shared:' + KD_CREDIT_MONTHLY],
      overview: output['shared:overview'],
    };
  })()
`, {
  Utilities: {
    DigestAlgorithm: { SHA_256: 1 }, computeDigest: () => [], base64Encode: () => "",
    formatDate: () => "2026-12",
  },
  DriveApp: { getFileById: () => ({
    getMimeType: () => "google", getLastUpdated: () => new Date("2026-12-20T12:00:00Z"),
  }) },
  MimeType: { GOOGLE_SHEETS: "google" },
  SpreadsheetApp: { openById: (id) => ({getId: () => id, getSheetByName: () => null}), flush() {} },
  purchases,
});
const reportRows = buildReport([]);
assert.equal(reportRows.detail[1][3], 12.107);
assert.equal(reportRows.detail[1][12], "משויך");
assert.equal(reportRows.detail[1][13], 18.16);
assert.equal(reportRows.detail[2][12], "טרם שויך");
assert.equal(reportRows.detail[2][13], 1.501);
assert.equal(reportRows.detail[3][13], 0);
assert.equal(reportRows.monthly[1][14], 19.661);
assert.equal(reportRows.sharedDetail[0].includes("שיוך"), false);
assert.equal(reportRows.sharedDetail[1].at(-1), 18.16);
assert.equal(reportRows.sharedMonthly[0].includes("שורות ללא שיוך"), false);
assert.equal(reportRows.sharedMonthly[1].at(-2), 19.661);
assert.equal(reportRows.sharedMonthly[1].at(-1), 1480.339);
assert.equal(reportRows.sharedMonthly[2].at(-2), 3);
assert.equal(reportRows.sharedMonthly[2].at(-1), "");
assert.equal(reportRows.overview[2].at(-2), 19.661);
assert.equal(reportRows.overview[2].at(-1), 1480.339);
assert.equal(reportRows.overview[4].at(-2), 18.16);
assert.equal(reportRows.overview[4].at(-1), "");
const withPurchases = buildReport([["5787-04", "", 25.125], ["5787-03", "", 4]]);
assert.equal(withPurchases.overview[2][1], 16.75);
assert.equal(withPurchases.overview[2].at(-1), 5.464);
assert.equal(withPurchases.sharedMonthly[2].at(-1), 1);
assert.equal(withPurchases.detail[1][2], 10);
const zeroPurchase = buildReport([["5787-04", "", 0]]);
assert.equal(zeroPurchase.overview[2].at(-1), 0);
const laterMonth = buildReport([["5787-03", "", 4]]);
assert.equal(laterMonth.overview[2][1], 1000);
assert.equal(laterMonth.overview[2].at(-1), 1480.339);
console.log("Monthly units, credit purchases and report checks passed");

const paymentReview = vm.runInNewContext(source + `
  (() => {
    const current = '5787-04:123456789';
    const code = 'a'.repeat(64);
    const property = KD_SCAN_OVERAGE + current;
    const store = new Map([[property, JSON.stringify({
      code, month: '5787-04', studentId: '123456789', name: 'תלמיד', at: new Date().toISOString()
    })]]);
    const props = {
      getProperties: () => Object.fromEntries(store),
      setProperty: (key, value) => store.set(key, value),
    };
    const updates = [];
    const rows = [['תעודת זהות', 'שם מלא', 'חסימת כניסה'], ['123456789', 'תלמיד', '']];
    const mapping = {
      getDataRange: () => ({ getDisplayValues: () => rows }),
      getRange: (row, col) => ({ setValue: value => updates.push([row, col, value]) }),
    };
    PropertiesService.getScriptProperties = () => props;
    kdQuotaConfig_ = () => ({ requireScanOverageDeclaration: true });
    kdQuotaMaster_ = () => ({ getSheetByName: () => mapping });
    kdQuotaPage_ = body => body;
    kdQueueAccountEvent_ = () => {};
    const invalid = kdScanOverageBlockPage_({ code: 'b'.repeat(64) }, true);
    const confirmation = kdScanOverageBlockPage_({ code }, false);
    const before = updates.length;
    const blocked = kdScanOverageBlockPage_({ code }, true);
    const duplicate = kdScanOverageBlockPage_({ code }, true);
    return { invalid, confirmation, before, blocked, duplicate, updates };
  })()
`, {
  PropertiesService: {},
  LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
  ScriptApp: { getService: () => ({ getUrl: () => 'https://example.invalid/exec' }) },
  SpreadsheetApp: { flush() {} },
  Utilities: { getUuid: () => 'audit-id' },
  TORADELIA_HANDWRITING_MAPPING_TAB: 'מיפוי תמלול כתב יד',
});
assert.match(paymentReview.invalid, /אינו תקף/);
assert.match(paymentReview.confirmation, /אשר חסימה/);
assert.equal(paymentReview.before, 0, "opening an email link must not block a student");
assert.match(paymentReview.blocked, /נחסמה/);
assert.match(paymentReview.duplicate, /כבר טופלה/);
assert.deepEqual(JSON.parse(JSON.stringify(paymentReview.updates)), [[2, 3, "חסום"]]);

const blockForm = vm.runInNewContext(source + `
  (() => {
    const code = 'f'.repeat(64);
    const expiredCode = 'e'.repeat(64);
    const state = new Map([
      [KD_SCAN_BLOCK_FORM, JSON.stringify({ id: 'block-form', codeId: 1, confirmId: 2 })],
      [KD_SCAN_OVERAGE + 'current', JSON.stringify({ code, at: new Date().toISOString() })],
      [KD_SCAN_OVERAGE + 'expired', JSON.stringify({ code: expiredCode, at: '2000-01-01T00:00:00Z' })],
    ]);
    const props = {
      getProperty: key => state.get(key),
      getProperties: () => Object.fromEntries(state),
    };
    PropertiesService.getScriptProperties = () => props;
    kdQuotaConfig_ = () => ({requireScanOverageDeclaration: true});
    kdQuotaMaster_ = () => ({});
    const blocked = [];
    kdResolveScanOverage_ = (props, master, review, block) => {
      blocked.push([review.id, block]);
      state.set(KD_SCAN_OVERAGE + review.id, JSON.stringify({...review, resolved: 'blocked'}));
    };
    const prefill = [];
    FormApp.openById = () => ({
      supportsAdvancedResponderPermissions: () => true, isPublished: () => true, isAcceptingResponses: () => true,
      getItemById: id => ({asTextItem: () => ({createResponse: value => [id, value]})}),
      createResponse: () => ({
        withItemResponse(response) { prefill.push(response); return this; },
        toPrefilledUrl: () => 'https://docs.google.com/forms/d/e/example/viewform',
      }),
    });
    const link = kdScanBlockFormLink_(props, code);
    function submit(formId, text, choice) {
      const answer = (id, value) => ({getItem: () => ({getId: () => id}), getResponse: () => value});
      applyKitveiDaatScanBlockFormResponse({
        source: {getId: () => formId},
        response: {getItemResponses: () => [answer(1, text), answer(2, choice)]},
      });
    }
    submit('other-form', code, 'אשר');
    submit('block-form', code, '');
    submit('block-form', expiredCode, 'אשר');
    const before = blocked.length;
    submit('block-form', code, 'אשר');
    submit('block-form', code, 'אשר');
    return { link, prefill, before, blocked };
  })()
`, {
  PropertiesService: {}, FormApp: {},
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
});
assert.match(blockForm.link, /^https:\/\/docs\.google\.com\/forms\//);
assert.deepEqual(JSON.parse(JSON.stringify(blockForm.prefill)), [[1, "f".repeat(64)]]);
assert.equal(blockForm.before, 0);
assert.deepEqual(JSON.parse(JSON.stringify(blockForm.blocked)), [["current", true]]);
console.log("Scan block form prefill, confirmation, expiry and replay checks passed.");

const revocation = vm.runInNewContext(source + `
  (() => {
    const month = '5787-04';
    const id = '123456789';
    const key = KD_SCAN_OVERAGE + month + ':' + id;
    const at = new Date().toISOString();
    const state = new Map([[key, JSON.stringify({
      studentId: id, month, at, code: 'a'.repeat(64), name: 'תלמיד', controlId: 'current-declaration', resolved: 'blocked'
    })]]);
    const props = {
      getProperty: key => state.get(key),
      getProperties: () => Object.fromEntries(state),
      setProperty: (key, value) => state.set(key, value)
    };
    const data = [
      ['מזהה הצהרה', 'מועד הצהרה', 'שם תלמיד', 'תעודת זהות', 'חודש', 'בטל הצהרה', 'מצב'],
      ['current-declaration', at, 'תלמיד', id, month, true, 'פעילה'],
      ['stale-declaration', at, 'תלמיד', id, month, true, 'פעילה']
    ];
    const sheet = {
      getLastRow: () => data.length,
      getRange: (row, col, height) => ({
        getValue: () => data[0][row === 'F1' ? 5 : 6],
        getValues: () => data.slice(row - 1, row - 1 + height),
        setValues: ([values]) => values.forEach((value, index) => { data[row - 1][col + index - 1] = value; })
      })
    };
    const master = {getSheetByName: () => sheet};
    kdSyncScanDeclarationControls_(props, master, month);
    kdSyncScanDeclarationControls_(props, master, month);
    const review = JSON.parse(state.get(key));
    const journal = [...state.entries()].filter(([key]) => key.startsWith(KD_ACCOUNTS_PENDING));
    return { review, status: data.slice(1).map(row => row.slice(5)), journal };
  })()
`, {});
assert.equal(revocation.review.resolved, "blocked", "revocation does not undo a prior block");
assert.ok(revocation.review.revokedAt);
assert.deepEqual(JSON.parse(JSON.stringify(revocation.status)), [[false, "בוטלה"], [false, "אינה פעילה"]]);
assert.equal(revocation.journal.length, 1);
assert.equal(JSON.parse(revocation.journal[0][1]).kind, "scan-overage-revoked");
console.log("Sheet revocation preserves existing blocks, ignores stale rows and records the change once.");

const busyNavigation = vm.runInNewContext(source + `
  (() => {
    const settings = { enabled: true, requireScanOverageDeclaration: true, usageBasis: 'characters', overrides: {} };
    const props = { getProperty: () => null, getProperties: () => ({}) };
    let lockAttempts = 0;
    PropertiesService.getScriptProperties = () => props;
    LockService.getScriptLock = () => ({tryLock() { lockAttempts++; return false; }});
    kdQuotaConfig_ = () => settings;
    kdQuotaMaster_ = () => ({getSheetByName: () => null});
    kdCurrentMonth_ = () => '5787-04';
    kdPublicQuotaConfig_ = () => settings;
    kdStationQuotaAlerts_ = () => ({ overages: [], unlinked: [] });
    isAuthorizedTranscriptionToken_ = () => true;
    transcriptionJsonOutput_ = value => value;
    const read = (action, countOnly = false) => kdQuotaAction_({ action, metric: 'characters', countOnly });
    return {
      settings: read('quota-config'), quotaAlerts: read('quota-alerts'), count: read('quota-payment-alerts', true),
      paymentAlerts: read('quota-payment-alerts'), lockAttempts
    };
  })()
`, {PropertiesService: {}, LockService: {}});
assert.equal(busyNavigation.settings.ok, true);
assert.equal(busyNavigation.quotaAlerts.ok, true);
assert.equal(busyNavigation.count.count, 0);
assert.equal(busyNavigation.paymentAlerts.ok, true);
assert.equal(busyNavigation.lockAttempts, 1, "only the optional journal flush may try the busy lock");
console.log("Quota settings and alerts stay readable during a locked report import.");

const visibleBlockHistory = vm.runInNewContext(source + `
  (() => {
    const rows = [
      ['old-a', '2026-12-22T07:00:00Z', 'בדיקה', '123456789', 'A', KD_SCAN_BLOCK_DETAIL],
      ['new-a', '2026-12-22T09:00:00Z', 'בדיקה', '123456789', 'A', KD_SCAN_BLOCK_DETAIL],
      ['revoke-a', '2026-12-22T08:00:00Z', 'ביטול הצהרת תשלום', '123456789', 'A', 'בוטלה'],
      ['unrelated', '2026-12-22T06:00:00Z', 'בדיקה', '123456788', 'B', KD_SCAN_BLOCK_DETAIL],
      ['old-c', '2026-12-22T06:00:00Z', 'בדיקה', '123456787', 'C', KD_SCAN_BLOCK_DETAIL],
    ];
    const sheet = { getLastRow: () => rows.length + 1, getRange: () => ({getValues: () => rows}) };
    return kdScanDeclarationBlockHistory_({getSheetByName: () => sheet},
      [{studentId: '123456787', revokedAt: '2026-12-22T08:00:00Z'}]).map(row => row.id);
  })()
`, {});
assert.deepEqual(Array.from(visibleBlockHistory), ["new-a", "unrelated"]);
console.log("Revoked declaration alerts are hidden and newer blocks remain visible.");

const controlOnlyRevocation = vm.runInNewContext(source + `
  (() => {
    const rows = [
      ['old', '2026-12-22T07:00:00Z', 'בדיקה', '123456789', 'A', KD_SCAN_BLOCK_DETAIL],
      ['new', '2026-12-22T11:00:00Z', 'בדיקה', '123456789', 'A', KD_SCAN_BLOCK_DETAIL],
      ['cancelled', '2026-12-22T09:00:00Z', 'בדיקה', '012345678', 'B', KD_SCAN_BLOCK_DETAIL],
    ];
    const controls = [
      ['revoked-a', '2026-12-22T06:00:00Z', 'A', '123456789', 'טבת', false, 'בוטלה'],
      ['new-a', '2026-12-22T10:00:00Z', 'A', '123456789', 'טבת', false, 'פעילה'],
      ['revoked-b', '2026-12-22T08:00:00Z', 'B', 12345678, 'טבת', false, 'בוטלה'],
    ];
    const sheet = data => ({ getLastRow: () => data.length + 1, getRange: () => ({getValues: () => data}) });
    const master = { getSheetByName: key => sheet(key === KD_PAYMENT_JOURNAL ? rows : controls) };
    return kdScanDeclarationBlockHistory_(master, []).map(row => row.id);
  })()
`, {});
assert.deepEqual(Array.from(controlOnlyRevocation), ["new"]);
console.log("A cancellation stored only in the management sheet still removes the old alert.");

const managementBadgeCount = vm.runInNewContext(source + `
  (() => {
    kdStationQuotaAlerts_ = () => ({overages: [{id: '123456789'}, {id: '012345678'}],
      unlinked: [{name: 'ללא שיוך', month: '5787-04'}]});
    const rows = [['ת.ז.', 'שם', 'חסימת כניסה'], ['012345678', 'תלמיד', 'חסום']];
    const sheet = {getDataRange: () => ({getDisplayValues: () => rows})};
    const history = [];
    const journal = {
      setRightToLeft() { return this; }, setFrozenRows() { return this; },
      getLastRow: () => history.length,
      getRange: () => ({ setNumberFormat() {}, createTextFinder: id => ({
        matchEntireCell() { return this; }, findNext: () => history.find(row => row[0] === id)
      }) }),
      appendRow: row => history.push(row)
    };
    const master = {getSheetByName: name => name === KD_MANAGEMENT_ALERT_HISTORY ? (history.length ? journal : null) : sheet,
      insertSheet: () => journal};
    const props = {getProperties: () => Object.fromEntries(saved), getProperty: key => saved.get(key),
      setProperty: (key, value) => saved.set(key, value)};
    const document = {id: '5787-04:123456789', studentId: '123456789', name: 'תלמיד', at: '2026-12-23T05:00:00Z'};
    kdQuotaConfig_ = () => ({ enabled: true, requireScanOverageDeclaration: true });
    kdQuotaShareId_ = () => null;
    kdQuotaMaster_ = () => master;
    kdCurrentMonth_ = () => '5787-04';
    kdScanOverageReviews_ = () => [document];
    PropertiesService.getScriptProperties = () => props;
    isAuthorizedTranscriptionToken_ = () => true;
    transcriptionJsonOutput_ = payload => payload;
    const make = () => kdManagementAlerts_(props, master, kdQuotaConfig_(), '5787-04', [document]);
    const before = make();
    const alertId = before.paymentDeclarations[0].alertId;
    const mark = () => kdQuotaAction_({action:'quota-read-alert', metric:'characters', alertId});
    const after = mark();
    const repeated = mark();
    const reopened = make();
    document.at = '2026-12-23T06:00:00Z';
    const next = make();
    return { before: before.alertCount, after: after.alertCount, repeated: repeated.alertCount,
      reopened: reopened.paymentDeclarations[0].unread, next: next.alertCount, keys: saved.size,
      archived: history.length - 1, status: history[1]?.[3] };
  })()
`, {
  TORADELIA_HANDWRITING_MAPPING_TAB: 'מיפוי תמלול כתב יד', saved: new Map(), PropertiesService: {},
  SpreadsheetApp: {flush() {}},
  LockService: {getScriptLock: () => ({tryLock: () => true, releaseLock() {}})},
  Utilities: {
    DigestAlgorithm: {SHA_256: 'sha256'},
    computeDigest: (algorithm, value) => createHash(algorithm).update(value).digest(),
    base64EncodeWebSafe: value => Buffer.from(value).toString('base64url'),
  },
});
assert.equal(managementBadgeCount.before, 3);
assert.equal(managementBadgeCount.after, 2);
assert.equal(managementBadgeCount.repeated, 2);
assert.equal(managementBadgeCount.reopened, false);
assert.equal(managementBadgeCount.next, 3);
assert.equal(managementBadgeCount.keys, 1);
assert.equal(managementBadgeCount.archived, 1);
assert.equal(managementBadgeCount.status, "נקראה");
console.log("Marking a management alert read lowers the badge once, and a new declaration is unread.");

const triggerContext = vm.createContext({
  console: { error: () => {}, warn: () => {} },
  LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) },
  DriveApp: { getFileById: () => ({ getLastUpdated: () => new Date(500) }) },
});
vm.runInContext(source + `
  const values = new Map([
    [KD_SCAN_OVERAGE + '5787-04:123456789', '{broken'],
    [KD_SCAN_OVERAGE + '5787-04:987654321', JSON.stringify({month: '5787-04'})],
    [KD_QUOTA_SYNC, '{broken']
  ]);
  const props = {
    getProperty: key => values.get(key), getProperties: () => Object.fromEntries(values),
    getKeys: () => [...values.keys()],
  };
  globalThis.PropertiesService = { getScriptProperties: () => props };
  kdQuotaConfig_ = () => ({ enabled: true, requireScanOverageDeclaration: true, usageBasis: 'credits', sourceId: 'source' });
  kdQuotaMaster_ = () => ({});
  kdCurrentMonth_ = () => '5787-04';
  kdFlushAccountsJournal_ = kdSyncScanDeclarationControls_ = kdBackupQuotaData_ = () => {};
  kdQuotaOverrides_ = () => new Map();
  let alerts = 0;
  let syncs = 0;
  let reviews = 0;
  kdQuotaMail_ = () => { alerts++; };
  kdNotifyScanOverage_ = () => { reviews++; };
  kdSyncUsage_ = () => { syncs++; };
  globalThis.testQuotaTriggers = {
    run: () => { syncKitveiDaatUsageQuotas(); return {alerts, syncs, reviews}; },
    fast: () => { syncKitveiDaatDriveChanges(); return syncs; },
    checkpoint: month => values.set(KD_QUOTA_SYNC, JSON.stringify(['source', 500, 'master', 'roster', month])),
    requiresDeclaration: () => kdScanQuotaMonth_(props, kdQuotaConfig_(), '5787-04', '123456789', {balance: {reached: true}}),
  };
`, triggerContext);
const triggers = triggerContext.testQuotaTriggers;
assert.equal(triggers.requiresDeclaration(), "5787-04");
assert.deepEqual({ ...triggers.run() }, { alerts: 1, syncs: 1, reviews: 1 });
assert.equal(triggers.fast(), 2);
triggers.checkpoint("5787-03");
assert.equal(triggers.fast(), 3);
triggers.checkpoint("5787-04");
assert.equal(triggers.fast(), 3);
console.log("Quota triggers continue after malformed declarations and refresh after a damaged checkpoint or Hebrew month rollover.");
