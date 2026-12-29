const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
let now = Date.parse("2026-12-27T20:00:00Z");
const MockDate = class extends Date { static now() { return now; } };
const atom = new Map();
const props = {
  getProperty(k) { return atom.get(k) ?? null; },
  setProperty(k, v) { atom.set(k, v); },
  deleteProperty(k) { atom.delete(k); },
  getKeys() { return [...atom.keys()]; },
};
let triggers = [];
let scans = 0;
let sequence = 0;
let messages = [];
const writes = [];
const box = vm.createContext({
  console, Date: MockDate,
  PropertiesService: { getScriptProperties: () => props },
  LockService: { getUserLock: () => ({ tryLock: () => true, waitLock() {}, releaseLock() {} }) },
  Session: { getEffectiveUser: () => ({ getEmail: () => "service@example.test" }) },
  GmailApp: { search(query) {
    scans++;
    assert.match(query, /from:provider@example\.test/);
    return messages.length ? [{ getMessages: () => messages }] : [];
  } },
  ScriptApp: {
    getProjectTriggers: () => triggers,
    newTrigger(handler) {
      return { timeBased: () => ({ after: ms => ({ create() {
        const id = String(++sequence);
        triggers.push({ getHandlerFunction: () => handler, getUniqueId: () => id, delay: ms });
      } }) }) };
    },
    deleteTrigger(trigger) { triggers = triggers.filter(item => item !== trigger); },
  },
  DriveApp: { getFolderById: id => id },
});
vm.runInContext(fs.readFileSync("apps-script/ToraDelia_Combined_Mail_Transcription.gs", "utf8"), box);
vm.runInContext(fs.readFileSync("apps-script/Kitvei_Daat_Usage_Quotas.gs", "utf8"), box);
box.isAuthorizedTranscriptionToken_ = t => t === "secret";
box.transcriptionJsonOutput_ = value => value;
box.getTranscriptionReplySenders_ = () => [];
const studentId = "012345678";
const title = "מראה מקומות - בור ט׳ ובור ו׳";
const providerTitle = "כתב יד 007365 - " + title + " - - כתבי דעת - דעת אהרן [ישיב ה] - " + studentId;
assert.equal(box.hiSichosiReplyTitle_(providerTitle, studentId), title);
assert.equal(box.hiSichosiReplyTitle_("כתב יד מספר 7 – " + title + " – כתבי דעת – ישיבת דעת אהרן", studentId), title);
assert.equal(box.hiSichosiReplyTitle_(title + " - " + studentId, studentId), title);
assert.equal(box.hiSichosiReplyTitle_(title + " - 987654321", studentId), title + " - 987654321");
assert.equal(box.hiSichosiReplyTitle_(studentId, studentId), "תמלול");
assert.equal(box.hiSichosiReplyTitle_("כתב יד מספר 7 - " + title + " - דעת אהרן [ישיבה]", studentId), title);
assert.equal(box.hiSichosiCharactersFromMail_("ירדו מהיתרה: 5,000 תווים."), 5000);
assert.equal(box.hiSichosiCharactersFromMail_("נשארו 100 תווים"), null);
assert.equal(box.hiSichosiReplyTitle_("כתב יד מספר 17", studentId), "כתב יד מספר 17");

