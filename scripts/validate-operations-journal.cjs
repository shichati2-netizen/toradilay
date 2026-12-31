const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const rows = [
  ["מזהה פעולה", "תאריך ושעה", "סוג פעולה", "תעודת זהות", "פירוט", "קרדיטים", "יחידות"],
  ["old-send", "2026-12-22T08:00:00.000Z", "sent", "012345678", "סריקה לתמלול", "", ""],
  ["old-declaration", "2026-12-22T08:10:00.000Z", "scan-overage-declaration", "012345678", "הצהרה קודמת", "", ""],
];
const paymentRows = [];
const mapping = [["תעודת זהות", "שם מלא"], ["012345678", "תלמיד לבדיקה"]];
let title = "יומן חשבונות";
function makeSheet(rows, sheetId) {
  return {
    setName(name) { title = name; return this; },
    getSheetId: () => sheetId,
    deleteRow: index => rows.splice(index - 1, 1),
    setRightToLeft() { return this; },
    setFrozenRows() { return this; },
    appendRow: row => rows.push(row),
    hideColumns() {},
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
}
const sheet = makeSheet(rows, 1);
let paymentSheet;
const master = {
  getId: () => "master",
  insertSheet(name) {
    assert.equal(name, "יומן הצהרות תשלום");
    return (paymentSheet = makeSheet(paymentRows, 2));
  },
  getSheetByName(name) {
    if (name === title) return sheet;
    if (name === "יומן הצהרות תשלום") return paymentSheet || null;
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
  getProperty: key => pending.get(key) ?? null,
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
assert.equal(rows.length, 2);
assert.deepEqual(paymentRows[1], ["old-declaration", "2026-12-22T08:10:00.000Z", "הצהרה על רכישת יחידות",
  "012345678", "תלמיד לבדיקה", "הצהרה קודמת"]);

mapping[1][1] = "שם חדש";
for (let attempt = 0; attempt < 2; attempt++) {
  context.kdQueueAccountEvent_(props, "provider:work-001", "provider-charge", {
    studentId: "012345678", credits: 1.25,
  }, date);
  context.kdQueueAccountEvent_(props, "new-declaration", "scan-overage-review", {
    studentId: "012345678", detail: "נבדק",
  }, date);
  const journal = read();
  assert.equal(journal.entries.length, 2);
  assert.equal(journal.entries[0].studentName, "שם חדש");
  assert.equal(journal.entries[1].studentName, "תלמיד לבדיקה");
  assert.equal(journal.summary.sent, 1);
  assert.equal(journal.summary.providerJobs, 1);
  assert.equal(journal.summary.providerCredits, 1.25);
  assert.equal(journal.summary.credits, 0);
  assert.equal(paymentRows.length, 3);
  assert.equal(paymentRows[2][4], "שם חדש");
  assert.equal(paymentRows[2][2], "בדיקת הצהרת תשלום");
  assert.equal([...pending.keys()].filter(key => key.startsWith("KD_ACCOUNTS_EVENT:")).length, 0);
}
const filtered = context.kdReadAccountsJournal_(props, master, month, 0, "provider-charge", "חדש 012345678");
assert.equal(filtered.total, 1);
assert.equal(filtered.entries[0].studentName, "שם חדש");
assert.equal(filtered.summary.sent, 1);
assert.equal(context.kdReadAccountsJournal_(props, master, month, 50, "provider-charge", "חדש").entries.length, 0);
assert.equal(context.kdReadAccountsJournal_(props, master, month, 0, "sent", "חדש").total, 0);
console.log("Operations journal names and provider charges, and separate payment journal migration passed.");
