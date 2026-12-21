const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const rows = [
  ["מזהה פעולה", "תאריך ושעה", "סוג פעולה", "תעודת זהות", "פירוט", "קרדיטים", "יחידות"],
  ["old-send", "2026-12-22T08:00:00.000Z", "sent", "012345678", "סריקה לתמלול", "", ""],
];
const mapping = [["תעודת זהות", "שם מלא"], ["012345678", "תלמיד לבדיקה"]];
let title = "יומן חשבונות";
const sheet = {
  setName(name) { title = name; return this; },
  getMaxRows: () => 1000,
  getMaxColumns: () => 26,
  getLastRow: () => rows.length,
  getLastColumn: () => Math.max(...rows.map(row => row.length)),
  getRange(row, col, height, width) {
    const read = () => Array.from({ length: height }, (_, y) =>
      Array.from({ length: width }, (_, x) => rows[row + y - 1]?.[col + x - 1] ?? ""));
    return {
      getValue: () => rows[0][7] ?? "",
      getValues: read,
      getDisplayValues: read,
      setNumberFormat() {},
      setValues(data) {
        data.forEach((values, y) => {
          const index = row + y - 1;
          rows[index] ??= [];
          values.forEach((value, x) => { rows[index][col + x - 1] = value; });
        });
      },
    };
  },
};
const master = {
  getSheetByName(name) {
    if (name === title) return sheet;
    if (name === "מיפוי תמלול כתב יד") return {
      getLastRow: () => mapping.length,
      getRange: () => ({ getDisplayValues: () => mapping.slice(1) }),
    };
    return null;
  },
};
const pending = new Map();
const props = {
  getProperties: () => Object.fromEntries(pending),
  setProperty: (key, value) => pending.set(key, value),
  deleteProperty: key => pending.delete(key),
};
const context = vm.createContext({
  TORADELIA_HANDWRITING_MAPPING_TAB: "מיפוי תמלול כתב יד",
  SpreadsheetApp: { flush() {} },
  Utilities: { formatDate: date => date.toISOString().slice(0, 10) },
  console,
});
vm.runInContext(fs.readFileSync(require.resolve("../apps-script/Kitvei_Daat_Usage_Quotas.gs"), "utf8"), context);

const date = "2026-12-22T09:00:00.000Z";
const month = context.kdHebrewMonthForDate_(date.slice(0, 10));
const read = () => context.kdReadAccountsJournal_(props, master, month, 0);
assert.equal(read().entries[0].studentName, "תלמיד לבדיקה");
assert.equal(title, "יומן פעולות");
assert.equal(rows[1][0], "old-send");
assert.equal(rows[1][7], "תלמיד לבדיקה");

mapping[1][1] = "שם חדש";
for (let attempt = 0; attempt < 2; attempt++) {
  context.kdQueueAccountEvent_(props, "provider:work-001", "provider-charge", {
    studentId: "012345678", credits: 1.25,
  }, date);
  const journal = read();
  assert.equal(journal.entries.length, 2);
  assert.equal(journal.entries[0].studentName, "שם חדש");
  assert.equal(journal.entries[1].studentName, "תלמיד לבדיקה");
  assert.equal(journal.summary.sent, 1);
  assert.equal(journal.summary.providerJobs, 1);
  assert.equal(journal.summary.providerCredits, 1.25);
  assert.equal(journal.summary.credits, 0);
  assert.equal(pending.size, 0);
}
console.log("Operations journal migration, names, and separate provider charges passed.");
