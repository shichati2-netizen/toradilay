const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const sent = [];
let serial = 0;
let localDate = "2027-01-08";
let hour = 9;
const stored = new Map();
const props = {
  getProperty: key => stored.get(key) ?? null,
  setProperty: (key, value) => stored.set(key, value),
  getKeys: () => [...stored.keys()],
  deleteProperty: key => stored.delete(key),
  setProperties: entries => Object.entries(entries).forEach(([key, value]) => stored.set(key, value)),
};
const box = vm.createContext({
  console,
  Session: { getEffectiveUser: () => ({ getEmail: () => "manager@example.test" }) },
  PropertiesService: { getScriptProperties: () => props },
  LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock() {}, releaseLock() {} }) },
  ScriptApp: { getService: () => ({ getUrl: () => "https://example.test/exec" }) },
  MailApp: { sendEmail: message => sent.push(message), getRemainingDailyQuota: () => 1 },
  Utilities: {
    computeHmacSha256Signature: input => input, base64EncodeWebSafe: input => input,
    newBlob: html => ({ getAs: type => ({ setName: name => ({ html, type, name, getName: () => name, getBytes: () => Buffer.from(html) }) }) }),
    getUuid: () => (++serial).toString(16).padStart(32, "0"), formatDate: (_date, _zone, format) => format === "H" ? String(hour) : format === "HH:mm" ? "09:00" : localDate },
});
for (const file of ["ToraDelia_Combined_Mail_Transcription.gs", "Kitvei_Daat_Usage_Quotas.gs", "Kitvei_Daat_Monthly_Report.gs"]) {
  vm.runInContext(fs.readFileSync("apps-script/" + file, "utf8"), box);
}

const month = "5787-04";
const day29 = Array.from({ length: 31 }, (_, index) => "2027-01-" + String(index + 1).padStart(2, "0"))
  .find(day => { localDate = day; return box.kdMonthlyReportIsDue_(month, new Date()); });
assert.ok(day29);
localDate = day29;
hour = 8;
assert.equal(box.kdMonthlyReportIsDue_(month, new Date()), false);
hour = 9;
assert.equal(box.kdMonthlyReportIsDue_(month, new Date()), true);
localDate = new Date(Date.parse(day29) + 86400000).toISOString().slice(0, 10);
assert.equal(box.kdMonthlyReportIsDue_(month, new Date()), false);
localDate = day29;

const charge = (key, student, kind, credits, characters, pages) =>
  [key, "", kind, student, "", credits, "", "", month, characters, pages];
