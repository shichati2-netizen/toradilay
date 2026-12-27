const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

let day = "2026-12-26";
let sent = 0;
let lockTaken = false;
let sendThrows = false;
const rows = [];
const properties = new Map();
const sheet = {
  getLastRow: () => rows.length,
  setRightToLeft() { return this; },
  setFrozenRows() { return this; },
  appendRow: values => rows.push(values),
  getRange(row, column, height = 1, width = 1) {
    return {
      setNumberFormat() {},
      getDisplayValues() {
        return Array.from({ length: height }, (_, i) =>
          Array.from({ length: width }, (_, j) => String(rows[row - 1 + i]?.[column - 1 + j] ?? "")));
      },
      setValues(values) {
        values.forEach((cells, i) => cells.forEach((cell, j) => { rows[row - 1 + i][column - 1 + j] = cell; }));
      },
      setValue(value) { this.setValues([[value]]); },
    };
  },
};
let logExists = false;
const master = {
  getSheetByName: () => logExists ? sheet : null,
  insertSheet: name => { assert.equal(name, "לוג שליחת קבצים למייל"); logExists = true; return sheet; },
};
const payload = {
  studentId: "012345678", name: "משה <דוגמה>", email: "student@example.test",
  files: [{ name: "מקור.pdf", mime: "application/pdf", base64: "JVBERg==" }], logo: "bG9nbw==",
};
const context = vm.createContext({
  PropertiesService: { getScriptProperties: () => ({
    getProperty: key => properties.get(key), setProperty: (key, value) => properties.set(key, value),
  }) },
  LockService: { getScriptLock: () => ({
    tryLock() { if (lockTaken) return false; lockTaken = true; return true; },
    releaseLock() { lockTaken = false; },
  }) },
  SpreadsheetApp: { flush() {} },
  Utilities: {
    getUuid: () => "11111111-1111-4111-8111-111111111111",
    formatDate: (date, zone) => { assert.equal(zone, "Asia/Jerusalem"); return day; },
    base64Decode: value => Buffer.from(value, "base64"),
    newBlob: (bytes, mime, name) => ({ bytes, mime, getName: () => name }),
  },
  GmailApp: {
    createDraft(email, subject, plain, options) {
      return { send() {
        if (sendThrows) throw new Error("unknown mail transport result");
        sent++;
        assert.equal(email, payload.email);
        assert.equal(subject, "כתבי דעת - שירות קבלת קבצים למייל");
        assert.match(options.htmlBody, /משה &lt;דוגמה&gt;/);
        assert.match(options.htmlBody, /text-align:right">בס״ד<br>/);
        assert.match(options.htmlBody, /cid:kitveiLogo[^>]*><div[^>]*>ישיבת דעת אהרן<\/div>/);
        assert.equal(options.attachments[0].bytes.toString(), "%PDF");
        assert.equal(options.inlineImages.kitveiLogo.mime, "image/png");
        assert.equal(run("student-files-mail-send", payload).ok, false);
        return { getId: () => 'gmail-sent-message', getDate: () => new Date() };
      } };
    },
  },
  kdQuotaMaster_: () => master,
});
vm.runInContext(fs.readFileSync("apps-script/ToraDelia_Combined_Mail_Transcription.gs", "utf8") +
  "\nisAuthorizedTranscriptionToken_ = token => token === 'test'; transcriptionJsonOutput_ = value => value;", context);
const run = (action, props) => context.doPost({ postData: { contents: JSON.stringify({ action, token: "test", ...props }) } });
assert.equal(run("student-files-mail-status", { ...payload, token: "invalid" }).ok, false);
assert.equal(run("student-files-mail-status", payload).blocked, false);
assert.equal(run("student-files-mail-status", payload).email, "");
assert.equal(run("student-files-mail-save", { ...payload, email: "invalid" }).ok, false);
assert.equal(run("student-files-mail-save", { ...payload, token: "invalid" }).ok, false);
const otherStudent = { studentId: "012345679", email: "other@example.test" };
assert.equal(run("student-files-mail-save", otherStudent).email, otherStudent.email);
assert.equal(run("student-files-mail-status", otherStudent).email, otherStudent.email);
assert.equal(run("student-files-mail-status", payload).email, "");
assert.equal(run("student-files-mail-send", { ...payload, email: "a@example.test,b@example.test" }).ok, false);
assert.equal(run("student-files-mail-send", payload).sent, true);
assert.equal(run("student-files-mail-status", payload).email, payload.email);
assert.equal(run("student-files-mail-status", payload).blocked, true);
assert.equal(run("student-files-mail-send", payload).ok, false);
assert.equal(run("student-files-mail-status", { studentId: "012345679" }).blocked, false);
assert.equal(sent, 1);
const tracker = JSON.parse(properties.get("KD_MAIL_DELIVERY_11111111-1111-4111-8111-111111111111"));
assert.equal(tracker.gmailId, "gmail-sent-message");
assert.equal(tracker.studentId, payload.studentId);
assert.equal(tracker.email, payload.email);
const report = [
  "Content-Type: message/delivery-status", "", "Original-Message-ID: <sent@example.test>", "",
  "Final-Recipient: rfc822; student@example.test", "Action: failed", "Status: 5.1.1",
].join("\r\n");
assert(context.kdMailBadAddressReport_(report).ids.has("sent@example.test"));
assert(context.kdMailBadAddressReport_(report).recipients.has(payload.email));
assert.equal(context.kdMailBadAddressReport_(report.replace("5.1.1", "5.2.2")), null);
assert.equal(rows[1][6], "נשלח");
day = "2026-12-27";
assert.equal(run("student-files-mail-status", payload).blocked, false);
assert.equal(run("student-files-mail-send", { ...payload, email: "outdated@example.test" }).ok, false);
sendThrows = true;
assert.equal(run("student-files-mail-send", payload).ok, false);
assert.equal(rows[2][6], "נדרשת בדיקה");
assert.equal(run("student-files-mail-status", payload).blocked, true);
assert.equal(sent, 1);
console.log("Student file mail: authorization, originals, HTML, duplicate exclusion, midnight and ambiguous delivery passed.");