const driveFiles = [];
function testFile(name) {
  let description = "";
  return {
    getName: () => name, getDescription: () => description,
    setName(value) { name = value; }, setDescription(value) { description = value; },
  };
}
const replyFolder = {
  getFilesByName(name) {
    const matches = driveFiles.filter(file => file.getName() === name);
    return { hasNext: () => matches.length > 0, next: () => matches.shift() };
  },
  createFile(blob) {
    const file = testFile(blob.name);
    driveFiles.push(file);
    return file;
  },
};
const attached = name => ({ getName: () => name, copyBlob: () => ({ setName: value => ({ name: value }) }) });
const reply = attached(providerTitle + ".docx");
const pendingFile = testFile("kitvei-hi-sichosi-first-0.pending");
driveFiles.push(pendingFile);
box.saveHiSichosiReplyFile_(replyFolder, reply, "first", 0, studentId);
assert.equal(pendingFile.getName(), title + ".docx");
box.saveHiSichosiReplyFile_(replyFolder, reply, "first", 0, studentId);
box.saveHiSichosiReplyFile_(replyFolder, reply, "second", 0, studentId);
assert.deepEqual(driveFiles.map(file => file.getName()), [title + ".docx", title + " (2).docx"]);
const oldName = testFile(providerTitle + ".docx");
oldName.setDescription("kitvei-hi-sichosi:legacy:0");
driveFiles.push(oldName);
box.saveHiSichosiReplyFile_(replyFolder, reply, "legacy", 0, studentId);
assert.equal(driveFiles.length, 3);
box.saveHiSichosiReplyFile_(replyFolder, attached(providerTitle + ".ppt"), "invalid", 0, studentId);
assert.equal(driveFiles.length, 3);
box.saveHiSichosiReplyFile_ = (folder, attachment, id) => writes.push([folder, id]);
const configure = enabled => box.configureHiSichosiMail_({ enabled, email: "provider@example.test", token: "secret" });
const first = now;
assert.equal(triggers.length, 0);
assert.equal(configure(true).ok, true);
assert.equal(triggers.length, 0);
assert.equal(box.hiSichosiSubjectId_("Re: מסמך 012345678"), "012345678");
assert.equal(box.hiSichosiSubjectId_("012345678 / 012345679"), "");
assert.equal(box.hiSichosiSubjectId_("1012345678"), "");
box.rememberHiSichosiScan_(props, "one", "012345678", "folder1", first, first);
assert.equal(triggers.length, 1);
assert.equal(triggers[0].delay, 120000);
function incoming(id, from, subject, time) {
  return { getId: () => id, getFrom: () => from, getSubject: () => subject,
    getDate: () => new MockDate(time), getPlainBody: () => "", getAttachments: () => [{}] };
}
now += 120000;
messages = [
  incoming("good", "Provider <provider@example.test>", "Re: 012345678", now),
  incoming("bad-sender", "evil@example.test", "012345678", now),
  incoming("other-account", "provider@example.test", "012345679", now),
  incoming("old", "provider@example.test", "012345678", first - 1000),
];
box.pollHiSichosiScanReplies({ triggerUid: triggers[0].getUniqueId() });
assert.deepEqual(writes, [["folder1", "good"]]);
assert.equal(triggers.length, 1);
now = first + 5 * 60000;
box.rememberHiSichosiScan_(props, "two", "012345679", "folder2", now, now);
assert.equal(triggers.length, 1);
now = first + 10 * 60000;
messages = [incoming("later", "provider@example.test", "012345679", now)];
box.pollHiSichosiScanReplies({ triggerUid: triggers[0].getUniqueId() });
assert.deepEqual(writes.at(-1), ["folder2", "later"]);
assert.equal(triggers.length, 1);
now = first + 49 * 60 * 60000;
messages = [];
box.pollHiSichosiScanReplies({ triggerUid: triggers[0].getUniqueId() });
assert.equal(triggers.length, 0);
assert.equal(atom.has("TD_HI_SICHOSI_WINDOW:two"), false);
box.rememberHiSichosiScan_(props, "three", "012345678", "folder1", now, now);
assert.equal(configure(false).ok, true);
assert.equal(triggers.length, 0);
const scanCount = scans;
box.pollHiSichosiScanReplies({});
assert.equal(scans, scanCount);

const completion = [
  "פענוח כתב היד הושלם",
  "תעודת זהות: 012345678",
  "ירדו מהיתרה: 5,000 תווים.",
  "יתרת התווים נגמרה, ולכן העמודים האלה לא פוענחו: 4, 5, 6, 7, 8, 9, 10, 11.",
  "התווים נגמרו באמצע העמוד האחרון שפענחנו. השלמנו אותו בלי חיוב נוסף.",
  "כניסה לאזור האישי",
].join("\n");
assert.equal(box.hiSichosiBodyStudentId_(completion), studentId);
assert.equal(box.hiSichosiBodyStudentId_(completion + "\nת.ז. 987654321"), null);
assert.equal(box.hiSichosiReplyNote_("הפענוח הושלם.\nירדו מהיתרה: 5,000 תווים."), "");
const note = box.hiSichosiReplyNote_(completion);
assert.match(note, /לא פוענחו: 4, 5, 6, 7, 8, 9, 10, 11/);
assert.match(note, /השלמנו אותו בלי חיוב נוסף/);
assert.doesNotMatch(note, /012345678|ירדו מהיתרה|כניסה לאזור האישי/);