const providerRows = [
  charge("job-1", "000000001", "provider-charge", 240, 200000, 150),
  charge("job-2", "000000002", "provider-charge", 292.29, 238000, 198),
  charge("job-3", "", "provider-action", "", 3000, 2),
  charge("credit", "", "provider-credit", 1500, "", ""),
];
const sheets = {
  "חיובי ספק לפי עבודה": {
    getRange: () => ({ getDisplayValue: () => "עמודים" }),
    getDataRange: () => ({ getValues: () => [[], ...providerRows] }),
  },
  "ספירת משתמשים חודשית": {
    getDataRange: () => ({ getValues: () => [[], [month, month + ":000000001"], [month, "another-visitor"]] }),
  },
};
const master = { getSheetByName: name => sheets[name] };
const settings = { sourceId: "provider-spreadsheet" };
props.setProperty("KD_PROVIDER_DETAILED_SOURCE", settings.sourceId);
props.setProperty("KD_MONTHLY_REPORT_VISIT_SECRET", "fixture-key");
const report = box.kdMonthlyReportSource_(props, master, settings, month);
assert.equal(report.users, 2);
assert.equal(report.scannedPages, 350);
assert.equal(report.characters, 441000);
assert.equal(report.usageCredits, 525);
assert.equal(report.packageShekels, 1298);
const exampleLedger = [
  { timestamp: '2026-12-20T11:31:00.000Z', credits: 869.04, addedCredits: 0 },
  { timestamp: '2026-12-30T08:27:00.000Z', credits: 0, addedCredits: 6.9 },
];
const providerPeriod = box.kdProviderPeriodBalance_(month, { month, at: '2026-12-20T11:30:00.000Z' }, 643.36, exampleLedger);
const screenshotUsage = box.kdMonthlyPurchasedUsage_(month, 869.04, 1500, providerPeriod);
assert.equal(screenshotUsage.usedCredits, 856.64);
assert.equal(screenshotUsage.remainingCredits, 643.36);
assert.equal(box.kdReportCreditMoney_(screenshotUsage.usedCredits), 741.28);
assert.equal(box.kdReportCreditMoney_(screenshotUsage.remainingCredits), 556.72);
const cutoff = "2026-12-20T11:30:00.000Z";
props.setProperty("KD_CREDIT_RESET_V1", JSON.stringify({ month, at: cutoff }));
const resetReport = box.kdMonthlyReportFromJobs_(props, master, month, [
  { timestamp: cutoff, credits: 1.79, characters: 179, pages: 1, studentId: "000000001" },
  { ...exampleLedger[0], characters: 24000, pages: 13, studentId: "000000002" },
  exampleLedger[1],
], 643.36);
assert.equal(resetReport.usageCredits, screenshotUsage.usedCredits);
assert.equal(resetReport.scannedPages, 13);
assert.equal(resetReport.users, 1);
props.deleteProperty("KD_CREDIT_RESET_V1");

