const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const sent = [];
let serial = 0;
let localDate = "2027-01-08";
let hour = 15;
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
  LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock() {}, releaseLock() {} }) },
  ScriptApp: { getService: () => ({ getUrl: () => "https://example.test/exec" }) },
  MailApp: { sendEmail: message => sent.push(message), getRemainingDailyQuota: () => 1 },
  UrlFetchApp: { fetch: () => ({ getBlob: () => ({
    getContentType: () => "image/png", getBytes: () => Buffer.from("test-logo"),
  }) }) },
  Utilities: {
    base64Encode: bytes => Buffer.from(bytes).toString("base64"),
    newBlob: html => ({ getAs: type => ({ setName: name => ({ html, type, name }) }) }),
    getUuid: () => (++serial).toString(16).padStart(32, "0"), formatDate: (_date, _zone, format) => format === "H" ? String(hour) : format === "HH:mm" ? "15:00" : localDate },
});
for (const file of ["ToraDelia_Combined_Mail_Transcription.gs", "Kitvei_Daat_Usage_Quotas.gs", "Kitvei_Daat_Monthly_Report.gs"]) {
  vm.runInContext(fs.readFileSync("apps-script/" + file, "utf8"), box);
}

const month = "5787-04";
const day29 = Array.from({ length: 31 }, (_, index) => "2027-01-" + String(index + 1).padStart(2, "0"))
  .find(day => { localDate = day; return box.kdMonthlyReportIsDue_(month, new Date()); });
assert.ok(day29);
localDate = day29;
hour = 14;
assert.equal(box.kdMonthlyReportIsDue_(month, new Date()), false);
hour = 15;
assert.equal(box.kdMonthlyReportIsDue_(month, new Date()), true);
localDate = new Date(Date.parse(day29) + 86400000).toISOString().slice(0, 10);
assert.equal(box.kdMonthlyReportIsDue_(month, new Date()), false);
localDate = day29;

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
const recipients = ["manager@example.test", "quota@example.test"];
box.kdMonthlyReportPreferences_ = () => ({ recipients, rate: 1.8 });
box.kdMonthlySaveBudget_ = () => budget;
box.kdMonthlyReportSource_ = () => ({ ...report, notes: [] });
const schema = box.kdMonthlyReportFormFields_();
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
box.kdOpenMonthlyReportForm_ = () => form;
props.setProperty("KD_MONTHLY_REPORT_FORM_ID", form.getId());
props.setProperty("KD_MONTHLY_REPORT_STARTED_AT", "2026-12-28T08:00:00.000Z");
box.kdMonthlyReportAfterSync_(props, {}, {}, month, new Map());
box.kdMonthlyReportAfterSync_(props, {}, {}, month, new Map());
assert.deepEqual([...readers], recipients);
assert.deepEqual(sent.map(item => item.to), recipients);
const pdf = sent[0].attachments[0];
assert.equal(pdf.type, "application/pdf");
assert.match(pdf.name, /דוח חודשי.*\.pdf$/);
assert.match(pdf.html, /img src="data:image\/png;base64,/);
assert.match(pdf.html, /עמודים שנסרקו בפועל<\/th><td dir="ltr">24/);
assert.match(pdf.html, /תשלומים ויתרת חריגה/);
assert.doesNotMatch(pdf.html, /docs\.google\.com/);
assert.doesNotMatch(sent[0].body, /עמודים שנסרקו בפועל/);
function linkParams(message) {
  const url = /https:\/\/docs\.google\.com\/forms\/[^\n\s]+/.exec(message.body)[0];
  return new URL(url).searchParams;
}
const prefill = linkParams(sent[0]);
assert.equal(prefill.get("scannedPages"), "24");
assert.notEqual(prefill.get("code"), linkParams(sent[1]).get("code"));
const edited = Object.fromEntries(prefill);
Object.assign(edited, { scannedPages: "25", paidAmount: "7.2", notes: "<script>note</script>" });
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
assert.equal(linkParams(sent[2]).get("usageAmount"), "63");
assert.equal(linkParams(sent[2]).get("paidAmount"), "7.2");
assert.doesNotMatch(sent[2].htmlBody, /<script>note/);
assert.match(sent[2].attachments[0].name, /מתוקן\.pdf$/);
assert.match(sent[2].attachments[0].html, /&lt;script&gt;note&lt;\/script&gt;/);
assert.match(sent[2].attachments[0].html, /עמודים שנסרקו בפועל<\/th><td dir="ltr">25/);
submit(recipients[0], edited);
assert.equal(sent.length, 3);
console.log("Monthly report: Hebrew day 29, page costs, recipient isolation, Google Forms prefill and correction passed.");
