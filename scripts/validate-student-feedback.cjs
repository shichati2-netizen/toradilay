const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

let rows;
let sequence = 0;
const students = [["ת.ז.", "שם"], ["012345678", "תלמיד א"], ["012345679", "תלמיד ב"]];
const displayed = value => String(value ?? "").replace(/^'(?=[=+@-])/, "");
function appendRange(row, column, height = 1, width = 1) {
  return {
    setNumberFormat() { return this; },
    getDisplayValue() { return this.getDisplayValues()[0][0]; },
    setValues(values) {
      values.forEach((cells, offset) => {
        const target = (rows[row - 1 + offset] ??= []);
        cells.forEach((value, index) => { target[column - 1 + index] = value; });
      });
    },
    setValue(value) { this.setValues([[value]]); },
    getDisplayValues() {
      return Array.from({ length: height }, (_, offset) =>
        Array.from({ length: width }, (_, index) => displayed(rows[row - 1 + offset]?.[column - 1 + index])));
    },
    createTextFinder(value) {
      return {
        matchEntireCell() { return this; },
        findNext() {
          const offset = rows.slice(row - 1, row - 1 + height).findIndex(cells => cells[column - 1] === value);
          return offset < 0 ? null : { getRow: () => row + offset };
        },
      };
    },
  };
}
const sheet = {
  setRightToLeft() { return this; },
  setFrozenRows() { return this; },
  getLastRow: () => rows.length,
  getMaxRows: () => 1000,
  getRangeList: references => ({
    setValue(value) {
      references.forEach(reference => appendRange(Number(reference.slice(1)), reference[0] === "J" ? 10 : 11).setValue(value));
    },
  }),
  hideColumns() {},
  getRange: appendRange,
  appendRow: row => rows.push(row),
};
const master = {
  getSheetByName: name => name === "מיפוי תמלול כתב יד"
    ? { getDataRange: () => ({ getDisplayValues: () => students }) } : rows ? sheet : null,
  insertSheet: () => { rows = []; return sheet; },
};
const context = vm.createContext({
  PropertiesService: { getScriptProperties: () => ({}) },
  LockService: { getScriptLock: () => ({tryLock: () => true, releaseLock() {}}) },
  SpreadsheetApp: { flush() {} },
  kdQuotaMaster_: () => master,
  kdQuotaMappingId_: v => /^\d{9}$/.test(v) ? v : "",
  Utilities: { getUuid: () => "0b000000-0000-4000-8000-" + String(++sequence).padStart(12, "0") },
});
vm.runInContext(fs.readFileSync("apps-script/ToraDelia_Combined_Mail_Transcription.gs", "utf8") +
  "\nisAuthorizedTranscriptionToken_ = token => token === 'test'; transcriptionJsonOutput_ = value => value;", context);
const run = (action, props = {}) => context.doPost({postData: {contents: JSON.stringify({action, token: "test", ...props})}});
const sample = { id: "0a000000-0000-4000-8000-000000000001", studentId: "012345678", name: "תלמיד לבדיקה", subject: "סריקה", message: "=טקסט רגיל" };
assert.equal(run("feedback-submit", {...sample, token: "incorrect"}).ok, false);
assert.equal(run("feedback-list").entries.length, 0);
assert.equal(run("feedback-submit", sample).ok, true);
assert.equal(run("feedback-submit", sample).ok, true);
assert.equal(run("feedback-submit", {...sample, studentId: "012345679"}).ok, false);
assert.equal(rows.length, 2);
assert.equal(rows[1][5], "'=טקסט רגיל");
assert.equal(run("feedback-list").entries[0].studentId, sample.studentId);
assert.equal(run("feedback-answer", {id: sample.id, reply: "התקבל וטופל"}).ok, true);
assert.equal(run("feedback-answer", {id: sample.id, reply: "מענה מתחרה"}).ok, false);
assert.equal(run("feedback-replies", {studentId: "012345679"}).replies.length, 0);
assert.equal(run("feedback-seen", {id: sample.id, studentId: "012345679"}).ok, false);
assert.equal(run("feedback-replies", {studentId: sample.studentId}).replies[0].reply, "התקבל וטופל");
assert.equal(run("feedback-seen", {id: sample.id, studentId: sample.studentId}).ok, true);
assert.equal(run("feedback-replies", {studentId: sample.studentId}).replies.length, 0);
assert.ok(run("feedback-list").entries[0].seenAt);
console.log("Feedback submission, authorization, replies, duplicate protection and shared read state passed.");

const pending = { ...sample, id: "0a000000-0000-4000-8000-000000000002" };
assert.equal(run("feedback-submit", pending).ok, true);
assert.equal(run("feedback-count").pendingCount, 1);
assert.equal(run("feedback-list").pendingCount, 1);
assert.equal(run("feedback-list", {readState: "unread"}).entries[0].id, pending.id);
const seen = run("feedback-admin-seen", {id: pending.id});
assert.ok(seen.adminReadAt);
assert.equal(seen.pendingCount, 0);
assert.equal(run("feedback-list").entries[0].reply, "");
assert.equal(run("feedback-admin-seen", {id: pending.id}).adminReadAt, seen.adminReadAt);
assert.equal(run("feedback-list").entries[0].adminReadAt, seen.adminReadAt);
assert.equal(run("feedback-list", {readState: "unread"}).entries.length, 0);
assert.equal(run("feedback-list", {readState: "read"}).entries[0].id, pending.id);
assert.equal(run("feedback-list", {readState: "read", query: pending.studentId + " " + pending.subject}).entries[0].id, pending.id);
assert.equal(run("feedback-list", {query: "לא מופיע בטקסט"}).entries.length, 0);
assert.equal(run("feedback-list", {readState: "unread", query: pending.studentId}).entries.length, 0);
assert.equal(run("feedback-answer", {id: pending.id, reply: "מענה לבדיקה"}).ok, true);
assert.equal(run("feedback-count").pendingCount, 0);
console.log("Feedback badge counts unanswered requests only.");

const unread = { ...sample, id: "0a000000-0000-4000-8000-000000000003" };
assert.equal(run("feedback-submit", unread).ok, true);
assert.equal(run("feedback-list").entries[0].id, unread.id);
const beforeTrash = rows.length;
assert.equal(run("feedback-admin-bulk", { operation: "trash", ids: [unread.id, pending.id] }).ok, true);
assert.equal(run("feedback-list").entries.length, 1);
assert.equal(run("feedback-list", { trash: true }).entries.length, 2);
assert.equal(run("feedback-list", { readState: "read" }).entries.some(entry => entry.id === pending.id), false);
assert.equal(rows.length, beforeTrash);
assert.equal(run("feedback-admin-bulk", { operation: "restore", ids: [unread.id] }).ok, true);
assert.equal(run("feedback-admin-bulk", { operation: "read", ids: [unread.id] }).pendingCount, 0);
assert.equal(run("feedback-admin-bulk", { operation: "unread", ids: [unread.id] }).pendingCount, 1);
const individual = { id: "0a000000-0000-4000-8000-000000000004", studentId: sample.studentId, subject: "הודעה אישית", message: "נא לפנות למזכירות" };
assert.equal(run("feedback-send-notice", individual).recipientCount, 1);
assert.equal(run("feedback-send-notice", individual).recipientCount, 1);
const inbox = run("feedback-replies", { studentId: sample.studentId, onlyNotices: true });
assert.equal(inbox.replies.length, 1);
assert.equal(inbox.replies[0].kind, "notice");
assert.equal(inbox.replies[0].broadcast, false);
assert.equal(run("feedback-replies", { studentId: "012345679" }).replies.length, 0);
assert.equal(run("feedback-seen", { id: inbox.replies[0].id, studentId: "012345679" }).ok, false);
assert.equal(run("feedback-send-notice", { ...individual, id: "0a000000-0000-4000-8000-000000000005", all: true }).recipientCount, 2);
assert.equal(run("feedback-replies", { studentId: "012345679" }).replies.length, 1);
assert.equal(run("feedback-list").entries.some(entry => entry.kind === "notice"), false);
console.log("Inbox ordering, soft deletion, restores and student notice isolation passed.");

const second = { ...individual, id: "0a000000-0000-4000-8000-000000000006", subject: "הודעה אישית נוספת" };
assert.equal(run("feedback-send-notice", second).recipientCount, 1);
const outstanding = run("feedback-replies", { studentId: sample.studentId }).replies;
assert.equal(outstanding.length, 4);
assert.equal(outstanding.find(row => row.id === pending.id).broadcast, false);
const general = outstanding.find(row => row.broadcast);
assert.ok(general);
assert.equal(run("feedback-seen", { id: general.id, studentId: sample.studentId }).ok, true);
assert.equal(run("feedback-replies", { studentId: sample.studentId }).replies.length, 3);
assert.equal(run("feedback-replies", { studentId: "012345679" }).replies[0].broadcast, true);
const singleBroadcast = { ...individual, id: "0a000000-0000-4000-8000-000000000007", subject: "כללית לנמען יחיד", all: true };
students.splice(2);
assert.equal(run("feedback-send-notice", singleBroadcast).recipientCount, 1);
assert.equal(run("feedback-replies", { studentId: sample.studentId }).replies.find(row => row.subject === singleBroadcast.subject).broadcast, true);
console.log("Multiple unread replies, broadcast priority markers, and independent read acknowledgements passed.");