const notices = new Map();
box.saveHiSichosiReplyNotice_ = (_props, id, messageId, text) => notices.set(messageId, [id, text]);
assert.equal(box.configureHiSichosiMail_({ enabled: true, email: "provider@example.test", token: "secret", showReplyNotes: true }).hiSichosiReplyNotes, true);
assert.equal(configure(true).hiSichosiReplyNotes, true);
const requestTime = now;
box.rememberHiSichosiScan_(props, "noted", studentId, "folder1", now, now);
now += 20 * 60000;
function incomingNote(id, sender, subject, body) {
  return { ...incoming(id, sender, subject, now), getPlainBody: () => body, getAttachments: () => [] };
}
messages = [
  incomingNote("body-id", "provider@example.test", "פענוח כתב היד הושלם", completion),
  incomingNote("mismatched", "provider@example.test", "פענוח 987654321", completion),
  incomingNote("unknown", "nobody@example.test", "פענוח כתב היד הושלם", completion),
  incomingNote("routine", "provider@example.test", studentId, "פענוח כתב היד הושלם"),
];
box.pollHiSichosiScanReplies({ triggerUid: triggers[0].getUniqueId() });
assert.deepEqual([...notices], [["body-id", [studentId, note]]]);
assert.equal(triggers[0].delay, 15 * 60000);
box.rememberHiSichosiScan_(props, "noted-new", studentId, "folder1", now, now);
assert.equal(triggers.length, 1);
assert.equal(triggers[0].delay, 120000);
now = requestTime + 49 * 60 * 60000;
messages = [];
box.pollHiSichosiScanReplies({ triggerUid: triggers[0].getUniqueId() });
assert.equal(triggers.length, 0);
assert.equal(configure(false).ok, true);

const reportRows = [
  ["job1", "", "provider-charge", studentId, "תמלול · מסמך א.pdf", 3, 2, "", "", 2048],
  ["job2", "", "provider-charge", "987654321", "תמלול · מסמך א.pdf", 1, 1, "", "", 999],
  ["job3", "", "provider-charge", studentId, "תמלול · כפול.docx", 1, 1, "", "", 100],
  ["job4", "", "provider-charge", studentId, "תמלול · כפול.docx", 2, 1, "", "", 200],
];
box.kdQuotaMaster_ = () => ({ getSheetByName: name => name === "חיובי ספק לפי עבודה" ? {
  getLastRow: () => 5,
  getRange: row => row === 1 ? { getDisplayValue: () => "תווים" } : { getValues: () => reportRows },
} : null });
box.Drive = { Files: { list: () => ({ files: [{ id: "hi", description: "kitvei-hi-sichosi:msg1:0\ncharacters:5000" }] }) } };
const fileCounts = box.kdTranscriptionFileCounts_({ token: "secret", studentId, folderId: "test-folder123", files: [
  { id: "regular", name: "מסמך א - תמלול ראשוני.docx" }, { id: "duplicate", name: "כפול.docx" },
  { id: "hi", name: "מסמך א.docx" }, { id: "missing", name: "חסר.docx" },
] });
assert.deepEqual(JSON.parse(JSON.stringify(fileCounts.counts)), [
  { id: "regular", count: 2048, source: "activity" },
  { id: "hi", count: 5000, source: "hi-sichosi" },
]);

const scan = { row: 2, at: new Date(first).toISOString(), studentId: "012345678", name: "עבודה", proofread: false };
const charge = { id: "provider:example:1", credits: 15840, timestamp: new Date(first + 120000).toISOString(),
  month: "5787-04", studentId: scan.studentId, action: "תמלול", file: "012345678.pdf" };
const matches = (s, c) => box.kdUniqueScanChargeMatches_(s, c);
assert.equal(matches([scan], [charge]).length, 1);
assert.equal(matches([scan, { ...scan, row: 3 }], [charge]).length, 0);
assert.equal(matches([scan], [charge, { ...charge, id: "another" }]).length, 0);
assert.equal(matches([scan], [{ ...charge, timestamp: new Date(first + 180001).toISOString() }]).length, 0);
assert.equal(matches([scan], [{ ...charge, file: "someone-else.pdf" }]).length, 0);
assert.equal(matches([scan], [{ ...charge, studentId: "012345679" }]).length, 0);
assert.equal(matches([scan], [{ ...charge, action: "סריקת הגהה" }]).length, 0);
const data = [["sent-example", scan.at, "sent", scan.studentId, "סריקה לתמלול", "", "", "מדומה", scan.name, "", "", ""],
  ["sent-free", scan.at, "hi-sichosi-sent", scan.studentId, "סריקה להיא שיחתי · ללא חיוב", "", "", "מדומה", scan.name, "", "", ""]];
const columns = ["שם המסמך שנשלח", "מזהה חיוב תמלול", "תאריך ושעת תמלול", "חודש חיוב תמלול"];
const journal = {
  getLastRow: () => data.length + 1,
  getLastColumn: () => 12,
  getRange(row, col) { return { getDisplayValues: () => [columns], getValues: () => data,
    setValues: ([values]) => { data[row - 2].splice(col - 1, values.length, ...values); } }; },
};
assert.equal(box.kdReconcileScanCharges_(journal, [charge]), 1);
assert.equal(data[0][5], 15.84);
assert.equal(data[0][6], 10.56);
assert.equal(data[0][10], charge.timestamp);
assert.equal(data[1][5], "");
assert.equal(box.kdReconcileScanCharges_(journal, [charge]), 0);
console.log("Hi Sichosi sender, ID, timing, extension and shutdown, plus unambiguous and idempotent journal reconciliation passed.");