const action = providerRows[2];
action[9] = "";
assert.equal(box.kdMonthlyReportSource_(props, master, settings, month).characters, "");
action[9] = 3000;
const differentMonth = "5787-05";
for (const row of providerRows) row[8] = differentMonth;
assert.equal(box.kdMonthlyReportSource_(props, master, settings, differentMonth).usageCredits, 527.29);
for (const row of providerRows) row[8] = month;
assert.throws(() => box.kdMonthlyReportSource_(props, master, settings, differentMonth), /אינו כולל נתונים/);
box.kdQuotaMaster_ = () => master;
box.kdQuotaConfig_ = () => settings;
box.kdCurrentMonth_ = () => month;
const recipients = ["manager@example.test", "quota@example.test"];
box.kdMonthlyReportPreferences_ = () => ({ recipients });
const schema = box.kdMonthlyReportFormFields_(true);
const readers = new Set(["former@example.test"]);
const form = {
  getId: () => "google-form-id",
  isAcceptingResponses: () => true,
  getPublishedReaders: () => [...readers].map(email => ({ getEmail: () => email })),
  addPublishedReaders: emails => emails.forEach(email => readers.add(email)),
  removePublishedReader: email => readers.delete(email),
  getItems: () => schema.map(([key, label]) => {
    const item = { createResponse: value => [key, value] };
    return { getTitle: () => label, asParagraphTextItem: () => item, asTextItem: () => item };
  }),
  createResponse() {
    const params = new URLSearchParams();
    return {
      withItemResponse: function ([key, value]) { params.set(key, value); return this; },
      toPrefilledUrl: () => "https://docs.google.com/forms/d/e/example/viewform?" + params.toString(),
    };
  },
};
box.kdEnsureCompactMonthlyForm_ = (_props, allowed) => {
  box.kdMonthlyReportFormReaders_(form, allowed);
  return form;
};
props.setProperty("KD_COMPACT_MONTHLY_REPORT_FORM_ID", form.getId());
props.setProperty("KD_MONTHLY_REPORT_STARTED_AT", "2026-12-28T08:00:00.000Z");
box.kdMonthlyReportAfterSync_(props, master, settings, month);
box.kdMonthlyReportAfterSync_(props, master, settings, month);
assert.deepEqual([...readers], recipients);
assert.deepEqual(sent.map(item => item.to), recipients);
const pdf = sent[0].attachments[0];
assert.equal(pdf.type, "application/pdf");
assert.match(pdf.name, /דוח חודשי.*\.pdf$/);
assert.match(pdf.html, /img src="data:image\/png;base64,/);
assert.match(pdf.html, /סך הדפים שנסרקו<\/th><td>350 דפים/);
assert.match(pdf.html, /1,260 תווים/);
assert.doesNotMatch(pdf.html, /עלות ממוצעת לדף/);
assert.match(pdf.html, /עלויות כולל מע״מ/);
assert.match(pdf.html, /₪1,298\.00/);
assert.match(pdf.html, /₪454\.30/);
assert.match(pdf.html, /₪843\.70/);
assert.doesNotMatch(pdf.html, /2\.29|מתנה|הפחתה/);
assert.doesNotMatch(pdf.html, /docs\.google\.com/);
assert.doesNotMatch(sent[0].body, /עמודים שנסרקו בפועל/);
assert.match(sent[0].htmlBody, /<td align="right" dir="rtl" style="text-align:right;/);
function linkParams(message) {
  const url = /https:\/\/docs\.google\.com\/forms\/[^\n\s]+/.exec(message.body)[0];
  return new URL(url).searchParams;
}
const prefill = linkParams(sent[0]);
assert.equal(prefill.get("scannedPages"), "350");
assert.equal(prefill.get("packageShekels"), "1298");
assert.notEqual(prefill.get("code"), linkParams(sent[1]).get("code"));
const edited = Object.fromEntries(prefill);
Object.assign(edited, { scannedPages: "300", usageCredits: "450", notes: "<script>note</script>" });
function submit(email, answers, source = form) {
  return box.onKitveiDaatMonthlyReportFormSubmit({ source, response: {
    getId: () => "response-1",
    getRespondentEmail: () => email,
    getItemResponses: () => schema.filter(([key]) => key in answers)
      .map(([key, label]) => ({ getItem: () => ({ getTitle: () => label }), getResponse: () => answers[key] })),
  } });
}
submit(recipients[1], edited);
assert.equal(sent.length, 2);
submit(recipients[0], edited, { getId: () => "foreign-form-id" });
assert.equal(sent.length, 2);
submit(recipients[0], edited);
assert.equal(sent.length, 3);
assert.equal(sent[2].to, recipients[0]);
assert.equal(linkParams(sent[2]).get("usageCredits"), "450");
assert.match(sent[2].attachments[0].html, /₪389\.40/);
assert.doesNotMatch(sent[2].htmlBody, /<script>note/);
assert.match(sent[2].attachments[0].name, /מתוקן\.pdf$/);
assert.match(sent[2].attachments[0].html, /&lt;script&gt;note&lt;\/script&gt;/);
assert.match(sent[2].attachments[0].html, /סך הדפים שנסרקו<\/th><td>300 דפים/);
submit(recipients[0], edited);
assert.equal(sent.length, 3);
box.sendKitveiDaatMonthlyReportTest();
assert.equal(sent.length, 4);
assert.equal(sent[3].to, recipients[0]);
assert.match(sent[3].subject, /ניסיון/);
assert.match(sent[3].attachments[0].html, /₪454\.30/);
console.log("Monthly report: Hebrew day 29, package costs, carryover, single-recipient trial, and form correction passed.");

const projected = vm.runInContext(`(() => {
  const classified = ['123', 'bad date', '000000001', '9.00', 'ILS', KD_NEDARIM_CATEGORY, '9845', 'רגילה', '1'];
  return kdSharedNedarimRows_([
    { values: classified, details: { payerName: 'private-name', phone: 'private-phone' } },
    { values: classified.map((value, index) => index === 5 ? 'אחרת' : value) },
  ]);
})()`, box);
assert.equal(projected.length, 1);
assert.equal(projected[0][2], 9);
assert.equal(projected[0][6], "חיוב תקין");
assert.doesNotMatch(JSON.stringify(projected), /000000001|private|9845/);
assert.match(pdf.html, /<span class="credits" dir="rtl" style="unicode-bidi:embed">&rlm;\(525 קרדיטים\)&rlm;<\/span>/);

let activeEmail = "outside@example.test";
box.Utilities.getUuid = () => "00000000-0000-4000-8000-" + (++serial).toString(16).padStart(12, "0");
box.Session.getActiveUser = () => ({ getEmail: () => activeEmail });
const commands = new Map();
box.CacheService = { getScriptCache: () => ({
  put: (key, value) => commands.set(key, value),
  get: key => commands.get(key),
  remove: key => commands.delete(key),
}) };
box.kdQuotaPage_ = html => html;
assert.match(box.doGet({ parameter: { action: "monthly-report-now" } }), /טרם הותקן/);
assert.equal(commands.size, 0);
activeEmail = recipients[0];
const requestFormId = "report-request-form";
const requestFormUrl = "https://docs.google.com/forms/d/e/report-request/viewform";
props.setProperty("KD_MONTHLY_MAIL_FORM_ID", requestFormId);
box.FormApp = { openById: id => {
  assert.equal(id, requestFormId);
  return { getPublishedUrl: () => requestFormUrl };
} };
assert.ok(box.doGet({ parameter: { action: "monthly-report-now" } }).includes(requestFormUrl));
const request = {
  source: { getId: () => requestFormId },
  response: {
    getId: () => "response-1",
    getRespondentEmail: () => activeEmail,
    getItemResponses: () => [{
      getItem: () => ({ getTitle: () => "בקשת דוח" }),
      getResponse: () => "שלח לי את הדוח המעודכן לחודש הנוכחי",
    }],
  },
};
box.DriveApp = { getFileById: () => ({ getMimeType: () => "google-sheets", getLastUpdated: () => new Date() }) };
box.MimeType = { GOOGLE_SHEETS: "google-sheets" };
let workbookOpened;
box.SpreadsheetApp = { openById: id => { workbookOpened = id; return "provider-workbook"; } };
box.kdDetailedProviderReport_ = workbook => {
  assert.equal(workbook, "provider-workbook");
  return {
    jobs: [{ month, credits: 30000, addedCredits: 0, characters: 24000, pages: 13, name: "Example" },
      { month: "5787-03", credits: 50000, addedCredits: 0, characters: 42000, pages: 21, name: "Example" }],
    balances: new Map(),
  };
};
box.kdQuotaRoster_ = () => ({ example: { ids: new Set(["000000001"]) } });
activeEmail = "";
box.onKitveiDaatReportRequestFormSubmit(request);
assert.equal(sent.length, 4);
activeEmail = "outside@example.test";
box.onKitveiDaatReportRequestFormSubmit(request);
assert.equal(sent.length, 5);
assert.equal(sent.at(-1).to, activeEmail);
assert.equal(sent.at(-1).attachments.length, 1);
assert.doesNotMatch(sent.at(-1).body, /עריכת נתוני הדוח/);
box.onKitveiDaatReportRequestFormSubmit(request);
assert.equal(sent.length, 5);
request.response.getId = () => "response-2";
activeEmail = recipients[0];
box.onKitveiDaatReportRequestFormSubmit(request);
assert.equal(workbookOpened, settings.sourceId);
assert.equal(sent.at(-1).to, recipients[0]);
assert.equal(linkParams(sent.at(-1)).get("scannedPages"), "13");
assert.equal(sent.length, 6);
box.onKitveiDaatReportRequestFormSubmit(request);
assert.equal(sent.length, 6);
if (process.env.KITVEI_REPORT_HTML) fs.writeFileSync(process.env.KITVEI_REPORT_HTML, sent.at(-1).attachments[0].html);
console.log("Shared payments projection, credit grouping, verified-account delivery without exposing edit access, and duplicate prevention passed.");
