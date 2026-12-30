/**
 * סריקת מיילים ושמירת קובצי Word לפי 9 ספרות (ת.ז) בשם הקובץ,
 * וחילוץ השם מהמייל וכתיבה לשורה חדשה ב-Google Sheets.
 * 
 * לוגיקת המערכת (מציאת ת.ז מהקובץ -> חילוץ שם מהמייל -> שמירה וכתיבה לשיטס):
 * 1. סריקת מיילים עם קבצים מצורפים שטרם עובדו.
 * 2. סינון קובצי Word בלבד (.doc, .docx, .docm).
 * 3. איתור 9 ספרות ברצף בשם קובץ ה-Word המצורף (מספר הזהות).
 * 4. חילוץ שם האדם מגוף/נושא המייל (מתבנית "בתיקייה של ...").
 * 5. שמירת קובץ ה-Word בתיקייה ב-Google Drive הקרויה לפי 9 הספרות.
 * 6. כתיבה לשורה חדשה ב-Google Sheets:
 *    - עמודה A: שם פרטי
 *    - עמודה B: שם משפחה
 *    - עמודה C: מספר זהות (9 ספרות)
 * 7. סימון תוויות ב-Gmail:
 *    - "מעובד" - קובץ ה-Word נשמר ונרשם בשיטס.
 *    - "ללא קובץ וורד" - במייל אין קובצי Word כלל (מדלג להבא).
 *    - "ללא ת.ז בשם הקובץ" - יש קובץ Word אך לא נמצאו 9 ספרות בשמו (מדלג להבא).
 */

// ==================== הגדרות ====================

const PARENT_FOLDER_ID = '1CXFm0VyVtSZIqONXJYMmIu0hJyxUqj2B';
const GMAIL_SEARCH_QUERY = 'has:attachment';
const LABEL_PROCESSED = 'מעובד';
const LABEL_NO_WORD = 'ללא קובץ וורד';
const LABEL_NO_ID = 'ללא ת.ז בשם הקובץ';
const SHEET_NAME = ''; // ריק = הגיליון הפעיל הראשון בקובץ
const SEARCH_PAGE_SIZE = 100;


// ==================== קובץ Sheets מאוחד עבור ToraDelia ====================
const TORADELIA_MASTER_SHEET_PROPERTY = 'TORADELIA_MASTER_SPREADSHEET_ID';
const TORADELIA_HANDWRITING_MAPPING_TAB = 'מיפוי תמלול כתב יד';
const TORADELIA_CODES_TAB = 'קודים אישיים';

/**
 * הרצה חד-פעמית. יוצר / משלים באותו קובץ שתי לשוניות:
 * מיפוי תמלול כתב יד (תעודת זהות -> שם מלא) וקודים אישיים.
 * תהליך Gmail כותב זיהויים חדשים ישירות ללשונית המיפוי.
 */
function setupCombinedToraDeliaSpreadsheet() {
  const properties = PropertiesService.getScriptProperties();
  const existingId = properties.getProperty(TORADELIA_MASTER_SHEET_PROPERTY);

  // Prevent accidental creation of multiple master workbooks on repeated runs.
  if (existingId) {
    const existingBook = SpreadsheetApp.openById(existingId);
    getOrCreateHandwritingMappingTab_(existingBook);
    const result = {
      spreadsheetId: existingId,
      url: existingBook.getUrl(),
      handwritingMappingTab: TORADELIA_HANDWRITING_MAPPING_TAB,
      codesTab: TORADELIA_CODES_TAB,
      alreadyConfigured: true
    };
    Logger.log('הקובץ המאוחד כבר קיים; לא נוצר קובץ נוסף.');
    Logger.log('לשונית מיפוי כתב היד נבדקה ונוצרה אם היה צורך.');
    Logger.log('קישור לקובץ: ' + result.url);
    Logger.log('מזהה הקובץ: ' + result.spreadsheetId);
    return result;
  }

  // Create one workbook with a handwriting ID/name mapping tab and a codes tab.
  const newBook = SpreadsheetApp.create('ToraDelia - מיפוי כתב יד וקודים אישיים');

  const handwritingTab = newBook.getSheets()[0];
  handwritingTab.setName(TORADELIA_HANDWRITING_MAPPING_TAB);
  handwritingTab.getRange(1, 1, 1, 2).setValues([[
    'תעודת זהות', 'שם מלא'
  ]]);
  handwritingTab.getRange(1, 1, 1, 2).setFontWeight('bold');
  handwritingTab.setFrozenRows(1);
  handwritingTab.getRange('A:A').setNumberFormat('@');
  handwritingTab.autoResizeColumns(1, 2);

  const codesTab = newBook.insertSheet(TORADELIA_CODES_TAB);
  codesTab.getRange(1, 1, 1, 3).setValues([[
    'שם', 'קוד מוסד', 'סיסמת מרכזייה'
  ]]);
  codesTab.getRange(1, 1, 1, 3).setFontWeight('bold');
  codesTab.setFrozenRows(1);
  codesTab.autoResizeColumns(1, 3);

  // Gmail processing and ToraDelia handwriting lookup use this workbook.
  properties.setProperty(TORADELIA_MASTER_SHEET_PROPERTY, newBook.getId());

  const result = {
    spreadsheetId: newBook.getId(),
    url: newBook.getUrl(),
    handwritingMappingTab: TORADELIA_HANDWRITING_MAPPING_TAB,
    codesTab: TORADELIA_CODES_TAB
  };
  Logger.log('נוצר קובץ Sheets מאוחד חדש.');
  Logger.log('פתח את הקובץ: ' + result.url);
  Logger.log('מזהה הקובץ: ' + result.spreadsheetId);
  Logger.log('הקובץ מכיל את לשוניות מיפוי תמלול כתב יד וקודים אישיים.');
  return result;
}
function getOrCreateHandwritingMappingTab_(spreadsheet) {
  let sheet = spreadsheet.getSheetByName(TORADELIA_HANDWRITING_MAPPING_TAB);
  if (!sheet) sheet = spreadsheet.insertSheet(TORADELIA_HANDWRITING_MAPPING_TAB);

  const headers = sheet.getRange(1, 1, 1, 2).getDisplayValues()[0]
    .map(function(value) { return String(value || '').trim(); });
  if (!headers[0] && !headers[1]) {
    sheet.getRange(1, 1, 1, 2).setValues([['תעודת זהות', 'שם מלא']]);
  } else if (headers[0] !== 'תעודת זהות' || headers[1] !== 'שם מלא') {
    throw new Error('לשונית "' + TORADELIA_HANDWRITING_MAPPING_TAB +
      '" קיימת אך הכותרות אינן תואמות. נדרשות הכותרות: תעודת זהות | שם מלא.');
  }

  sheet.getRange('A:A').setNumberFormat('@');
  sheet.getRange(1, 1, 1, 2).setFontWeight('bold');
  sheet.setFrozenRows(1);
  sheet.autoResizeColumns(1, 2);
  return sheet;
}

function getCombinedToraDeliaSpreadsheet_() {
  const id = PropertiesService.getScriptProperties().getProperty(TORADELIA_MASTER_SHEET_PROPERTY);
  if (id) return SpreadsheetApp.openById(id);
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;
  throw new Error('קובץ Sheets המאוחד לא הוגדר. יש להריץ setupCombinedToraDeliaSpreadsheet פעם אחת.');
}

function td_extractSpreadsheetId_(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const match = raw.match(/spreadsheets\/d\/([A-Za-z0-9_-]{10,})/);
  return match ? match[1] : raw;
}

function td_normalizeHeader_(value) {
  return String(value || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

function td_findSourceTab_(book, purpose) {
  const tabs = book.getSheets();
  for (let t = 0; t < tabs.length; t++) {
    const values = tabs[t].getDataRange().getDisplayValues();
    for (let r = 0; r < Math.min(12, values.length); r++) {
      const headers = (values[r] || []).map(td_normalizeHeader_);
      const has = function(candidates) {
        return headers.findIndex(function(header) {
          return candidates.some(function(candidate) { return header === candidate || header.indexOf(candidate) !== -1; });
        });
      };
      if (purpose === 'registration' && has(['שםפרטי', 'firstname', 'givenname']) >= 0 &&
          has(['שםמשפחה', 'lastname', 'surname']) >= 0 &&
          has(['תעודתזהות', 'מספרזהות', 'מספרתעודתזהות', 'תז', 'idnumber', 'studentid']) >= 0) return tabs[t];
      if (purpose === 'codes' && has(['שם', 'שםמלא', 'שםהתלמיד', 'studentname', 'fullname']) >= 0 &&
          has(['קודמוסד', 'institutioncode']) >= 0 &&
          has(['סיסמתמרכז', 'phonepassword']) >= 0) return tabs[t];
    }
  }
  return null;
}

function td_copyRegistrationRows_(sourceSheet, destinationSheet) {
  const values = sourceSheet.getDataRange().getDisplayValues();
  let headerRow = -1;
  let columns = null;
  for (let r = 0; r < Math.min(12, values.length); r++) {
    const headers = (values[r] || []).map(td_normalizeHeader_);
    const find = function(candidates) { return headers.findIndex(function(h) { return candidates.some(function(c) { return h === c || h.indexOf(c) !== -1; }); }); };
    const first = find(['שםפרטי', 'firstname', 'givenname']);
    const last = find(['שםמשפחה', 'lastname', 'surname']);
    const id = find(['תעודתזהות', 'מספרזהות', 'מספרתעודתזהות', 'תז', 'idnumber', 'studentid']);
    if (first >= 0 && last >= 0 && id >= 0) {
      headerRow = r;
      columns = { first: first, last: last, id: id, vaad: find(['ועד', 'מספרועד']), date: find(['תאריךרישום', 'תאריך']) };
      break;
    }
  }
  if (headerRow < 0 || !columns) throw new Error('כותרות מקור הרישום השתנו במהלך הייבוא.');
  const seen = {};
  const output = [];
  for (let r = headerRow + 1; r < values.length; r++) {
    const row = values[r] || [];
    const firstName = String(row[columns.first] || '').trim();
    const lastName = String(row[columns.last] || '').trim();
    let id = String(row[columns.id] || '').replace(/\D/g, '');
    if (id.length > 0 && id.length < 9) id = id.padStart(9, '0');
    if (!/^\d{9}$/.test(id) || !firstName || !lastName || seen[id]) continue;
    seen[id] = true;
    output.push([firstName, lastName, id, columns.vaad >= 0 ? row[columns.vaad] || '' : '', columns.date >= 0 ? row[columns.date] || '' : '']);
  }
  if (output.length) {
    destinationSheet.getRange(2, 1, output.length, 5).setValues(output);
    destinationSheet.getRange(2, 3, output.length, 1).setNumberFormat('@');
  }
  destinationSheet.autoResizeColumns(1, 5);
  return output.length;
}

// ==================== הפונקציה הראשית ====================

function processEmails() {
  const lock = LockService.getScriptLock();

  if (!lock.tryLock(1000)) {
    Logger.log('הרצה אחרת כבר פועלת.');
    return;
  }

  try {
    const parentFolder = DriveApp.getFolderById(PARENT_FOLDER_ID);
    const labelProcessed = getOrCreateLabel(LABEL_PROCESSED);
    const labelNoWord = getOrCreateLabel(LABEL_NO_WORD);
    const labelNoId = getOrCreateLabel(LABEL_NO_ID);

    // חיפוש מיילים עם קבצים מצורפים, ללא התוויות שכבר טופלו
    const query = GMAIL_SEARCH_QUERY + 
      ' -label:"' + LABEL_PROCESSED + '"' +
      ' -label:"' + LABEL_NO_WORD + '"' +
      ' -label:"' + LABEL_NO_ID + '"';

    const threads = getAllThreads(query);

    Logger.log('שאילתת Gmail: ' + query);
    Logger.log('נמצאו ' + threads.length + ' שיחות לבדיקה.');

    let processedThreads = 0;
    let noWordThreads = 0;
    let noIdThreads = 0;
    let savedFiles = 0;
    let skippedNonWordFiles = 0;

    for (let t = 0; t < threads.length; t++) {
      const thread = threads[t];
      const messages = thread.getMessages();

      let threadHasAttachments = false;
      let threadHasWordAttachments = false;
      let filesSavedInThread = 0;
      let wordFilesMissingId = 0;

      for (let m = 0; m < messages.length; m++) {
        const message = messages[m];

        // הודעות חוזרות ממודלי התמלול מטופלות בפונקציה נפרדת,
        // כדי שלא ייכנסו בטעות למסלול שמירת קובצי Word.
        if (isTranscriptionModelSender(message.getFrom())) {
          continue;
        }

        let attachments;

        try {
          attachments = message.getAttachments({
            includeInlineImages: false,
            includeAttachments: true
          });
        } catch (error) {
          Logger.log(
            'שגיאה בקריאת קבצים במייל "' +
            message.getSubject() + '": ' + error.message
          );
          continue;
        }

        if (!attachments || attachments.length === 0) {
          continue;
        }

        threadHasAttachments = true;

        // משאירים רק קובצי Word
        const wordAttachments = attachments.filter(function (attachment) {
          return isWordAttachment(attachment);
        });

        skippedNonWordFiles += attachments.length - wordAttachments.length;

        if (wordAttachments.length === 0) {
          continue;
        }

        threadHasWordAttachments = true;

        for (let a = 0; a < wordAttachments.length; a++) {
          const wordFile = wordAttachments[a];
          const fileName = wordFile.getName() || '';

          // 1. חיפוש 9 ספרות ברצף בשם קובץ ה-Word המצורף
          const id = extractIdFromFileName(fileName);

          if (!id) {
            Logger.log('קובץ Word ללא 9 ספרות ברצף בשמו: "' + fileName + '"');
            wordFilesMissingId++;
            continue;
          }

          Logger.log('נמצא מספר זהות (9 ספרות) בשם הקובץ: ' + id);

          try {
            // שמירת הקובץ בתיקייה בדרייב לפי 9 הספרות
            const destinationFolder = getOrCreateFolder(parentFolder, id);
            const created = saveAttachment(destinationFolder, wordFile);

            if (created) {
              savedFiles++;
              filesSavedInThread++;
            }

          } catch (err) {
            Logger.log('שגיאה בטיפול בקובץ "' + fileName + '": ' + err.message);
          }
        }
      }

      // סימון תוויות ב-Gmail לפי תוצאות השיחה:
      if (threadHasAttachments && !threadHasWordAttachments) {
        // בשיחה היו קבצים אך אף אחד מהם אינו Word
        thread.addLabel(labelNoWord);
        noWordThreads++;
        Logger.log('השיחה סומנה "ללא קובץ וורד" ותדולג בריצות הבאות.');

      } else if (threadHasWordAttachments && filesSavedInThread > 0 && wordFilesMissingId === 0) {
        // כל קובצי ה-Word זוהו ונשמרו בהצלחה
        thread.addLabel(labelProcessed);
        processedThreads++;
        Logger.log('השיחה סומנה "מעובד". נשמרו ' + filesSavedInThread + ' קבצים.');

      } else if (threadHasWordAttachments && filesSavedInThread > 0 && wordFilesMissingId > 0) {
        // חלק נשמרו וחלק היו ללא 9 ספרות
        thread.addLabel(labelProcessed);
        processedThreads++;
        Logger.log('השיחה סומנה "מעובד" (נשמרו ' + filesSavedInThread + ' קבצים, ' + wordFilesMissingId + ' ללא 9 ספרות).');

      } else if (threadHasWordAttachments && wordFilesMissingId > 0 && filesSavedInThread === 0) {
        // יש קובצי Word אך באף אחד מהם אין 9 ספרות בשם
        thread.addLabel(labelNoId);
        noIdThreads++;
        Logger.log('השיחה סומנה "ללא ת.ז בשם הקובץ" ותדולג בריצות הבאות.');
      }
    }

    Logger.log('========== סיכום הריצה ==========');
    Logger.log('שיחות שסומנו כמעובדות: ' + processedThreads);
    Logger.log('שיחות ללא קובץ Word: ' + noWordThreads);
    Logger.log('שיחות עם קובץ ללא 9 ספרות: ' + noIdThreads);
    Logger.log('קובצי Word שנשמרו בדרייב: ' + savedFiles);
    Logger.log('קבצים שאינם Word ודולגו: ' + skippedNonWordFiles);

  } finally {
    lock.releaseLock();
  }
}


// ==================== חילוץ 9 ספרות משם הקובץ ====================

function extractIdFromFileName(fileName) {
  if (!fileName) {
    return null;
  }

  // חיפוש 9 ספרות ברצף
  const match = String(fileName).match(/\d{9}/);
  return match ? match[0] : null;
}


// ==================== סינון קובצי Word ====================

function isWordAttachment(attachment) {
  const fileName = String(
    attachment.getName() || ''
  ).trim();

  // אם יש סיומת, היא חייבת להיות DOC, DOCX או DOCM
  const extension = fileName.match(/\.([^.]+)$/);

  if (extension) {
    return /\.(doc|docx|docm)$/i.test(fileName);
  }

  // כשאין סיומת, בודקים את סוג ה-MIME
  const mimeType = String(
    attachment.getContentType() || ''
  ).toLowerCase().split(';')[0].trim();

  const allowedMimeTypes = [
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-word.document.macroenabled.12'
  ];

  return allowedMimeTypes.indexOf(mimeType) !== -1;
}


// ==================== תיקיות וקבצים בדרייב ====================

function getOrCreateFolder(parentFolder, folderName) {
  const folders = parentFolder.getFoldersByName(folderName);

  return folders.hasNext()
    ? folders.next()
    : parentFolder.createFolder(folderName);
}


function saveAttachment(folder, attachment) {
  const fileName = attachment.getName() || 'מסמך Word';

  if (!isWordAttachment(attachment)) {
    Logger.log('דילוג על קובץ שאינו Word: ' + fileName);
    return false;
  }

  const existingFiles = folder.getFilesByName(fileName);

  if (existingFiles.hasNext()) {
    Logger.log(
      'הקובץ כבר קיים בתיקייה ולא ייווצר עותק כפול: ' + fileName
    );
    return false;
  }

  folder.createFile(attachment.copyBlob()).setName(fileName);

  Logger.log(
    'נשמר קובץ Word: "' + fileName +
    '" בתיקייה ' + folder.getName()
  );

  return true;
}


// ==================== Gmail ותוויות ====================

function getAllThreads(query) {
  const allThreads = [];
  let start = 0;

  while (true) {
    const page = GmailApp.search(
      query,
      start,
      SEARCH_PAGE_SIZE
    );

    if (page.length === 0) {
      break;
    }

    allThreads.push.apply(allThreads, page);
    start += page.length;

    if (page.length < SEARCH_PAGE_SIZE) {
      break;
    }
  }

  return allThreads;
}


function getOrCreateLabel(name) {
  return GmailApp.getUserLabelByName(name) ||
    GmailApp.createLabel(name);
}



// ============================================================================
// קליטת תוצאות תמלול של ToraDelia + API לעדכון מצב הבקשה בעמדה
// ============================================================================
//
// כתובות From של תשובות ארבעת המודלים מתקבלות מהשדות הייעודיים שלהן
// בהגדרות ToraDelia, ונשמרות ב-Script Properties אוטומטית.
// הן נפרדות מכתובת היעד היחידה שאליה נשלח כל מייל בקשה.
//
// פרסום כ-Web App:
// 1. Deploy > New deployment > Web app.
// 2. Execute as: Me.
// 3. Who has access: Anyone (נדרש כדי שהעמדה תוכל לבדוק סטטוס לפי UUID).
// 4. להעתיק את כתובת /exec למסך הגדרות התמלול ב-ToraDelia.
// 5. להריץ פעם אחת את installTranscriptionReplyTrigger ולאשר הרשאות.

const TRANSCRIPTION_CONFIG = {
  // כתובות המודלים נשמרות אוטומטית בכל בקשת תמלול מ-ToraDelia.

  LABEL_SAVED: 'תמלול חזר - נשמר',
  LABEL_NO_ID: 'תמלול חזר - ללא תעודת זהות בשם הקובץ',
  LABEL_UNSUPPORTED: 'תמלול חזר - קובץ לא נתמך',

  ALLOWED_RESULT_EXTENSIONS: ['doc', 'docx', 'docm', 'pdf', 'txt', 'rtf']
};

const TRANSCRIPTION_STATUS_PREFIX = 'TORADELIA_TRANSCRIPTION_';
const TRANSCRIPTION_REPLY_SENDERS_PROPERTY = 'TORADELIA_TRANSCRIPTION_REPLY_SENDERS';

/** שומר את ארבע כתובות המודלים שמתקבלות מ-ToraDelia. */
function saveTranscriptionReplySenders_(input) {
  if (!input || typeof input !== 'object') {
    throw new Error('התוכנה לא העבירה את הגדרות כתובות המודלים. יש לעדכן את ToraDelia לגרסה החדשה.');
  }

  const senders = {
    audioModel1: normalizeEmail_(input.audioModel1),
    audioModel2: normalizeEmail_(input.audioModel2),
    handwritingModel1: normalizeEmail_(input.handwritingModel1),
    handwritingModel2: normalizeEmail_(input.handwritingModel2)
  };

  // כתובות התמלול הקולי נדרשות. כתובות כתב היד הן אופציונליות,
  // משום שתמלולי כתב היד נשמרים כעת ישירות בתיקיות Google Drive.
  const requiredKeys = ['audioModel1', 'audioModel2'];
  const invalidRequired = requiredKeys.filter(function(key) {
    const address = senders[key];
    return !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) ||
      address.indexOf('@example.com') !== -1;
  });
  if (invalidRequired.length > 0) {
    throw new Error('יש להגדיר שתי כתובות שולח תקינות לתמלול הקולי. כתובות כתב היד אינן נדרשות יותר.');
  }

  PropertiesService.getScriptProperties().setProperty(
    TRANSCRIPTION_REPLY_SENDERS_PROPERTY,
    JSON.stringify(senders)
  );
  return senders;
}

/** קורא את כתובות המודלים שנשמרו אוטומטית מהתוכנה. */
function getTranscriptionReplySenderMap_() {
  const raw = PropertiesService.getScriptProperties()
    .getProperty(TRANSCRIPTION_REPLY_SENDERS_PROPERTY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return {
      audioModel1: normalizeEmail_(parsed.audioModel1),
      audioModel2: normalizeEmail_(parsed.audioModel2),
      handwritingModel1: normalizeEmail_(parsed.handwritingModel1),
      handwritingModel2: normalizeEmail_(parsed.handwritingModel2)
    };
  } catch (error) {
    Logger.log('הגדרות כתובות המודלים השמורות אינן תקינות.');
    return null;
  }
}


/**
 * סריקת תשובות משני מודלי התמלול.
 * שם קובץ התוצאה מנורמל לת.ז. + סיומת, ונשמר בתיקיית התלמיד בדרייב.
 * מזהה הבקשה מהנושא נשמר ב-Script Properties כדי שהעמדה תוכל לבדוק סטטוס ב-doGet.
 */
function processTranscriptionReplies() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) {
    Logger.log('קליטת תמלולים: הרצה אחרת כבר פועלת.');
    return;
  }

  try {
    // לפני בקשת התמלול הראשונה עדיין אין כתובות שמורות; הטריגר ימתין
    // במקום להיכשל בכל מחזור עד שהתוכנה תשלח את ההגדרות.
    if (!getTranscriptionReplySenderMap_()) {
      Logger.log('ממתין לסנכרון הראשון של כתובות המודלים מ-ToraDelia.');
      return;
    }
    validateTranscriptionConfig_();
    const senderQuery = getTranscriptionReplySenders_().map(function(sender) {
      return 'from:' + sender;
    });

    const labelSaved = getOrCreateLabel(TRANSCRIPTION_CONFIG.LABEL_SAVED);
    const labelNoId = getOrCreateLabel(TRANSCRIPTION_CONFIG.LABEL_NO_ID);
    const labelUnsupported = getOrCreateLabel(TRANSCRIPTION_CONFIG.LABEL_UNSUPPORTED);
    const query =
      'has:attachment {' + senderQuery.join(' ') + '}' +
      ' -label:"' + TRANSCRIPTION_CONFIG.LABEL_SAVED + '"' +
      ' -label:"' + TRANSCRIPTION_CONFIG.LABEL_NO_ID + '"' +
      ' -label:"' + TRANSCRIPTION_CONFIG.LABEL_UNSUPPORTED + '"';

    const threads = getAllThreads(query);
    const journalProperties = PropertiesService.getScriptProperties();
    const parentFolder = DriveApp.getFolderById(PARENT_FOLDER_ID);
    let saved = 0;
    let missingId = 0;
    let unsupported = 0;

    Logger.log('קליטת תמלולים: ' + threads.length + ' שיחות לבדיקה.');

    threads.forEach(function(thread) {
      let threadSaved = 0;
      let threadMissingId = 0;
      let threadUnsupported = 0;
      let foundModelMessage = false;
      const requestIds = {};
      const savedNamesByRequest = {};

      thread.getMessages().forEach(function(message) {
        const sender = extractEmailAddress_(message.getFrom());
        const modelType = getTranscriptionModelType_(sender);
        if (!modelType) return;

        foundModelMessage = true;
        const requestId = extractTranscriptionRequestId_(message);
        if (requestId) {
          requestIds[requestId] = true;
          savedNamesByRequest[requestId] = savedNamesByRequest[requestId] || [];
        }

        const attachments = message.getAttachments({
          includeInlineImages: false,
          includeAttachments: true
        }) || [];

        attachments.forEach(function(attachment, index) {
          const originalName = String(attachment.getName() || '').trim();
          const extensionMatch = originalName.match(/\.([^.]+)$/);
          const extension = extensionMatch ? extensionMatch[1].toLowerCase() : '';

          if (!extension ||
              TRANSCRIPTION_CONFIG.ALLOWED_RESULT_EXTENSIONS.indexOf(extension) === -1) {
            threadUnsupported++;
            unsupported++;
            Logger.log('תמלול: קובץ בפורמט לא נתמך (' + modelType + '): ' + originalName);
            return;
          }

          const studentId = extractIdFromFileName(originalName);
          if (!studentId) {
            threadMissingId++;
            missingId++;
            Logger.log('תמלול: לא נמצאו 9 ספרות בשם הקובץ: ' + originalName);
            return;
          }

          try {
            const requestedFolderId = extractDriveFolderIdFromMessage_(message);
            const destinationFolder = getTranscriptionDestinationFolder_(
              parentFolder,
              studentId,
              requestedFolderId
            );

            // שומרים את הסיומת המספרית, אם המודל החזיר מספר קבצים לאותו חשבון.
            const suffixMatch = originalName.match(/^\d{9}(-\d+)?\.[^.]+$/);
            const suffix = suffixMatch && suffixMatch[1] ? suffixMatch[1] : '';
            const targetName = studentId + suffix + '.' + extension;
            saveTranscriptionResult_(destinationFolder, attachment, targetName);
            kdQueueAccountEvent_(journalProperties, 'received-' + message.getId() + '-' + index, 'received', {
              studentId: studentId, detail: 'קובץ תמלול נשמר בתיקיית התלמיד'
            });

            if (requestId && savedNamesByRequest[requestId].indexOf(targetName) === -1) {
              savedNamesByRequest[requestId].push(targetName);
            }

            threadSaved++;
            saved++;
            Logger.log(
              'נשמר תמלול ' + modelType + ' עבור ת.ז ' + studentId +
              ' בתיקייה ' + destinationFolder.getName() + ' בשם ' + targetName
            );
          } catch (error) {
            Logger.log(
              'שגיאה בשמירת תוצאת תמלול "' + originalName + '": ' +
              (error && error.message ? error.message : error)
            );
            throw error;
          }
        });
      });

      // גם אם Gmail החזיר הודעה חוזרת בלי קובץ תקין, מעדכנים את העמדה בכישלון.
      Object.keys(requestIds).forEach(function(requestId) {
        const names = savedNamesByRequest[requestId] || [];
        if (names.length > 0 && threadMissingId === 0 && threadUnsupported === 0) {
          saveTranscriptionReplyStatus_(requestId, {
            status: 'completed',
            savedFileNames: names
          });
        } else {
          saveTranscriptionReplyStatus_(requestId, {
            status: 'failed',
            savedFileNames: names,
            error: threadMissingId > 0
              ? 'בקובץ התוצאה לא נמצאה תעודת זהות בת 9 ספרות בשם הקובץ.'
              : 'לא התקבל קובץ תוצאה בפורמט נתמך.'
          });
        }
      });

      if (!foundModelMessage) return;
      if (threadSaved > 0 && threadMissingId === 0 && threadUnsupported === 0) {
        thread.addLabel(labelSaved);
      } else if (threadMissingId > 0) {
        thread.addLabel(labelNoId);
      } else if (threadUnsupported > 0 || threadSaved === 0) {
        thread.addLabel(labelUnsupported);
      }
    });

    Logger.log('========== סיכום קליטת תמלולים ==========');
    Logger.log('קבצים שנשמרו או כבר קיימים: ' + saved);
    Logger.log('קבצים ללא ת.ז בשם: ' + missingId);
    Logger.log('קבצים בפורמט לא נתמך: ' + unsupported);
  } finally {
    lock.releaseLock();
  }
}


/**
 * doPost receives audio / handwriting files from the kiosk and sends the email
 * from the Google account that owns this Apps Script project.
 */
/**
 * נקודת כניסה משולבת:
 * - JSON action=send: מקבלת קבצים מ-ToraDelia ושולחת אותם במייל למודל.
 * - action=emails/transcriptions/all/ping: תאימות לממשק ה-Web App הישן.
 */
function doPost(e) {
  if (e?.parameter?.action === 'monthly-report-send' &&
      /^application\/x-www-form-urlencoded(?:;|$)/i.test(e.postData?.type || '')) {
    return kdMonthlyReportNowPage_(e.parameter, true);
  }
  if (e?.parameter?.action === 'nedarim-payment-confirm' &&
      /^application\/x-www-form-urlencoded(?:;|$)/i.test(e.postData?.type || '')) {
    return kdNedarimPaymentPage_(e.parameter, true);
  }
  if (e?.parameter?.action === 'quota-overage-block-save' &&
      /^application\/x-www-form-urlencoded(?:;|$)/i.test(e.postData?.type || '')) {
    return kdScanOverageBlockPage_(e.parameter, true);
  }
  if (e?.parameter?.action === 'quota-edit-save' &&
      /^application\/x-www-form-urlencoded(?:;|$)/i.test(e.postData?.type || '')) {
    return kdQuotaEditPage_(e.parameter, true);
  }
  const raw = e && e.postData && e.postData.contents
    ? String(e.postData.contents)
    : '';
  let body = null;

  if (raw) {
    try {
      body = JSON.parse(raw);
    } catch (error) {
      return transcriptionJsonOutput_({ ok: false, error: 'בקשת JSON לא תקינה.' });
    }
  }

  if (body && ['stations-heartbeat', 'stations-status', 'stations-verify', 'stations-publish', 'stations-rename', 'stations-delete'].includes(body.action)) {
    return kdStationManagement_(body);
  }
  if (body && ['quota-config', 'quota-save', 'quota-sync', 'quota-student', 'quota-search', 'quota-set-student', 'quota-save-recipients',
      'quota-alerts', 'quota-link-student', 'quota-reset-credits', 'quota-accounts-journal',
      'quota-payment-alerts', 'quota-review-payment', 'quota-read-alert', 'quota-assign-nedarim', 'quota-approve-nedarim', 'quota-set-nedarim-mode', 'quota-nedarim-mode'].includes(body.action)) {
    return kdQuotaAction_(body);
  }
  if (body && ['feedback-submit', 'feedback-replies', 'feedback-seen', 'feedback-list', 'feedback-count', 'feedback-answer', 'feedback-admin-seen', 'feedback-admin-bulk', 'feedback-send-notice'].includes(body.action)) {
    return kdStudentFeedback_(body);
  }
  if (body && ['student-files-mail-status', 'student-files-mail-save', 'student-files-mail-send'].includes(body.action)) {
    return kdStudentFilesMail_(body);
  }
  if (body && body.action === 'scan-check') {
    return isAuthorizedTranscriptionToken_(body.token)
      ? transcriptionJsonOutput_({ ok: true, localScanSubmission: true })
      : transcriptionJsonOutput_({ ok: false, code: 'invalid-token', error: 'מפתח החיבור אינו תקין.' });
  }
  if (body?.action === 'monthly-report-visit' && typeof kdRecordMonthlyReportVisit_ === 'function') {
    return kdRecordMonthlyReportVisit_(body);
  }
  if (body?.action === 'transcription-file-counts') return kdTranscriptionFileCounts_(body);
  if (body?.action === 'hi-sichosi-config') return configureHiSichosiMail_(body);
  if (body?.action === 'hi-sichosi-scan-submit') return handleTranscriptionSend_(body, false, true);
  if (body && body.action === 'scan-submit') {
    return handleTranscriptionSend_(body, true);
  }
  if (body && String(body.action || '').toLowerCase() === 'send') {
    return handleTranscriptionSend_(body);
  }
  if (body && String(body.action || '').toLowerCase() === 'scan-incoming') {
    return handleIncomingHandwritingScan_(body);
  }
  if (body && String(body.action || '').toLowerCase() === 'scan-upload') {
    return handleDirectScannerUpload_(body);
  }

  const legacyAction = body && body.action
    ? body.action
    : (e && e.parameter && e.parameter.action ? e.parameter.action : 'emails');
  return handleLegacyWebAppAction_(legacyAction);
}

/**
 * מסלול מבודד לקליטת סריקה חדשה מהסורק.
 * אינו משנה את processEmails או את קליטת התמלולים הקוליים.
 * הבקשה חייבת לכלול token תקף ו-folderId של תיקיית התלמיד.
 */
function handleIncomingHandwritingScan_(body) {
  if (!isAuthorizedTranscriptionToken_(body.token)) {
    return transcriptionJsonOutput_({ ok: false, error: 'מפתח החיבור אינו תקין.' });
  }

  const requestId = String(body.requestId || '').trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(requestId)) {
    return transcriptionJsonOutput_({ ok: false, error: 'מזהה בקשה לא תקין.' });
  }

  const folderId = String(body.folderId || '').trim();
  if (!/^[A-Za-z0-9_-]{10,200}$/.test(folderId)) {
    return transcriptionJsonOutput_({ ok: false, error: 'תיקיית התלמיד לא נבחרה או שמזהה התיקייה אינו תקין.' });
  }

  const props = PropertiesService.getScriptProperties();
  const requestKey = 'TORADELIA_INCOMING_SCAN_' + requestId;
  const prior = props.getProperty(requestKey);
  if (prior) {
    try {
      const saved = JSON.parse(prior);
      return transcriptionJsonOutput_({ ok: true, duplicate: true, requestId: requestId, files: saved.files || [] });
    } catch (ignored) {
      return transcriptionJsonOutput_({ ok: false, error: 'נמצאה בקשה קודמת שמצבה אינו תקין. פנה למנהל המערכת.' });
    }
  }

  const lock = LockService.getUserLock();
  if (!lock.tryLock(15000)) {
    return transcriptionJsonOutput_({ ok: false, error: 'סריקה אחרת נמצאת בתהליך. נסה שוב בעוד מספר שניות.' });
  }

  try {
    // Re-check idempotency after acquiring the lock. Two simultaneous requests
    // may both pass the optimistic check above; only the first may process mail.
    const lockedPrior = props.getProperty(requestKey);
    if (lockedPrior) {
      try {
        const saved = JSON.parse(lockedPrior);
        return transcriptionJsonOutput_({ ok: true, duplicate: true, requestId: requestId, files: saved.files || [], folderId: saved.folderId || '' });
      } catch (ignored) {
        return transcriptionJsonOutput_({ ok: false, error: 'נמצאה בקשה קודמת שמצבה אינו תקין. פנה למנהל המערכת.' });
      }
    }

    const studentFolder = DriveApp.getFolderById(folderId);
    const sortFolder = getOrCreateFolder(studentFolder, 'מיון');
    const labelName = 'סריקת סורק - נשמרה';
    const processedLabel = getOrCreateLabel(labelName);
    const query = 'from:technoel@scans.co.il has:attachment -label:"' + labelName + '"';
    const threads = GmailApp.search(query, 0, 10);
    let newestMessage = null;
    threads.forEach(function(thread) {
      thread.getMessages().forEach(function(message) {
        if (extractEmailAddress_(message.getFrom()) !== 'technoel@scans.co.il') return;
        if (!message.getAttachments().length) return;
        if (!newestMessage || message.getDate().getTime() > newestMessage.getDate().getTime()) {
          newestMessage = message;
        }
      });
    });

    if (!newestMessage) {
      return transcriptionJsonOutput_({ ok: true, requestId: requestId, files: [], message: 'לא נמצאה סריקה חדשה מהסורק.' });
    }

    const allowed = /\.(pdf|png|jpe?g|tiff?)$/i;
    const files = [];
    newestMessage.getAttachments({ includeInlineImages: false }).forEach(function(attachment, index) {
      const originalName = String(attachment.getName() || '').trim();
      if (!allowed.test(originalName)) return;
      const safeName = originalName.replace(/[\\/:*?"<>|]/g, '_').slice(0, 150) || ('סריקה-' + (index + 1) + '.pdf');
      const duplicate = sortFolder.getFilesByName(safeName);
      if (duplicate.hasNext()) return;
      const savedFile = sortFolder.createFile(attachment.copyBlob().setName(safeName));
      files.push({ id: savedFile.getId(), name: savedFile.getName(), mimeType: savedFile.getMimeType(), size: savedFile.getSize() });
    });

    if (!files.length) {
      return transcriptionJsonOutput_({ ok: false, requestId: requestId, error: 'נמצאה הודעה מהסורק, אך אין בה קובץ PDF או תמונה נתמכים.' });
    }

    newestMessage.getThread().addLabel(processedLabel);
    const record = { files: files, messageDate: newestMessage.getDate().toISOString(), folderId: sortFolder.getId() };
    props.setProperty(requestKey, JSON.stringify(record));
    return transcriptionJsonOutput_({ ok: true, requestId: requestId, files: files, folderId: sortFolder.getId() });
  } catch (error) {
    Logger.log('קליטת סריקה מהסורק נכשלה: ' + (error && error.message ? error.message : String(error)));
    return transcriptionJsonOutput_({ ok: false, requestId: requestId, error: error && error.message ? String(error.message).slice(0, 400) : 'שגיאה בקליטת הסריקה.' });
  } finally {
    lock.releaseLock();
  }
}


function saveApprovedScan_(folderId, requestId, title, purpose, pdf) {
  const studentFolder = DriveApp.getFolderById(folderId);
  const folder = purpose === 'proofread' ? getOrCreateFolder(studentFolder, 'סריקות להגהה') : studentFolder;
  const titleSuffix = purpose === 'proofread' ? ' - סריקת הגהה.pdf' : ' - סריקה.pdf';
  const name = title.trim() + titleSuffix;
  const marker = 'Kinyan Daat scan ' + requestId;
  const named = folder.getFilesByName(name);
  while (named.hasNext()) {
    const file = named.next();
    if (file.getDescription() === marker) return file.getId();
  }
  // Use a unique temporary name so a retry can recover even if Drive failed
  // between creating the file and setting its final name.
  const temporaryName = 'kinyan-daat-' + requestId + '.pdf';
  const temporary = folder.getFilesByName(temporaryName);
  const file = temporary.hasNext() ? temporary.next() : folder.createFile(pdf.copyBlob().setName(temporaryName));
  file.setDescription(marker);
  file.setName(name);
  return file.getId();
}


const TORADELIA_LAST_SCAN_DIAGNOSTIC = 'TORADELIA_LAST_SCAN_SEND_DIAGNOSTIC';

function showLastScanMailDiagnostic() {
  const result = CacheService.getScriptCache().get(TORADELIA_LAST_SCAN_DIAGNOSTIC);
  Logger.log(result || 'אין אבחון של שליחת סריקה מהדקות האחרונות. יש לשלוח סריקה פעם אחת דרך העמדה ואז להריץ שוב את הבדיקה.');
}


function handleTranscriptionSend_(body, archiveScan, hiSichosi = false) {
  const requestId = String(body.requestId || '').trim().toLowerCase();
  const validRequestId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(requestId);
  const logId = validRequestId ? requestId : 'invalid';
  let stage = 'authorization';
  let gmailAccepted = false;
  let traceScan = false;
  function trace(status, error) {
    if (!traceScan) return;
    try {
      CacheService.getScriptCache().put(TORADELIA_LAST_SCAN_DIAGNOSTIC, JSON.stringify({
        requestId: logId,
        timestamp: new Date().toISOString(),
        stage: stage,
        status: status,
        error: error || undefined
      }), 1800);
    } catch (ignored) {
      // Diagnostics must not interrupt submission if the cache is unavailable.
    }
  }
  function failure(message, scanOverageMonth) {
    const error = String(message).slice(0, 500);
    const safeError = error
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[EMAIL]')
      .replace(/\b\d{9,12}\b/g, '[ID]');
    Logger.log('ToraDelia submit failed: request=' + logId + ', stage=' + stage + ', error=' + safeError);
    trace('failed', safeError);
    return transcriptionJsonOutput_({ ok: false, requestId: validRequestId ? requestId : undefined, error: error, scanOverageMonth: scanOverageMonth });
  }
  if (!isAuthorizedTranscriptionToken_(body.token)) return failure('מפתח החיבור אינו תקין.');
  traceScan = archiveScan || (body.kind === 'handwriting' && (body.purpose === 'initial' || body.purpose === 'proofread'));

  // Use a user-level lock for outgoing submissions. Background Gmail/Drive
  // processors use the script lock, so their scheduled work cannot block sending.
  // The user lock still serializes simultaneous send requests from this Web App.
  stage = 'send-lock';
  trace('received');
  const lock = LockService.getUserLock();
  if (!lock.tryLock(15000)) return failure('בקשת תמלול אחרת עדיין נשלחת. המתן כמה שניות ונסה שוב.');

  try {
    stage = 'validation';
    const studentId = String(body.studentId || '').replace(/\D/g, '');
    const kind = String(body.kind || '');
    const model = String(body.model || '');
    const recipient = normalizeRecipientEmail_(body.recipient);
    const folderId = String(body.folderId || '').slice(0, 200);
    const folderName = String(body.folderName || studentId).slice(0, 160);
    // Keep scan details for submission history. The handwriting provider posts results to Drive.
    const purpose = body.purpose === 'initial' || body.purpose === 'proofread'
      ? body.purpose : '';
    const targetFileId = String(body.targetFileId || '').slice(0, 200);
    const targetFileName = String(body.targetFileName || '').slice(0, 160);
    const attachmentsInput = Array.isArray(body.attachments) ? body.attachments : [];
    const scanTitle = kind === 'handwriting' && purpose && attachmentsInput.length === 1
      ? targetFileName.replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g, ' ').trim().replace(/\.pdf$/i, '').trim()
      : '';

    if (!validRequestId) {
      return failure('מזהה בקשה לא תקין.');
    }
    if (!/^\d{9}$/.test(studentId)) {
      return failure('מספר תעודת הזהות אינו תקין.');
    }
    if (kind !== 'audio' && kind !== 'handwriting') {
      return failure('סוג התמלול אינו תקין.');
    }
    if (model !== 'model1' && model !== 'model2') {
      return failure('המודל שנבחר אינו תקין.');
    }
    if (kind !== 'handwriting' || !purpose) {
      try {
        saveTranscriptionReplySenders_(body.replySenders);
      } catch (configError) {
        stage = 'reply-send-config';
        return failure(configError && configError.message
          ? configError.message : 'לא ניתן לשמור את כתובות המודלים שהגיעו מ-ToraDelia.');
      }
    }
    if (archiveScan && (!scanTitle ||
        !/^[A-Za-z0-9_-]{10,200}$/.test(folderId))) {
      return failure('פרטי הסריקה המאושרת אינם תקינים.');
    }
    if (!recipient) {
      return failure('כתובת היעד לתמלול אינה תקינה.');
    }
    if (hiSichosi) {
      const configuration = hiSichosiMailConfig_(PropertiesService.getScriptProperties());
      if (!configuration.enabled || normalizeHiSichosiEmail_(recipient) !== configuration.email ||
          kind !== 'handwriting' || !scanTitle || !/^[A-Za-z0-9_-]{10,200}$/.test(folderId)) {
        return failure('שליחה להיא שיחתי אינה פעילה או שכתובת היעד שונה מהכתובת שנשמרה בשרת.');
      }
    }
    // Pass the configured destination address directly to GmailApp without rewriting it.
    if (attachmentsInput.length < 1 || attachmentsInput.length > 20) {
      return failure('יש לצרף בין קובץ אחד ל-20 קבצים.');
    }

    stage = 'deduplication';
    const properties = PropertiesService.getScriptProperties();
    const sentKey = transcriptionSentKey_(requestId);
    const archiveKey = 'TORADELIA_SCAN_ARCHIVE_' + requestId;
    let archivedFileId = archiveScan ? properties.getProperty(archiveKey) : '';
    const existing = properties.getProperty(sentKey);
    const prior = (archiveScan || hiSichosi) && existing && existing.charAt(0) === '{' ? JSON.parse(existing) : null;
    const sentRecipient = prior?.recipient || recipient;
    if (existing && (!archiveScan || archivedFileId)) {
      if (hiSichosi && prior?.sentAt && normalizeHiSichosiEmail_(sentRecipient) === normalizeHiSichosiEmail_(recipient)) {
        rememberHiSichosiScan_(properties, requestId, studentId, folderId, prior.monitorFrom, Date.parse(prior.sentAt));
      }
      Logger.log('ToraDelia previous send found: request=' + logId);
      trace('previously-sent');
      return transcriptionJsonOutput_({
        ok: true,
        duplicate: true,
        requestId: requestId,
        archivedFileId: archivedFileId || undefined,
        status: 'pending',
        recipient: sentRecipient
      });
    }

    // Older Windows clients still need the declaration check when submitting a scan.
    if (!existing && !hiSichosi && kind === 'handwriting' && purpose && body.declarationCheckedAtLogin !== true) {
      stage = 'scan-quota';
      const scanOverageMonth = kdScanQuotaCheck_(properties, studentId);
      if (scanOverageMonth) return failure('הגעת למגבלת היחידות החודשית.', scanOverageMonth);
    }

    stage = 'attachments';
    const allowedAudio = ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac', '.wma', '.opus', '.amr', '.aiff', '.aif'];
    const allowedHandwriting = ['.pdf'];
    const allowed = kind === 'audio' ? allowedAudio : allowedHandwriting;
    let totalBytes = 0;
    const attachments = attachmentsInput.map(function(item) {
      const filename = String(item && item.filename || '').trim();
      const mimeType = String(item && item.mimeType || 'application/octet-stream').slice(0, 120);
      const base64 = String(item && item.base64 || '');
      if (!new RegExp('^' + studentId + '(-[2-9][0-9]*)?\\.[A-Za-z0-9]{1,8}$').test(filename)) {
        throw new Error('שם קובץ מצורף אינו תואם למספר תעודת הזהות.');
      }
      const extension = filename.slice(filename.lastIndexOf('.')).toLowerCase();
      if (allowed.indexOf(extension) === -1) {
        throw new Error('סיומת קובץ אינה מותרת לסוג התמלול שנבחר.');
      }
      if (!base64 || base64.length > 28000000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
        throw new Error('תוכן קובץ מצורף אינו תקין או גדול מדי.');
      }
      const bytes = Utilities.base64Decode(base64);
      totalBytes += bytes.length;
      if (bytes.length <= 0 || bytes.length > 20 * 1024 * 1024 || totalBytes > 20 * 1024 * 1024) {
        throw new Error('הגודל הכולל של הקבצים חורג מ-20MB.');
      }
      // Keep the kiosk transport name for validation; use the document name in Gmail.
      const attachmentName = hiSichosi ? 'סריקה.pdf' : scanTitle ? scanTitle + '.pdf' : filename;
      return Utilities.newBlob(bytes, mimeType, attachmentName);
    });

    // Match the working manual scan email: a blank-looking HTML body and a separate PDF.
    const subject = hiSichosi ? studentId : '';
    const bodyText = '';

    if (!existing) {
      stage = 'gmail-send';
      trace('sending');
      const gmailSendStartedAt = Date.now();
      Logger.log('ToraDelia mail send started: request=' + logId +
        ', fileCount=' + attachments.length + ', totalBytes=' + totalBytes);
      if (hiSichosi) scheduleHiSichosiPoll_(HI_SICHOSI_CHECK_MS);
      try {
        const mailOptions = { attachments: attachments, name: 'שיחתי' };
        if (scanTitle) mailOptions.htmlBody = '<div dir="rtl"><br></div>';
        GmailApp.sendEmail(recipient, subject, bodyText, mailOptions);
      } catch (error) {
        if (!archiveScan) throw error;
        throw new Error('Gmail לא אישר שליחה לכתובת ' + recipient + '. ' +
          (error && error.message ? error.message : String(error)));
      }
      gmailAccepted = true;
      trace('gmail-accepted');
      Logger.log('ToraDelia mail send completed: request=' + logId +
        ', elapsedMs=' + (Date.now() - gmailSendStartedAt));
      stage = 'record-sent';
      const sentAt = new Date().toISOString();
      const monitorFrom = Math.floor(gmailSendStartedAt / 1000) * 1000;
      properties.setProperty(sentKey, hiSichosi ? JSON.stringify({ recipient: recipient, sentAt: sentAt, monitorFrom }) :
        archiveScan ? JSON.stringify({ recipient: recipient, sentAt: sentAt }) : sentAt);
      if (hiSichosi) rememberHiSichosiScan_(properties, requestId, studentId, folderId, monitorFrom, Date.parse(sentAt));
      kdQueueAccountEvent_(properties, 'sent-' + requestId, hiSichosi ? 'hi-sichosi-sent' : 'sent', {
        studentId: studentId,
        scanName: !hiSichosi && kind === 'handwriting' && purpose ? scanTitle : '',
        detail: hiSichosi ? 'סריקה להיא שיחתי · ללא חיוב' : kind === 'audio' ? 'תמלול קולי' : purpose === 'proofread' ? 'סריקת הגהה' : 'סריקה לתמלול'
      }, sentAt);
      if (!hiSichosi && kind === 'handwriting' && purpose) {
        try {
          kdQueueAcceptedSubmission_(properties, requestId, studentId);
        } catch (quotaError) {
          console.error('Kitvei Daat quota queue:', quotaError.message);
        }
      }
    }

    if (archiveScan && !archivedFileId) {
      stage = 'archive-in-drive';
      try {
        archivedFileId = saveApprovedScan_(folderId, requestId, targetFileName, purpose, attachments[0]);
        properties.setProperty(archiveKey, archivedFileId);
      } catch (error) {
        Logger.log('ToraDelia scan archive failed: request=' + requestId + ', error=' + error);
        trace('gmail-accepted-archive-failed');
        return transcriptionJsonOutput_({
          ok: false,
          requestId: requestId,
          error: 'המייל נשלח לכתובת ' + sentRecipient +
            ', אבל השמירה ב־Drive נכשלה. לחץ שוב על שלח עם אותה בחירת דפים ושם מסמך כדי להשלים את השמירה.'
        });
      }
    }

    stage = 'record-status';
    saveTranscriptionReplyStatus_(requestId, {
      status: 'pending',
      savedFileNames: [],
      error: '',
      request: {
        kind: kind,
        model: model,
        purpose: purpose,
        studentId: studentId,
        folderId: folderId,
        folderName: folderName,
        targetFileId: targetFileId,
        targetFileName: targetFileName,
        recipient: sentRecipient,
        createdAt: new Date().toISOString()
      }
    });
    trace('gmail-accepted');
    return transcriptionJsonOutput_({
      ok: true,
      requestId: requestId,
      status: 'pending',
      archivedFileId: archivedFileId || undefined,
      recipient: sentRecipient
    });
  } catch (error) {
    const message = error && error.message ? error.message : 'שליחת המייל נכשלה.';
    if (gmailAccepted && stage === 'record-sent') {
      return failure('Gmail אישר את השליחה, אבל רישום האישור נכשל. בדוק ב״נשלח״ לפני ניסיון חוזר. ' + message);
    }
    return failure(message);
  } finally {
    lock.releaseLock();
  }
}




/**
 * פעולות Web App מהסקריפט הקודם נשמרות לתאימות:
 * ?action=emails | transcriptions | all | ping
 */
function handleLegacyWebAppAction_(actionValue) {
  const action = String(actionValue || 'ping').trim().toLowerCase();
  const result = {
    ok: true,
    action: action,
    timestamp: new Date().toISOString(),
    results: {},
    logs: ''
  };

  try {
    if (action === 'ping') {
      result.results.status = 'ready';
    } else if (action === 'emails') {
      processEmails();
      result.results.processEmails = 'completed';
    } else if (action === 'transcriptions') {
      processTranscriptionReplies();
      result.results.processTranscriptionReplies = 'completed';
    } else if (action === 'all') {
      processEmails();
      result.results.processEmails = 'completed';
      try {
        processTranscriptionReplies();
        result.results.processTranscriptionReplies = 'completed';
      } catch (transcriptionError) {
        result.ok = false;
        result.results.processTranscriptionReplies =
          'error: ' + (transcriptionError && transcriptionError.message
            ? transcriptionError.message
            : String(transcriptionError));
      }
    } else {
      result.ok = false;
      result.error = 'Unknown action: ' + action +
        '. Supported actions: emails, transcriptions, all, ping, status.';
    }
  } catch (error) {
    result.ok = false;
    result.error = error && error.message ? error.message : String(error);
  }

  try {
    result.logs = Logger.getLog();
  } catch (logError) {
    // Logging is best-effort only.
  }

  return transcriptionJsonOutput_(result);
}


/** Web App endpoint שבו ToraDelia בודקת אם בקשת תמלול הסתיימה. */
function doGet(e) {
  const action = e && e.parameter ? String(e.parameter.action || '') : '';
  if (action === 'monthly-report-preview') return kdMonthlyReportPreviewPage_();
  if (action === 'monthly-report-now') return kdMonthlyReportNowPage_(e.parameter, false);
  if (action === 'quota-overage-block') return kdScanOverageBlockPage_(e.parameter, false);
  if (action === 'nedarim-payment') return kdNedarimPaymentPage_(e.parameter, false);
  if (action === 'quota-edit') return kdQuotaEditPage_(e.parameter, false);
  if (action !== 'status') {
    return handleLegacyWebAppAction_(action || 'ping');
  }

  const token = e && e.parameter ? String(e.parameter.token || '') : '';
  if (!isAuthorizedTranscriptionToken_(token)) {
    return transcriptionJsonOutput_({ ok: false, error: 'מפתח החיבור אינו תקין.' });
  }

  const requestId = String(e.parameter.requestId || '').trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(requestId)) {
    return transcriptionJsonOutput_({ ok: false, status: 'failed', error: 'מזהה בקשה לא תקין.' });
  }

  const raw = PropertiesService.getScriptProperties()
    .getProperty(transcriptionStatusKey_(requestId));
  if (!raw) {
    return transcriptionJsonOutput_({ ok: true, requestId: requestId, status: 'pending' });
  }

  try {
    const status = JSON.parse(raw);
    return transcriptionJsonOutput_({
      ok: true,
      requestId: requestId,
      status: status.status === 'completed' ? 'completed' : status.status === 'failed' ? 'failed' : 'pending',
      savedFileNames: Array.isArray(status.savedFileNames) ? status.savedFileNames : [],
      error: status.error || '',
      updatedAt: status.updatedAt || ''
    });
  } catch (error) {
    return transcriptionJsonOutput_({ ok: false, status: 'pending' });
  }
}


function isAuthorizedTranscriptionToken_(supplied) {
  const properties = PropertiesService.getScriptProperties();
  // The first name is canonical. The second is accepted for compatibility
  // with older setup instructions that accidentally included a space.
  const expected = String(
    properties.getProperty('TORADELIA_INTEGRATION_TOKEN') ||
    properties.getProperty('TOR ADELIA_INTEGRATION_TOKEN') ||
    ''
  ).trim();
  const received = supplied == null ? '' : String(supplied).trim();
  return Boolean(expected && received && received === expected);
}


function transcriptionSentKey_(requestId) {
  return 'TORADELIA_TRANSCRIPTION_SENT_' + requestId;
}

function transcriptionJsonOutput_(value) {
  return ContentService
    .createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}


function transcriptionStatusKey_(requestId) {
  return TRANSCRIPTION_STATUS_PREFIX + requestId;
}


function saveTranscriptionReplyStatus_(requestId, value) {
  const properties = PropertiesService.getScriptProperties();
  const existingRaw = properties.getProperty(transcriptionStatusKey_(requestId));
  let existingRequest = null;
  if (existingRaw) {
    try {
      const existing = JSON.parse(existingRaw);
      if (existing && existing.request && typeof existing.request === 'object') {
        existingRequest = existing.request;
      }
    } catch (ignored) {}
  }
  const record = {
    status: value.status,
    savedFileNames: Array.isArray(value.savedFileNames) ? value.savedFileNames.slice(0, 20) : [],
    error: String(value.error || '').slice(0, 500),
    updatedAt: new Date().toISOString()
  };
  if (value.request && typeof value.request === 'object' || existingRequest) {
    const request = value.request && typeof value.request === 'object' ? value.request : existingRequest;
    record.request = {
      kind: String(request.kind || '').slice(0, 30),
      model: String(request.model || '').slice(0, 30),
      purpose: request.purpose === 'initial' || request.purpose === 'proofread' ? request.purpose : '',
      studentId: String(request.studentId || '').replace(/\\D/g, '').slice(0, 9),
      folderId: String(request.folderId || '').slice(0, 200),
      folderName: String(request.folderName || '').slice(0, 160),
      targetFileId: String(request.targetFileId || '').slice(0, 200),
      targetFileName: String(request.targetFileName || '').slice(0, 160),
      recipient: String(request.recipient || '').slice(0, 254),
      createdAt: String(request.createdAt || '').slice(0, 40)
    };
  }
  properties.setProperty(transcriptionStatusKey_(requestId), JSON.stringify(record));
}


function extractTranscriptionRequestId_(message) {
  const source = String(message.getSubject() || '') + '\n' + String(message.getPlainBody() || '');
  const match = source.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  return match ? match[0].toLowerCase() : '';
}


function extractDriveFolderIdFromMessage_(message) {
  const body = String(message.getPlainBody() || '');
  const match = body.match(/תיקיית יעד ב-Google Drive:\s*([A-Za-z0-9_-]{10,200})/i);
  return match ? match[1] : '';
}


/**
 * אם האפליקציה שלחה מזהה תיקייה, משתמשים בה רק אם היא תיקייה ישירה
 * בתוך תיקיית השורש המוגדרת. אחרת נופלים לתיקייה לפי ת.ז.
 */
function getTranscriptionDestinationFolder_(parentFolder, studentId, requestedFolderId) {
  if (requestedFolderId) {
    try {
      const candidate = DriveApp.getFolderById(requestedFolderId);
      const parents = candidate.getParents();
      while (parents.hasNext()) {
        if (parents.next().getId() === parentFolder.getId()) {
          return candidate;
        }
      }
    } catch (error) {
      Logger.log('לא ניתן להשתמש בתיקיית היעד שבבקשה; תיבחר תיקייה לפי ת.ז.');
    }
  }
  return getOrCreateFolder(parentFolder, studentId);
}


/**
 * מחזיר true אם כתובת השולח היא אחת מכתובות התשובה של המודלים.
 * משמש גם כדי להחריג את המיילים האלה מהמסלול הישן של קובצי Word.
 */
function isTranscriptionModelSender(fromValue) {
  const sender = extractEmailAddress_(fromValue);
  return !!sender && (sender === hiSichosiMailConfig_(PropertiesService.getScriptProperties()).email || !!getTranscriptionModelType_(sender));
}


function getTranscriptionReplySenders_() {
  const senders = getTranscriptionReplySenderMap_();
  // רק תשובות תמלול קולי נשמרות בתיקייה לפי מספר זהות.
  // תמלול כתב יד מנוהל בנפרד דרך תיקיות Google Drive לפי שם התלמיד.
  return senders
    ? [senders.audioModel1, senders.audioModel2].filter(Boolean)
    : [];
}


function getTranscriptionModelType_(sender) {
  const normalized = normalizeEmail_(sender);
  if (!normalized) return null;
  const senders = getTranscriptionReplySenderMap_();
  if (!senders) return null;
  if (normalized === senders.audioModel1) return 'מודל 1 · תמלול קולי';
  if (normalized === senders.audioModel2) return 'מודל 2 · תמלול קולי';
  return null;
}

function extractEmailAddress_(value) {
  const text = String(value || '').trim().toLowerCase();
  const match = text.match(/<\s*([^<>]+@[^<>]+)\s*>/);
  if (match) return match[1].trim();
  const plain = text.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i);
  return plain ? plain[0].toLowerCase() : '';
}


function normalizeEmail_(value) {
  // Model reply-sender matching is case-insensitive.
  return String(value || '').trim().toLowerCase();
}

function normalizeRecipientEmail_(value) {
  // Send only the email address itself; ignore encoding debris before/after it.
  const raw = value == null ? '' : String(value).trim();
  const emailMatch = raw.match(/[A-Z0-9.!#$%&'*+/=?^_\x60{|}~-]+@[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?)+/i);
  return emailMatch ? emailMatch[0] : '';
}
function validateTranscriptionConfig_() {
  const senders = getTranscriptionReplySenderMap_();
  if (!senders ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(senders.audioModel1) ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(senders.audioModel2) ||
      senders.audioModel1.indexOf('@example.com') !== -1 ||
      senders.audioModel2.indexOf('@example.com') !== -1) {
    throw new Error(
      'כתובות השולח של תמלול קולי עדיין לא התקבלו מ-ToraDelia. שמור את הגדרות התמלול ושלח בקשת תמלול קולי אחת.'
    );
  }
}


/**
 * שומר את הקובץ בשם תעודת הזהות + סיומת. קובץ קיים אינו נדרס.
 * מחזיר false אם כבר קיים קובץ באותו שם.
 */
function saveTranscriptionResult_(folder, attachment, targetName) {
  const existing = folder.getFilesByName(targetName);
  if (existing.hasNext()) return false;
  const blob = attachment.copyBlob().setName(targetName);
  folder.createFile(blob);
  return true;
}


/** מתקין טריגר קליטה כל 5 דקות; יש להריץ ידנית פעם אחת ולאשר הרשאות. */
function installTranscriptionReplyTrigger() {
  const handler = 'processTranscriptionReplies';
  ScriptApp.getProjectTriggers().forEach(function(trigger) {
    if (trigger.getHandlerFunction() === handler) ScriptApp.deleteTrigger(trigger);
  });
  ScriptApp.newTrigger(handler).timeBased().everyMinutes(5).create();
  Logger.log('נוצר טריגר לקליטת תוצאות תמלול כל 5 דקות.');
}


function testTranscriptionConfiguration() {
  validateTranscriptionConfig_();
  Logger.log('שתי כתובות השולח של התמלול הקולי התקבלו ונשמרו מ-ToraDelia.');
}


/**
 * העלאת עמודים שנסרקו ישירות במחשב אל תיקיית "מיון" של התלמיד.
 * הקבצים נשמרים ב-Drive באמצעות חשבון Apps Script, ללא הרשאות Drive נוספות בעמדה.
 */
function handleDirectScannerUpload_(body) {
  if (!isAuthorizedTranscriptionToken_(body.token)) {
    return transcriptionJsonOutput_({ ok: false, error: 'מפתח החיבור אינו תקין.' });
  }
  const requestId = String(body.requestId || '').trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(requestId)) {
    return transcriptionJsonOutput_({ ok: false, error: 'מזהה בקשה לא תקין.' });
  }
  const folderId = String(body.folderId || '').trim();
  if (!/^[A-Za-z0-9_-]{10,200}$/.test(folderId)) {
    return transcriptionJsonOutput_({ ok: false, error: 'תיקיית התלמיד אינה תקינה.' });
  }
  const attachments = Array.isArray(body.attachments) ? body.attachments : [];
  if (!attachments.length || attachments.length > 200) {
    return transcriptionJsonOutput_({ ok: false, error: 'יש להעלות בין עמוד אחד ל-200 עמודים.' });
  }
  const props = PropertiesService.getScriptProperties();
  const requestKey = 'TORADELIA_DIRECT_SCAN_' + requestId;
  const prior = props.getProperty(requestKey);
  if (prior) {
    try {
      const saved = JSON.parse(prior);
      return transcriptionJsonOutput_({ ok: true, duplicate: true, requestId: requestId, files: saved.files || [], folderId: saved.folderId || '' });
    } catch (ignored) {
      return transcriptionJsonOutput_({ ok: false, error: 'מצב בקשת הסריקה הקודמת אינו תקין.' });
    }
  }
  const lock = LockService.getUserLock();
  if (!lock.tryLock(15000)) {
    return transcriptionJsonOutput_({ ok: false, error: 'העלאת סריקה אחרת מתבצעת כעת. נסה שוב.' });
  }
  try {
    const lockedPrior = props.getProperty(requestKey);
    if (lockedPrior) {
      const saved = JSON.parse(lockedPrior);
      return transcriptionJsonOutput_({ ok: true, duplicate: true, requestId: requestId, files: saved.files || [], folderId: saved.folderId || '' });
    }
    const studentFolder = DriveApp.getFolderById(folderId);
    const sortFolder = getOrCreateFolder(studentFolder, 'מיון');
    const allowedMime = { 'image/jpeg': '.jpg', 'image/png': '.png' };
    let totalBytes = 0;
    const files = [];
    attachments.forEach(function(item, index) {
      const mimeType = String(item && item.mimeType || '').toLowerCase();
      const extension = allowedMime[mimeType];
      const base64 = String(item && item.base64 || '');
      if (!extension || !base64 || base64.length > 14000000) {
        throw new Error('עמוד ' + (index + 1) + ' בפורמט לא נתמך או גדול מדי.');
      }
      const bytes = Utilities.base64Decode(base64);
      totalBytes += bytes.length;
      if (!bytes.length || totalBytes > 20 * 1024 * 1024) {
        throw new Error('הסריקה חורגת ממגבלת 20MB.');
      }
      const safeName = 'סריקה-' + requestId.slice(0, 8) + '-' + String(index + 1).padStart(3, '0') + extension;
      // A retry with the same requestId must reuse any page already saved.
      // This prevents duplicate Drive files if a multi-page upload is interrupted midway.
      const existing = sortFolder.getFilesByName(safeName);
      let file;
      if (existing.hasNext()) {
        file = existing.next();
      } else {
        const blob = Utilities.newBlob(bytes, mimeType, safeName);
        file = sortFolder.createFile(blob);
      }
      files.push({ id: file.getId(), name: file.getName(), mimeType: file.getMimeType(), size: file.getSize() });
    });
    const record = { files: files, folderId: sortFolder.getId(), createdAt: new Date().toISOString() };
    props.setProperty(requestKey, JSON.stringify(record));
    return transcriptionJsonOutput_({ ok: true, requestId: requestId, files: files, folderId: sortFolder.getId() });
  } catch (error) {
    Logger.log('העלאת סריקה ישירה נכשלה: ' + (error && error.message ? error.message : String(error)));
    return transcriptionJsonOutput_({ ok: false, requestId: requestId, error: error && error.message ? String(error.message).slice(0, 400) : 'העלאת הסריקה נכשלה.' });
  } finally {
    lock.releaseLock();
  }
}

const KD_STATION_STATUS_PREFIX = 'KD_STATION_STATUS:';
const KD_STATION_NAME_PREFIX = 'KD_STATION_NAME:';
const KD_STATION_REMOVED_PREFIX = 'KD_STATION_REMOVED:';
const KD_STATION_SETTING_PREFIX = 'KD_STATION_SETTING:';
const KD_STATION_TARGET = 'KD_STATION_TARGET_VERSION';
const KD_STATION_REVISION = 'KD_STATION_SETTINGS_REVISION';
const KD_STATION_PUBLISH_KEY = 'KD_STATION_PUBLISH_KEY';
const KD_STATION_VERSION = /^\d{1,5}\.\d{1,5}\.\d{1,5}-\d{1,5}$/;

function kdStationManagement_(body) {
  function respond(data) {
    return transcriptionJsonOutput_(Object.assign({ ok: true, metric: 'characters' }, data));
  }
  const props = PropertiesService.getScriptProperties();
  try {
    if (!isAuthorizedTranscriptionToken_(body.token)) throw new Error('מפתח החיבור אינו תקין.');
    if (body.action === 'stations-verify' || body.action === 'stations-publish' || body.action === 'stations-rename' || body.action === 'stations-delete') {
      const key = props.getProperty(KD_STATION_PUBLISH_KEY);
      if (!key || key.length < 32 || key === body.token || key !== body.key) {
        throw new Error('מפתח ניהול העמדות אינו תקין. יש להגדיר מפתח נפרד ב־Apps Script.');
      }
      if (body.action === 'stations-verify') return respond({});
    }
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(4000)) throw new Error('ניהול העמדות אינו זמין כרגע. נסה שוב.');
    try {
      const values = props.getProperties();
      const target = values[KD_STATION_TARGET] || '';
      const revision = Number(values[KD_STATION_REVISION]) || 0;
      if (body.action === 'stations-status') {
        const stations = Object.entries(values).filter(([key]) => key.startsWith(KD_STATION_STATUS_PREFIX) &&
            !values[KD_STATION_REMOVED_PREFIX + key.slice(KD_STATION_STATUS_PREFIX.length)])
          .map(([, value]) => {
            const station = JSON.parse(value);
            const name = values[KD_STATION_NAME_PREFIX + station.id];
            return { ...station, name: name || station.name };
          });
        return respond({ targetVersion: target, revision: revision, stations: stations });
      }
      if (body.action === 'stations-delete') {
        const id = typeof body.id === 'string' ? body.id : '';
        if (!/^[a-f0-9-]{36}$/.test(id) ||
            !(values[KD_STATION_STATUS_PREFIX + id] || values[KD_STATION_REMOVED_PREFIX + id])) {
          throw new Error('העמדה לא נמצאה. רענן את הרשימה ונסה שוב.');
        }
        props.setProperty(KD_STATION_REMOVED_PREFIX + id, new Date().toISOString());
        props.deleteProperty(KD_STATION_STATUS_PREFIX + id);
        props.deleteProperty(KD_STATION_NAME_PREFIX + id);
        return respond({});
      }
      if (body.action === 'stations-rename') {
        const id = typeof body.id === 'string' ? body.id : '';
        const name = typeof body.name === 'string' ? body.name.trim() : null;
        if (!/^[a-f0-9-]{36}$/.test(id) || !values[KD_STATION_STATUS_PREFIX + id] || values[KD_STATION_REMOVED_PREFIX + id]) {
          throw new Error('העמדה לא נמצאה. רענן את הרשימה ונסה שוב.');
        }
        if (name === null || name.length > 80 || /[\p{Cc}\p{Cf}]/u.test(name)) {
          throw new Error('שם העמדה אינו תקין. אפשר להזין עד 80 תווים.');
        }
        if (name) props.setProperty(KD_STATION_NAME_PREFIX + id, name);
        else props.deleteProperty(KD_STATION_NAME_PREFIX + id);
        return respond({});
      }
      if (body.action === 'stations-heartbeat') {
        const id = String(body.id || '');
        if (!/^[a-f0-9-]{36}$/.test(id) || !KD_STATION_VERSION.test(body.version) ||
            !['available', 'busy', 'updating', 'failed'].includes(body.state)) {
          throw new Error('דיווח העמדה אינו תקין.');
        }
        if (values[KD_STATION_REMOVED_PREFIX + id]) {
          return respond({ targetVersion: '', revision: 0, settings: {} });
        }
        props.setProperty(KD_STATION_STATUS_PREFIX + id, JSON.stringify({
          id: id, name: String(body.name || '').slice(0, 80), version: body.version,
          state: body.state, revision: Number(body.revision) || 0, lastSeen: new Date().toISOString()
        }));
        const settings = {};
        if (Number(body.revision) !== revision) {
          Object.entries(values).forEach(([key, value]) => {
            if (!key.startsWith(KD_STATION_SETTING_PREFIX)) return;
            const [section, field] = key.slice(KD_STATION_SETTING_PREFIX.length).split(':');
            (settings[section] || (settings[section] = {}))[field] = JSON.parse(value);
          });
        }
        return respond({ targetVersion: target, revision: revision, settings: settings });
      }
      const updates = {};
      if (body.targetVersion !== undefined) {
        if (typeof body.targetVersion !== 'string' || !KD_STATION_VERSION.test(body.targetVersion)) {
          throw new Error('מספר הגרסה אינו תקין.');
        }
        updates[KD_STATION_TARGET] = body.targetVersion;
      }
      const safeKeys = {
        kiosk: ['rootFolderId', 'rootFolderName', 'targetFolderName', 'fallbackDriveCount', 'autoDetectRemovableDrive',
          'limitToDEOnly', 'studentLoginRestricted', 'spreadsheetId', 'personalCodeSpreadsheetId', 'studentTourEnabled', 'studentFeedbackEnabled', 'hiSichosiModelEnabled'],
        transcription: ['enabled', 'phoneUploadEnabled', 'audioFolderHidden', 'audioAccessRestricted', 'audioAllowedStudentIds',
          'handwritingAccessRestricted', 'handwritingAllowedStudentIds', 'allowedStudentIds', 'audioModelOneEmail',
          'audioModelTwoEmail', 'handwritingModelOneEmail', 'handwritingModelTwoEmail', 'hiSichosiEmail', 'audioModelOneReplyEmail',
          'audioModelTwoReplyEmail', 'handwritingModelOneReplyEmail', 'handwritingModelTwoReplyEmail', 'handwritingRootFolderId']
      };
      let settingsChanged = false;
      Object.entries(safeKeys).forEach(([section, fields]) => {
        const input = body.settings && body.settings[section];
        if (!input || typeof input !== 'object') return;
        fields.forEach(field => {
          if (!Object.prototype.hasOwnProperty.call(input, field)) return;
          const key = KD_STATION_SETTING_PREFIX + section + ':' + field;
          const value = JSON.stringify(input[field]);
          if (values[key] === value) return;
          updates[key] = value;
          settingsChanged = true;
        });
      });
      const nextRevision = settingsChanged ? Math.max(Date.now(), revision + 1) : revision;
      if (settingsChanged) updates[KD_STATION_REVISION] = String(nextRevision);
      if (Object.keys(updates).length) props.setProperties(updates);
      return respond({ targetVersion: updates[KD_STATION_TARGET] || target, revision: nextRevision });
    } finally {
      lock.releaseLock();
    }
  } catch (error) {
    return transcriptionJsonOutput_({ ok: false, error: String(error.message || error) });
  }
}

const KD_FEEDBACK_SHEET = 'פניות למערכת';
const KD_FEEDBACK_COLUMNS = ['מזהה פנייה', 'תאריך ושעה', 'תעודת זהות', 'שם תלמיד', 'נושא', 'תוכן', 'מענה', 'מועד מענה', 'מועד צפייה', 'נקראה בניהול', 'הועברה לאשפה', 'סוג הודעה', 'מזהה הפצה'];
const KD_FEEDBACK_PAGE_SIZE = 30;

function kdFeedbackText_(value, limit) {
  return typeof value === 'string' && value.trim().length <= limit ? value.trim() : '';
}

function kdFeedbackCell_(value) {
  return /^[=+@\-]/.test(value.trimStart()) ? "'" + value : value;
}

function kdFeedbackNoticeSummary_(entry) {
  return ['', entry[1], '', 'הודעה לכל הנמענים', kdFeedbackCell_(entry[4]), kdFeedbackCell_(entry[6]),
    '', '', '', '', '', 'notice-summary', entry[12]];
}

function kdFoldFeedbackNotice_(sheet, summaryRow, count, appended = false) {
  const first = summaryRow + 1;
  const depth = sheet.getRowGroupDepth(first);
  let group = depth ? sheet.getRowGroup(first, depth) : null;
  if (group) {
    const range = group.getRange();
    if (range.getRow() !== first || range.getNumRows() !== count) return false;
  } else {
    if (!appended) {
      for (let row = first + 1; row < first + count; row++) {
        if (sheet.getRowGroupDepth(row)) return false;
      }
    }
    sheet.getRange(first, 1, count).shiftRowGroupDepth(1);
    group = sheet.getRowGroup(first, 1);
  }
  if (!group) return false;
  const last = first + count - 1;
  sheet.getRange(summaryRow, 7).setFormula('="נקראו "&COUNTIF(I' + first + ':I' + last + ',"<>")&" מתוך ' + count + '"');
  sheet.getRange(summaryRow, 2, 1, 6).setFontWeight('bold');
  group.collapse();
  return true;
}

function groupKitveiDaatManagementNotices() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(4000)) throw new Error('הגיליון מתעדכן. נסה שוב בעוד מספר רגעים.');
  try {
    const sheet = kdQuotaMaster_(PropertiesService.getScriptProperties()).getSheetByName(KD_FEEDBACK_SHEET);
    const last = sheet ? sheet.getLastRow() : 0;
    if (last < 2) return { grouped: 0, skipped: 0 };
    const rows = sheet.getRange(2, 1, last - 1, KD_FEEDBACK_COLUMNS.length).getDisplayValues();
    const dispatches = new Map();
    const summaries = new Map();
    rows.forEach((entry, index) => {
      const dispatch = entry[12];
      if (!dispatch) return;
      if (entry[11] === 'notice-summary') summaries.set(dispatch, index + 2);
      if (entry[11] === 'notice') {
        if (!dispatches.has(dispatch)) dispatches.set(dispatch, []);
        dispatches.get(dispatch).push(index + 2);
      }
    });
    let grouped = 0;
    let skipped = 0;
    for (const [dispatch, range] of [...dispatches].reverse()) {
      if (range.length < 2) continue;
      const first = range[0];
      const summary = summaries.get(dispatch);
      if (range.some((row, index) => row !== first + index) || (summary && summary !== first - 1)) {
        skipped++;
        continue;
      }
      if (!summary) {
        if (range.some(row => sheet.getRowGroupDepth(row))) {
          skipped++;
          continue;
        }
        sheet.insertRowsBefore(first, 1);
        sheet.getRange(first, 1, 1, KD_FEEDBACK_COLUMNS.length).setValues([kdFeedbackNoticeSummary_(rows[first - 2])]);
      }
      if (kdFoldFeedbackNotice_(sheet, summary || first, range.length)) grouped++;
      else skipped++;
    }
    SpreadsheetApp.flush();
    console.log('Kitvei Daat management notices: grouped=%s skipped=%s', grouped, skipped);
    return { grouped, skipped };
  } finally {
    lock.releaseLock();
  }
}

function kdFeedbackSheetForWrite_(master) {
  const sheet = master.getSheetByName(KD_FEEDBACK_SHEET) || master.insertSheet(KD_FEEDBACK_SHEET);
  if (!sheet.getLastRow()) {
    sheet.setRightToLeft(true).setFrozenRows(1);
    sheet.getRange('A:M').setNumberFormat('@');
    sheet.getRange(1, 1, 1, KD_FEEDBACK_COLUMNS.length).setValues([KD_FEEDBACK_COLUMNS]);
    sheet.hideColumns(1);
  }
  return sheet;
}

function kdValidateFeedbackHeaders_(sheet) {
  if (sheet && sheet.getLastRow() && sheet.getRange(1, 1, 1, KD_FEEDBACK_COLUMNS.length).getDisplayValues()[0]
    .some((heading, index) => heading !== KD_FEEDBACK_COLUMNS[index] && (index < 9 || heading))) {
    throw new Error('כותרות הגיליון של הפניות אינן תקינות.');
  }
}

function kdStudentFeedback_(body) {
  if (!isAuthorizedTranscriptionToken_(body.token)) {
    return transcriptionJsonOutput_({ ok: false, error: 'מפתח החיבור אינו תקין.' });
  }
  const send = data => transcriptionJsonOutput_(Object.assign({ ok: true, metric: 'characters', feedbackReady: true }, data));
  const write = !['feedback-list', 'feedback-count', 'feedback-replies'].includes(body.action);
  const lock = write ? LockService.getScriptLock() : null;
  try {
    if (lock && !lock.tryLock(4000)) throw new Error('הגיליון מתעדכן. נסה שוב בעוד מספר רגעים.');
    try {
      const master = kdQuotaMaster_(PropertiesService.getScriptProperties());
      const addsRow = ['feedback-submit', 'feedback-send-notice'].includes(body.action);
      const sheet = addsRow ? kdFeedbackSheetForWrite_(master) : master.getSheetByName(KD_FEEDBACK_SHEET);
      const rowCount = sheet ? sheet.getLastRow() : 0;
      kdValidateFeedbackHeaders_(sheet);
      const read = (start, length) => sheet.getRange(start, 1, length, KD_FEEDBACK_COLUMNS.length).getDisplayValues();
      const record = ([id, at, studentId, name, subject, message, reply, replyAt, seenAt, adminReadAt, trashedAt, kind, dispatchId]) =>
        ({ id, at, studentId, name, subject, message, reply, replyAt, seenAt, adminReadAt, trashedAt, kind, dispatchId });
      const countUnread = () => rowCount > 1 ? read(2, rowCount - 1).map(record)
        .filter(item => item.id && item.subject && !item.reply && !item.adminReadAt && !item.trashedAt).length : 0;

      if (body.action === 'feedback-list' || body.action === 'feedback-count') {
        const pendingCount = countUnread();
        if (body.action === 'feedback-count') return send({ pendingCount });
        const page = Number.isSafeInteger(body.page) && body.page >= 0 ? body.page : 0;
        const start = page * KD_FEEDBACK_PAGE_SIZE;
        const priority = item => item.reply ? 2 : item.adminReadAt ? 1 : 0;
        const search = typeof body.query === 'string' ? body.query.slice(0, 120).normalize('NFKC').toLowerCase().trim().split(/\s+/).filter(Boolean) : [];
        const entries = rowCount > 1 ? read(2, rowCount - 1).reverse().map(record)
          .filter(item => {
            if (!item.id || item.kind === 'notice' || Boolean(item.trashedAt) !== (body.trash === true)) return false;
            const text = [item.name, item.studentId, item.subject, item.message, item.reply].join(' ').normalize('NFKC').toLowerCase();
            if (!search.every(word => text.includes(word))) return false;
            const read = Boolean(item.adminReadAt || item.reply);
            return item.trashedAt || !['read', 'unread'].includes(body.readState) || read === (body.readState === 'read');
          }) : [];
        entries.sort((left, right) => priority(left) - priority(right));
        return send({ entries: entries.slice(start, start + KD_FEEDBACK_PAGE_SIZE), pendingCount,
          hasMore: entries.length > start + KD_FEEDBACK_PAGE_SIZE });
      }
      if (body.action === 'feedback-admin-bulk') {
        const columns = { read: 10, unread: 10, trash: 11, restore: 11 };
        const column = Object.prototype.hasOwnProperty.call(columns, body.operation) ? columns[body.operation] : 0;
        if (!column || !Array.isArray(body.ids) || !body.ids.length || body.ids.length > KD_FEEDBACK_PAGE_SIZE) {
          throw new Error('פעולת הפניות אינה תקינה.');
        }
        const requested = new Set(body.ids);
        const rows = rowCount > 1 ? read(2, rowCount - 1).map(record) : [];
        const targets = rows.flatMap((item, index) => requested.has(item.id) ? [index + 2] : []);
        if (targets.length !== requested.size) throw new Error('אחת הפניות אינה קיימת.');
        if (!sheet.getRange(1, column).getDisplayValue()) {
          sheet.getRange(1, column).setValue(KD_FEEDBACK_COLUMNS[column - 1]);
        }
        const value = body.operation === 'read' || body.operation === 'trash' ? new Date().toISOString() : '';
        sheet.getRangeList(targets.map(row => (column === 10 ? 'J' : 'K') + row)).setValue(value);
        SpreadsheetApp.flush();
        return send({ pendingCount: countUnread() });
      }
      if (body.action === 'feedback-send-notice') {
        const subject = kdFeedbackText_(body.subject, 120);
        const message = kdFeedbackText_(body.message, 2000);
        const dispatchId = String(body.id || '');
        if (!subject || !message || !/^[0-9a-f-]{36}$/i.test(dispatchId)) throw new Error('פרטי ההודעה אינם תקינים.');
        const existing = rowCount > 1 ? read(2, rowCount - 1).map(record)
          .filter(item => item.kind === 'notice' && item.dispatchId === dispatchId) : [];
        if (existing.length) return send({ recipientCount: existing.length });
        const mapping = master.getSheetByName(TORADELIA_HANDWRITING_MAPPING_TAB);
        const display = mapping.getDataRange().getDisplayValues().slice(1);
        const recipients = new Map(display.map(row => [kdQuotaMappingId_(row[0]), row[1]])
          .filter(([id, name]) => id && name && (body.all === true || id === body.studentId)));
        if (!recipients.size) throw new Error('לא נמצאו נמענים מתאימים.');
        if (!sheet.getRange(1, 12).getDisplayValue()) {
          sheet.getRange(1, 12, 1, 2).setValues([KD_FEEDBACK_COLUMNS.slice(11)]);
        }
        const at = new Date().toISOString();
        const rows = [...recipients].map(([id, name]) => [Utilities.getUuid(), at, id, kdFeedbackCell_(name),
          kdFeedbackCell_(subject), '', kdFeedbackCell_(message), at, '', at, '', 'notice', dispatchId]);
        const grouped = body.all === true;
        const output = grouped ? [kdFeedbackNoticeSummary_(rows[0]), ...rows] : rows;
        const missingRows = rowCount + output.length - sheet.getMaxRows();
        if (missingRows > 0) sheet.insertRowsAfter(sheet.getMaxRows(), missingRows);
        sheet.getRange(rowCount + 1, 1, output.length, KD_FEEDBACK_COLUMNS.length).setNumberFormat('@').setValues(output);
        if (grouped) {
          try { kdFoldFeedbackNotice_(sheet, rowCount + 1, rows.length, true); }
          catch (failure) { console.error('Management notices could not be folded.', failure.name || 'Error'); }
        }
        SpreadsheetApp.flush();
        return send({ recipientCount: rows.length });
      }
      const studentId = String(body.studentId || '');
      if (!['feedback-answer', 'feedback-admin-seen'].includes(body.action) && !/^\d{9}$/.test(studentId)) throw new Error('תעודת הזהות אינה תקינה.');
      if (body.action === 'feedback-replies') {
        const rows = rowCount > 1 ? read(2, rowCount - 1).map(record) : [];
        const broadcasts = new Set();
        const dispatched = new Set();
        for (const row of rows) {
          if (!row.dispatchId) continue;
          if (row.kind === 'notice-summary' || (row.kind === 'notice' && dispatched.has(row.dispatchId))) {
            broadcasts.add(row.dispatchId);
          }
          if (row.kind === 'notice') dispatched.add(row.dispatchId);
        }
        const replies = rows
          .filter(row => row.studentId === studentId && row.reply && !row.seenAt &&
            (body.onlyNotices !== true || row.kind === 'notice') &&
            (body.onlyProviderNotes !== true || row.dispatchId.startsWith('hi-sichosi:')))
          .map(({ id, subject, reply, replyAt, kind, dispatchId }) =>
            ({ id, subject, reply, replyAt, kind, broadcast: kind === 'notice' && broadcasts.has(dispatchId),
              ...(dispatchId.startsWith('hi-sichosi:') ? { providerNotice: true } : {}) }));
        return send({ available: true, replies });
      }
      const id = String(body.id || '');
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new Error('מזהה הפנייה אינו תקין.');
      const match = rowCount > 1
        ? sheet.getRange(2, 1, rowCount - 1, 1).createTextFinder(id).matchEntireCell(true).findNext() : null;
      const rowNumber = match?.getRow();
      const existing = rowNumber ? record(read(rowNumber, 1)[0]) : null;
      if (body.action === 'feedback-submit') {
        if (existing) {
          if (existing.studentId !== studentId) throw new Error('מזהה הפנייה כבר קיים.');
          return send({});
        }
        const subject = kdFeedbackText_(body.subject, 120);
        const message = kdFeedbackText_(body.message, 2000);
        const name = kdFeedbackText_(body.name, 200);
        if (!subject || !message || !name) throw new Error('יש להזין נושא ותוכן לפנייה.');
        sheet.appendRow([id, new Date().toISOString(), studentId, kdFeedbackCell_(name),
          kdFeedbackCell_(subject), kdFeedbackCell_(message), '', '', '']);
      } else {
        if (!existing || (body.action === 'feedback-answer' && existing.trashedAt) || (body.action === 'feedback-seen' && (existing.studentId !== studentId || (body.onlyNotices === true && existing.kind !== 'notice')))) {
          throw new Error('הפנייה לא נמצאה.');
        }
        if (body.action === 'feedback-admin-seen') {
          if (!sheet.getRange(1, 10, 1, 1).getDisplayValues()[0][0]) {
            sheet.getRange(1, 10, 1, 1).setValue(KD_FEEDBACK_COLUMNS[9]);
            sheet.getRange('J:J').setNumberFormat('@');
          }
          const adminReadAt = existing.adminReadAt || new Date().toISOString();
          if (!existing.adminReadAt) sheet.getRange(rowNumber, 10).setValue(adminReadAt);
          SpreadsheetApp.flush();
          return send({ adminReadAt, pendingCount: countUnread() });
        }
        if (body.action === 'feedback-answer') {
          const reply = kdFeedbackText_(body.reply, 2000);
          if (!reply) throw new Error('יש להזין מענה לפנייה.');
          if (existing.reply && existing.reply !== reply) throw new Error('כבר נשלח מענה לפנייה זו.');
          if (!existing.reply) sheet.getRange(rowNumber, 7, 1, 2).setValues([[kdFeedbackCell_(reply), new Date().toISOString()]]);
        } else if (existing.reply && !existing.seenAt) {
          sheet.getRange(rowNumber, 9).setValue(new Date().toISOString());
        }
      }
      SpreadsheetApp.flush();
      return send({});
    } finally {
      lock?.releaseLock();
    }
  } catch (error) {
    return transcriptionJsonOutput_({ ok: false, error: error.message });
  }
}

const KD_STUDENT_MAIL_LOG = 'לוג שליחת קבצים למייל';
const KD_STUDENT_MAIL_ADDRESS = 'KD_STUDENT_MAIL_ADDRESS_';
const KD_STUDENT_MAIL_HEADERS = ['תאריך ושעה', 'שם', 'תעודת זהות', 'כתובת יעד', 'כמות קבצים', 'שמות קבצים', 'סטטוס', 'שגיאה', 'יום ישראל'];

function kdStudentMailBlocked_(sheet, studentId, day) {
  return Boolean(sheet && sheet.getLastRow() > 1 && sheet.getRange(2, 1, sheet.getLastRow() - 1, 9)
    .getDisplayValues().some(row => row[2] === studentId && row[8] === day &&
      ['נשלח', 'בביצוע', 'נדרשת בדיקה'].includes(row[6])));
}

function kdStudentMailEscape_(value) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return value.replace(/[&<>"']/g, character => entities[character]);
}

function kdStudentFilesMail_(body) {
  if (!isAuthorizedTranscriptionToken_(body.token)) {
    return transcriptionJsonOutput_({ ok: false, error: 'מפתח החיבור אינו תקין.' });
  }
  const result = data => transcriptionJsonOutput_(Object.assign({ ok: true, metric: 'characters', mailReady: true }, data));
  const lock = body.action === 'student-files-mail-status' ? null : LockService.getScriptLock();
  try {
    if (lock && !lock.tryLock(4000)) throw new Error('השירות תפוס. נסה שוב בעוד רגע.');
    try {
      const studentId = String(body.studentId || '');
      if (!/^\d{9}$/.test(studentId)) throw new Error('תעודת הזהות אינה תקינה.');
      const props = PropertiesService.getScriptProperties();
      const addressKey = KD_STUDENT_MAIL_ADDRESS + studentId;
      const savedEmail = props.getProperty(addressKey) || '';
      const email = kdFeedbackText_(body.email, 254);
      const validEmail = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email);
      if (body.action === 'student-files-mail-save') {
        if (!validEmail) throw new Error('כתובת המייל אינה תקינה.');
        props.setProperty(addressKey, email);
        return result({ email });
      }
      const master = kdQuotaMaster_(props);
      let sheet = master.getSheetByName(KD_STUDENT_MAIL_LOG);
      const now = new Date();
      const day = Utilities.formatDate(now, 'Asia/Jerusalem', 'yyyy-MM-dd');
      const blocked = kdStudentMailBlocked_(sheet, studentId, day);
      const requestId = String(body.requestId || '');
      if (requestId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)) {
        throw new Error('מזהה השליחה אינו תקין.');
      }
      if (!lock) {
        if (requestId) {
          try { kdCheckStudentMailDelivery_(props, requestId, studentId); }
          catch (failure) { console.error('Mail delivery check failed.', failure.name || 'Error'); }
        }
        return result({ blocked, email: savedEmail });
      }
      if (blocked) throw new Error('כבר נרשמה שליחה היום. ניתן לשלוח שוב אחרי חצות.');
      if (savedEmail && savedEmail !== email) throw new Error('כתובת המייל השתנתה. פתח מחדש את השליחה לאישור הכתובת.');

      const name = kdFeedbackText_(body.name, 200);
      if (!name || !validEmail ||
          !Array.isArray(body.files) || !body.files.length || body.files.length > 30) {
        throw new Error('כתובת המייל או רשימת הקבצים אינה תקינה.');
      }
      const types = ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
      const maxBytes = 18 * 1024 * 1024;
      let size = 0;
      const attachments = body.files.map(file => {
        if (!file || !types.includes(file.mime) || typeof file.base64 !== 'string' || typeof file.name !== 'string' ||
            !file.name.trim() || file.name.length > 255 || file.base64.length > Math.ceil(maxBytes * 4 / 3)) {
          throw new Error('אחד הקבצים שנבחרו אינו תקין.');
        }
        const bytes = Utilities.base64Decode(file.base64);
        size += bytes.length;
        if (!bytes.length || size > maxBytes) throw new Error('הגודל הכולל חורג מ־18 מגה־בייט.');
        return Utilities.newBlob(bytes, file.mime, file.name.replace(/[\r\n\\/:*?"<>|]/g, '_'));
      });
      if (typeof body.logo !== 'string' || !body.logo || body.logo.length > 200000) throw new Error('לוגו המערכת אינו זמין.');
      const logo = Utilities.newBlob(Utilities.base64Decode(body.logo), 'image/png', 'כתבי דעת.png');
      if (!sheet) sheet = master.insertSheet(KD_STUDENT_MAIL_LOG);
      if (!sheet.getLastRow()) {
        sheet.setRightToLeft(true).setFrozenRows(1);
        sheet.getRange('C:C').setNumberFormat('@');
        sheet.getRange('I:I').setNumberFormat('@');
        sheet.appendRow(KD_STUDENT_MAIL_HEADERS);
      }
      if (sheet.getRange(1, 1, 1, KD_STUDENT_MAIL_HEADERS.length).getDisplayValues()[0]
        .some((value, column) => value !== KD_STUDENT_MAIL_HEADERS[column])) throw new Error('כותרות יומן המייל אינן תקינות.');
      if (!savedEmail) props.setProperty(addressKey, email);
      const logRow = sheet.getLastRow() + 1;
      sheet.appendRow([Utilities.formatDate(now, 'Asia/Jerusalem', 'dd/MM/yyyy HH:mm:ss'), kdFeedbackCell_(name), studentId,
        kdFeedbackCell_(email), attachments.length, kdFeedbackCell_(attachments.map(blob => blob.getName()).join(', ')),
        'בביצוע', '', day]);
      SpreadsheetApp.flush();

      const date = Utilities.formatDate(now, 'Asia/Jerusalem', 'dd/MM/yyyy');
      const subject = 'כתבי דעת - שירות קבלת קבצים למייל';
      const greeting = 'שלום וברכה ' + name + ' ת.ז. ' + studentId;
      const intro = 'מצורפים בזאת הקבצים שבחרת לשלוח באמצעות מערכת כתבי דעת.';
      const closing = 'בברכת הצלחה רבה בהמשך עמל התורה, בשקידה ובעלייה.';
      const signature = 'מערכת כתבי דעת - סריקת ותימלול כתבי יד';
      const htmlBody = '<div dir="rtl" style="font-family:Arial,sans-serif;color:#40321d"><div dir="rtl" style="text-align:right">בס״ד<br>' + date +
        '</div><p>' + kdStudentMailEscape_(greeting) + '</p><p><strong>' + intro + '</strong></p><p>' + closing +
        '</p><p><strong>כתבי דעת</strong><br>' + signature + '<br>ישיבת דעת אהרן</p>' +
        '<table dir="rtl" role="presentation" cellspacing="0" cellpadding="0"><tr><td align="center">' +
        '<img src="cid:kitveiLogo" alt="כתבי דעת" width="132" style="display:block">' +
        '<div style="font-family:Georgia,serif;font-size:13px;font-weight:bold;line-height:1.2;color:#825719">ישיבת דעת אהרן</div>' +
        '</td></tr></table></div>';
      let sentMessage;
      try {
        sentMessage = GmailApp.createDraft(email, subject, ['בס״ד', date, greeting, intro, closing, 'כתבי דעת', signature, 'ישיבת דעת אהרן'].join('\n'),
          { htmlBody, attachments, inlineImages: { kitveiLogo: logo } }).send();
      } catch (error) {
        // Delivery may have succeeded before the caller received the error.
        sheet.getRange(logRow, 7, 1, 2).setValues([['נדרשת בדיקה', kdFeedbackCell_(String(error.message || error).slice(0, 500))]]);
        SpreadsheetApp.flush();
        throw new Error('לא ניתן לאמת את השליחה. יש לפנות למנהל העמדה.');
      }
      sheet.getRange(logRow, 7).setValue('נשלח');
      SpreadsheetApp.flush();
      try {
        const id = requestId || Utilities.getUuid();
        props.setProperty(KD_MAIL_DELIVERY_PREFIX + id, JSON.stringify({
          studentId, name, email, gmailId: sentMessage.getId(), sentAt: sentMessage.getDate().valueOf(), step: 0,
        }));
      } catch (trackingError) {
        console.error('Kitvei Daat could not start delivery monitoring.', trackingError.name || 'Error');
      }
      return result({ sent: true });
    } finally {
      if (lock) lock.releaseLock();
    }
  } catch (error) {
    return transcriptionJsonOutput_({ ok: false, error: error.message });
  }
}

const KD_MAIL_DELIVERY_PREFIX = 'KD_MAIL_DELIVERY_';
const KD_MAIL_DELIVERY_CHECKS = [15000, 180000, 360000, 540000];
const KD_MAIL_DELIVERY_WINDOW = 600000;

function kdMailBadAddressReport_(raw) {
  const unfolded = raw.replace(/\r\n/g, '\n').replace(/\n[ \t]+/g, ' ');
  if (!/^Content-Type:\s*message\/delivery-status\b/im.test(unfolded)) return null;
  const ids = new Set();
  for (const line of unfolded.matchAll(/^(?:Original-Message-ID|Message-ID|In-Reply-To|References):([^\n]*)$/gim)) {
    for (const id of line[1].matchAll(/<([^<>\s]+)>/g)) ids.add(id[1]);
  }
  if (!ids.size) return null;
  const recipients = new Set();
  for (const block of unfolded.split(/\n\n+|\n--[^\n]+/)) {
    if (!/^Action:[ \t]*failed[ \t]*$/im.test(block) || !/^Status:[ \t]*5\.1\.(?:1|3)[ \t]*$/im.test(block)) continue;
    const recipient = block.match(/^Final-Recipient:[ \t]*rfc822;[ \t]*<?([^<>\s]+)>?[ \t]*$/im);
    if (recipient) recipients.add(recipient[1].toLowerCase());
  }
  return recipients.size ? { ids, recipients } : null;
}

function kdNotifyStudentMailFailure_(props, id, item) {
  const master = kdQuotaMaster_(props);
  let sheet = master.getSheetByName(KD_FEEDBACK_SHEET);
  if (!sheet) sheet = master.insertSheet(KD_FEEDBACK_SHEET);
  if (!sheet.getLastRow()) {
    sheet.setRightToLeft(true).setFrozenRows(1);
    sheet.getRange('A:M').setNumberFormat('@');
    sheet.getRange(1, 1, 1, KD_FEEDBACK_COLUMNS.length).setValues([KD_FEEDBACK_COLUMNS]);
    sheet.hideColumns(1);
  }
  const headers = sheet.getRange(1, 1, 1, KD_FEEDBACK_COLUMNS.length).getDisplayValues()[0];
  if (headers.some((heading, index) => heading !== KD_FEEDBACK_COLUMNS[index] && (index < 9 || heading))) {
    throw new Error('Feedback sheet headers are invalid.');
  }
  if (!headers[11]) sheet.getRange(1, 12, 1, 2).setValues([KD_FEEDBACK_COLUMNS.slice(11)]);
  if (sheet.getLastRow() > 1 && sheet.getRange(2, 1, sheet.getLastRow() - 1)
    .createTextFinder(id).matchEntireCell(true).findNext()) return;
  const now = new Date().toISOString();
  sheet.appendRow([id, now, item.studentId, kdFeedbackCell_(item.name),
    'שליחת הקבצים למייל לא הושלמה', '',
    'הקבצים לא נמסרו לכתובת ' + item.email + '. בדוק את הכתובת באפשרות „עדכון מייל” או פנה למנהל העמדה.',
    now, '', now, '', 'notice', '']);
}

function kdCheckStudentMailDelivery_(props, requestedId, studentId) {
  const now = Date.now();
  const keys = requestedId ? [KD_MAIL_DELIVERY_PREFIX + requestedId] :
    props.getKeys().filter(key => key.startsWith(KD_MAIL_DELIVERY_PREFIX));
  const due = [];
  const expired = [];
  for (const key of keys) {
    const stored = props.getProperty(key);
    if (!stored) continue;
    const item = JSON.parse(stored);
    if (studentId && item.studentId !== studentId) continue;
    const elapsed = now - item.sentAt;
    if (elapsed >= KD_MAIL_DELIVERY_WINDOW || item.step >= KD_MAIL_DELIVERY_CHECKS.length) {
      expired.push({ key, stored });
    } else if (elapsed >= KD_MAIL_DELIVERY_CHECKS[item.step]) {
      due.push({ key, stored, item, elapsed });
    }
  }
  if (!due.length && !expired.length) return;

  const reports = [];
  if (due.length) {
    const earliest = Math.min(...due.map(entry => entry.item.sentAt));
    const query = 'in:anywhere after:' + Math.floor(earliest / 1000) + ' {from:mailer-daemon from:postmaster}';
    const batch = 50;
    for (let start = 0; ; start += batch) {
      const threads = GmailApp.search(query, start, batch);
      if (!threads.length) break;
      for (const messages of GmailApp.getMessagesForThreads(threads)) {
        for (const message of messages) {
          const time = message.getDate().valueOf();
          if (time < earliest || !/\b(?:mailer-daemon|postmaster)@/i.test(message.getFrom())) continue;
          const report = kdMailBadAddressReport_(message.getRawContent());
          if (report) reports.push({ ...report, time });
        }
      }
      if (threads.length < batch) break;
    }
    for (const entry of due) {
      let id;
      try {
        const sent = GmailApp.getMessageById(entry.item.gmailId);
        id = sent.getHeader('Message-ID').match(/<([^<>\s]+)>/)?.[1];
      } catch (failure) {
        console.error('Could not read the sent mail identifier.', failure.name || 'Error');
        continue;
      }
      entry.badAddress = Boolean(id && reports.some(report => report.time >= entry.item.sentAt &&
        report.time - entry.item.sentAt < KD_MAIL_DELIVERY_WINDOW &&
        report.ids.has(id) && report.recipients.has(entry.item.email.toLowerCase())));
    }
  }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    for (const { key, stored } of expired) {
      if (props.getProperty(key) === stored) props.deleteProperty(key);
    }
    for (const { key, stored, item, elapsed, badAddress } of due) {
      if (props.getProperty(key) !== stored) continue;
      if (badAddress) {
        kdNotifyStudentMailFailure_(props, key.slice(KD_MAIL_DELIVERY_PREFIX.length), item);
        SpreadsheetApp.flush();
        props.deleteProperty(key);
        continue;
      }
      if (badAddress === undefined) continue;
      const next = KD_MAIL_DELIVERY_CHECKS.findIndex(at => at > elapsed);
      if (next === -1) props.deleteProperty(key);
      else props.setProperty(key, JSON.stringify({ ...item, step: next }));
    }
  } finally {
    lock.releaseLock();
  }
}

function monitorKitveiDaatStudentMailDelivery() {
  kdCheckStudentMailDelivery_(PropertiesService.getScriptProperties(), null, null);
}

function installKitveiDaatStudentMailDeliveryTrigger() {
  const handler = 'monitorKitveiDaatStudentMailDelivery';
  const installed = ScriptApp.getProjectTriggers().filter(trigger => trigger.getHandlerFunction() === handler);
  if (!installed.length) ScriptApp.newTrigger(handler).timeBased().everyMinutes(1).create();
  installed.slice(1).forEach(trigger => ScriptApp.deleteTrigger(trigger));
  console.log('Kitvei Daat mail delivery fallback trigger is installed.');
}


const HI_SICHOSI_CONFIG = 'TD_HI_SICHOSI_MAIL';
const HI_SICHOSI_SCAN = 'TD_HI_SICHOSI_WINDOW:';
const HI_SICHOSI_HANDLER = 'pollHiSichosiScanReplies';
const HI_SICHOSI_POLL_DUE = 'TD_HI_SICHOSI_POLL_DUE';
const HI_SICHOSI_CHECK_MS = 120000;
const HI_SICHOSI_WINDOW_MS = 600000;
const HI_SICHOSI_RESULT_WINDOW_MS = 48 * 60 * 60000;
const HI_SICHOSI_LATE_CHECK_MS = 15 * 60000;

function normalizeHiSichosiEmail_(value) {
  const email = normalizeEmail_(value);
  return /^[a-z0-9._%+-]+@[a-z0-9-]+(?:[.][a-z0-9-]+)+$/.test(email) ? email : '';
}

function hiSichosiMailConfig_(props) {
  return JSON.parse(props.getProperty(HI_SICHOSI_CONFIG) || '{}');
}

function hiSichosiPollTriggers_() {
  return ScriptApp.getProjectTriggers().filter(trigger => trigger.getHandlerFunction() === HI_SICHOSI_HANDLER);
}

function clearHiSichosiTracking_(props) {
  props.deleteProperty(HI_SICHOSI_POLL_DUE);
  props.getKeys().filter(key => key.startsWith(HI_SICHOSI_SCAN)).forEach(key => props.deleteProperty(key));
  hiSichosiPollTriggers_().forEach(trigger => ScriptApp.deleteTrigger(trigger));
}

function configureHiSichosiMail_(body) {
  if (!isAuthorizedTranscriptionToken_(body.token)) return transcriptionJsonOutput_({ ok: false, error: 'מפתח החיבור אינו תקין.' });
  const lock = LockService.getUserLock();
  try {
    if (typeof body.enabled !== 'boolean') throw new Error('מצב השליחה להיא שיחתי אינו תקין.');
    const email = normalizeHiSichosiEmail_(body.email);
    const own = normalizeHiSichosiEmail_(Session.getEffectiveUser().getEmail());
    if (body.enabled && (!email || email === own || getTranscriptionReplySenders_().includes(email))) {
      throw new Error('נדרשת כתובת ייעודית להיא שיחתי, השונה מחשבון הסקריפט ומכתובות התמלול הקולי.');
    }
    lock.waitLock(20000);
    try {
      const props = PropertiesService.getScriptProperties();
      const previous = hiSichosiMailConfig_(props);
      const showReplyNotes = typeof body.showReplyNotes === 'boolean' ? body.showReplyNotes : previous.showReplyNotes === true;
      props.setProperty(HI_SICHOSI_CONFIG, JSON.stringify({ enabled: body.enabled, email: email || previous.email || '', showReplyNotes }));
      if (!body.enabled || (previous.email && previous.email !== email)) clearHiSichosiTracking_(props);
      return transcriptionJsonOutput_({ ok: true, metric: 'characters', hiSichosiReady: true, hiSichosiReplyNotes: showReplyNotes });
    } finally {
      lock.releaseLock();
    }
  } catch (error) {
    return transcriptionJsonOutput_({ ok: false, error: error.message });
  }
}

function scheduleHiSichosiPoll_(delay, firedTriggerId) {
  const props = PropertiesService.getScriptProperties();
  const triggers = hiSichosiPollTriggers_();
  const next = triggers.filter(trigger => trigger.getUniqueId() !== firedTriggerId);
  const interval = Math.max(1000, delay);
  const due = Date.now() + interval;
  const previousDue = Number(props.getProperty(HI_SICHOSI_POLL_DUE));
  if (!next.length || (previousDue && due + 5000 < previousDue)) {
    ScriptApp.newTrigger(HI_SICHOSI_HANDLER).timeBased().after(interval).create();
    props.setProperty(HI_SICHOSI_POLL_DUE, String(due));
    next.forEach(trigger => ScriptApp.deleteTrigger(trigger));
  }
  if (firedTriggerId) triggers.filter(trigger => trigger.getUniqueId() === firedTriggerId)
    .forEach(trigger => ScriptApp.deleteTrigger(trigger));
}

function rememberHiSichosiScan_(props, requestId, studentId, folderId, monitorFrom, sentAt) {
  const duration = HI_SICHOSI_RESULT_WINDOW_MS;
  if (!Number.isFinite(sentAt) || Date.now() - sentAt >= duration) return;
  const key = HI_SICHOSI_SCAN + requestId;
  if (!props.getProperty(key)) props.setProperty(key, JSON.stringify({ studentId, folderId, sentAt, monitorFrom }));
  scheduleHiSichosiPoll_(Math.min(HI_SICHOSI_CHECK_MS, sentAt + duration - Date.now()));
}

function hiSichosiSubjectId_(subject) {
  const ids = new Set([...String(subject || '').matchAll(/(?:^|\D)(\d{9})(?!\d)/g)].map(match => match[1]));
  return ids.size === 1 ? [...ids][0] : '';
}

function hiSichosiReplyFolder_(windows, studentId, arrivedAt, duration = HI_SICHOSI_WINDOW_MS) {
  const ids = new Set(windows.filter(w => w.studentId === studentId &&
    arrivedAt >= (w.monitorFrom ?? w.sentAt) && arrivedAt <= w.sentAt + duration).map(w => w.folderId));
  return ids.size === 1 ? [...ids][0] : '';
}

function hiSichosiReplyTitle_(name, studentId) {
  const separator = '(?:\\s*[-‐‑‒–—־]\\s*)+';
  let title = name.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim();
  const jobPrefix = '^כתב\\s+יד\\s+(?:(?:מספר|מס[׳״.]?)\\s+)?\\d+' + separator;
  title = title.replace(new RegExp(jobPrefix), '');
  if (/^\d{9}$/.test(studentId)) {
    const idSuffix = '(?:' + separator + '|\\s+|^)(?:' + studentId +
      '|\\[' + studentId + '\\]|\\(' + studentId + '\\))$';
    title = title.replace(new RegExp(idSuffix), '');
  }
  const institutionSuffix = '(?:^|' + separator + ')(?:כתבי\\s+דעת' + separator + ')?' +
    '(?:ישיבת\\s+דעת\\s+אהרן|דעת\\s+אהרן(?:\\s+\\[?ישיב\\s*[הת]\\]?)?)$';
  return title.replace(new RegExp(institutionSuffix), '').trim() || 'תמלול';
}

function hiSichosiReplyFileSlot_(folder, base, extension, marker) {
  let name = base + extension;
  for (let suffix = 2; ; suffix++) {
    const files = folder.getFilesByName(name);
    if (!files.hasNext()) return { name: name };
    while (files.hasNext()) {
      const existing = files.next();
      if (String(existing.getDescription() || '').split('\n')[0] === marker) return { existing };
    }
    name = base + ' (' + suffix + ')' + extension;
  }
}

function saveHiSichosiReplyFile_(folder, attachment, messageId, index, studentId, characters) {
  const wanted = String(attachment.getName() || '').trim().replace(/[\r\n\\/:*?"<>|\x00-\x1f]/g, '_');
  const extension = wanted.match(/\.(?:docx?|pdf)$/i)?.[0];
  if (!extension || !/^[A-Za-z0-9_-]+$/.test(messageId)) return;
  const marker = 'kitvei-hi-sichosi:' + messageId + ':' + index;
  const tempName = marker.replace(/:/g, '-') + '.pending';
  const originalTitle = wanted.slice(0, -extension.length);
  const title = hiSichosiReplyTitle_(originalTitle, studentId);
  const slot = hiSichosiReplyFileSlot_(folder, title, extension, marker);
  const description = marker + (Number.isSafeInteger(characters) && characters >= 0 ? '\ncharacters:' + characters : '');
  // A poll already running during a deployment may have saved the old name.
  const previous = slot.existing || (title !== originalTitle && hiSichosiReplyFileSlot_(folder, originalTitle, extension, marker).existing);
  if (previous) {
    if (description !== marker && previous.getDescription() === marker) previous.setDescription(description);
    return;
  }
  const temporary = folder.getFilesByName(tempName);
  const file = temporary.hasNext() ? temporary.next() : folder.createFile(attachment.copyBlob().setName(tempName));
  file.setDescription(description);
  file.setName(slot.name);
}

function hiSichosiCharactersFromMail_(text) {
  const plain = String(text || '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');
  const match = plain.match(/(?:מספר התווים(?: שפוענחו)?|תווים שפוענחו)\s*:\s*(\d[\d,]*)/i) ||
    plain.match(/ירדו מהיתרה\s*:\s*(\d[\d,]*)\s+תווים/i);
  const count = match ? Number(match[1].replace(/,/g, '')) : NaN;
  return Number.isSafeInteger(count) && count >= 0 ? count : null;
}

function kdTranscriptionFileCounts_(body) {
  try {
    if (!isAuthorizedTranscriptionToken_(body.token) || !/^\d{9}$/.test(body.studentId || '') ||
        !Array.isArray(body.files)) throw new Error('פרטי בקשת ספירת התווים אינם תקינים.');
    const props = PropertiesService.getScriptProperties();
    const master = kdQuotaMaster_(props);
    const charges = master.getSheetByName(KD_PROVIDER_CHARGES);
    const journal = master.getSheetByName(KD_ACCOUNTS_JOURNAL);
    const links = new Map();
    if (journal && journal.getLastRow() > 1 && kdHasScanJournalColumns_(journal)) {
      for (const row of journal.getRange(2, 1, journal.getLastRow() - 1, 10).getValues()) {
        if (String(row[3]) === body.studentId && row[8] && row[9]) links.set(String(row[9]), row[8]);
      }
    }
    const indexed = new Map();
    if (charges && charges.getLastRow() > 1 && charges.getRange(1, 10).getDisplayValue() === 'תווים') {
      const rows = charges.getRange(2, 1, charges.getLastRow() - 1, 10).getValues();
      for (const [id, , kind, studentId, detail, , , , , count] of rows) {
        if (kdQuotaMappingId_(studentId) !== body.studentId) continue;
        if ((kind !== 'provider-charge' && kind !== 'provider-action') || !Number.isSafeInteger(count) || count < 0) continue;
        const [action, original] = String(detail).split(' · ');
        if (!/ת[יי]*מלול|הגה/.test(action)) continue;
        const aliases = new Set([kdScanJournalFilename_(original), /הגה/.test(action) ? '' : kdScanJournalFilename_(links.get(String(id)))]);
        for (const name of aliases) {
          if (!name || /^\d{9}(?:-\d+)?$/.test(name)) continue;
          const candidates = indexed.get(name) || [];
          candidates.push(count);
          indexed.set(name, candidates);
        }
      }
    }
    const files = body.files.filter(file => file && typeof file.id === 'string' && typeof file.name === 'string');
    const wanted = new Set(files.map(file => file.id));
    const byFile = new Map();
    if (/^[A-Za-z0-9_-]{10,200}$/.test(body.folderId || '')) {
      try {
        const config = hiSichosiMailConfig_(props);
        const mailCounts = new Map();
        let pageToken;
        do {
          const result = Drive.Files.list({
            q: "'" + body.folderId + "' in parents and trashed = false",
            fields: 'nextPageToken,files(id,description)', pageSize: 1000, pageToken,
            includeItemsFromAllDrives: true, supportsAllDrives: true,
          });
          for (const file of result.files || []) {
            if (!wanted.has(file.id)) continue;
            const marker = /^kitvei-hi-sichosi:([A-Za-z0-9_-]+):\d+(?:\ncharacters:(\d+))?$/.exec(file.description || '');
            if (!marker) continue;
            const [, messageId, storedCount] = marker;
            if (!mailCounts.has(messageId) && storedCount === undefined && mailCounts.size < 12 && config.email) {
              let count = null;
              try {
                const message = GmailApp.getMessageById(messageId);
                if (extractEmailAddress_(message.getFrom()) === config.email) {
                  const plain = message.getPlainBody();
                  const subjectId = hiSichosiSubjectId_(message.getSubject());
                  const bodyId = hiSichosiBodyStudentId_(plain);
                  if (bodyId !== null && (!subjectId || !bodyId || subjectId === bodyId) &&
                      (subjectId || bodyId) === body.studentId) count = hiSichosiCharactersFromMail_(plain);
                }
              } catch (error) {
                console.error('Hi Sichosi count could not be read.', error.name || 'Error');
              }
              mailCounts.set(messageId, count);
            }
            const count = storedCount === undefined ? mailCounts.get(messageId) : Number(storedCount);
            byFile.set(file.id, Number.isSafeInteger(count) ? { count, source: 'hi-sichosi' } : null);
            if (storedCount === undefined && Number.isSafeInteger(count)) {
              try {
                const driveFile = DriveApp.getFileById(file.id);
                if (driveFile.getDescription() === file.description) driveFile.setDescription(file.description + '\ncharacters:' + count);
              } catch (error) {
                console.error('Hi Sichosi historical count could not be cached.', error.name || 'Error');
              }
            }
          }
          pageToken = result.nextPageToken;
        } while (pageToken);
      } catch (error) {
        console.error('Drive transcription metadata could not be read.', error.name || 'Error');
      }
    }
    const counts = files.flatMap(file => {
      if (byFile.has(file.id)) return byFile.get(file.id) ? [{ id: file.id, ...byFile.get(file.id) }] : [];
      const name = kdScanJournalFilename_(file.name);
      const aliases = indexed.get(name) || indexed.get(name.replace(/\s*[-–—־:(]+\s*תמלול[\s_-]+ראשוני\)?$/i, ''));
      return aliases?.length === 1 ? [{ id: file.id, count: aliases[0], source: 'activity' }] : [];
    });
    return transcriptionJsonOutput_({ ok: true, metric: 'characters', counts });
  } catch (error) {
    return transcriptionJsonOutput_({ ok: false, error: error.message });
  }
}

function hiSichosiReplyNote_(text) {
  const lines = String(text || '').slice(0, 20000)
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').split(/\r?\n/);
  const notes = new Set();
  for (const line of lines) {
    const value = line.trim().replace(/^[-*•]+\s*/, '').replace(/\s+/g, ' ');
    if (!/^(?:הערות?\s*[:：]|שים לב[!:\s]|יתרת התווים נגמרה|התווים נגמרו|.*?עמודים[^.]{0,70}(?:לא פוענחו|לא תומללו)|.*?(?:הפענוח חלקי|לא הצלחנו לפענח|לא ניתן היה לפענח))/.test(value)) continue;
    const safe = value.replace(/https?:\/\/\S+/gi, '').replace(/\b[^\s@]+@[^\s@]+\.[^\s@]+\b/g, '')
      .replace(/\b\d{9}\b/g, '').trim();
    if (safe) notes.add(safe);
  }
  return [...notes].join('\n').slice(0, 1500);
}

function hiSichosiBodyStudentId_(text) {
  const ids = new Set([...String(text || '').matchAll(/(?:תעודת\s+זהות|ת[.״'׳"]\s*ז[.״'׳"]?)\s*[:：]?\s*(\d{9})(?!\d)/g)]
    .map(match => match[1]));
  return ids.size === 1 ? [...ids][0] : ids.size ? null : '';
}

function saveHiSichosiReplyNotice_(props, studentId, messageId, note, at) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(4000)) throw new Error('הגיליון מתעדכן.');
  try {
    const master = kdQuotaMaster_(props);
    const name = kdJournalStudentNames_(master).get(studentId);
    if (!name) return;
    const sheet = kdFeedbackSheetForWrite_(master);
    const hex = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'hi-sichosi:' + messageId + ':' + studentId)
      .map(byte => (byte & 255).toString(16).padStart(2, '0')).join('');
    const id = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20, 32)].join('-');
    const last = sheet.getLastRow();
    if (last > 1 && sheet.getRange(2, 1, last - 1, 1).createTextFinder(id).matchEntireCell(true).findNext()) return;
    kdValidateFeedbackHeaders_(sheet);
    if (!sheet.getRange(1, 12).getDisplayValue()) {
      sheet.getRange(1, 12, 1, 2).setValues([KD_FEEDBACK_COLUMNS.slice(11)]);
    }
    if (last === sheet.getMaxRows()) sheet.insertRowsAfter(last, 1);
    sheet.getRange(last + 1, 1, 1, KD_FEEDBACK_COLUMNS.length).setNumberFormat('@').setValues([
      [id, at, studentId, kdFeedbackCell_(name), 'הערה מהיא שיחתי', '',
        kdFeedbackCell_(note), at, '', at, '', 'notice', 'hi-sichosi:' + id],
    ]);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
}

function pollHiSichosiScanReplies(event) {
  const fired = event?.triggerUid;
  const props = PropertiesService.getScriptProperties();
  const lock = LockService.getUserLock();
  if (!lock.tryLock(25000)) {
    if (hiSichosiMailConfig_(props).enabled) scheduleHiSichosiPoll_(15000, fired);
    return;
  }
  let windows = [];
  try {
    const configuration = hiSichosiMailConfig_(props);
    if (!configuration.enabled || !configuration.email) return;
    windows = props.getKeys().filter(key => key.startsWith(HI_SICHOSI_SCAN)).map(key =>
      ({ key, ...JSON.parse(props.getProperty(key)) }));
    if (!windows.length) return;
    const start = Math.min(...windows.map(row => row.monitorFrom ?? row.sentAt));
    const notesEnabled = configuration.showReplyNotes === true;
    const duration = HI_SICHOSI_RESULT_WINDOW_MS;
    const query = 'from:' + configuration.email + (notesEnabled ? '' : ' has:attachment') + ' after:' + Math.floor(start / 1000);
    const folders = new Map();
    const seen = new Set();
    for (const thread of getAllThreads(query)) {
      for (const message of thread.getMessages()) {
        const messageId = message.getId();
        if (seen.has(messageId) || extractEmailAddress_(message.getFrom()) !== configuration.email) continue;
        const subject = message.getSubject();
        const subjectId = hiSichosiSubjectId_(subject);
        const text = message.getPlainBody();
        const bodyId = hiSichosiBodyStudentId_(text);
        if (bodyId === null || (!subjectId && /\d{9}/.test(subject)) || (subjectId && bodyId && subjectId !== bodyId)) continue;
        const studentId = subjectId || bodyId;
        const arrivedAt = message.getDate();
        const folderId = hiSichosiReplyFolder_(windows, studentId, arrivedAt.getTime(), duration);
        if (!folderId) continue;
        seen.add(messageId);
        try {
          const attachments = message.getAttachments({ includeInlineImages: false, includeAttachments: true });
          if (attachments.length) {
            if (!folders.has(folderId)) folders.set(folderId, DriveApp.getFolderById(folderId));
            attachments.forEach((attachment, index) =>
              saveHiSichosiReplyFile_(folders.get(folderId), attachment, messageId, index, studentId, hiSichosiCharactersFromMail_(text)));
          }
          if (notesEnabled && (attachments.some(item => /\.(?:docx?|pdf)$/i.test(item.getName())) ||
              /(?:פענוח כתב היד הושלם|יתרת התווים נגמרה|לא פוענח)/.test(subject + '\n' + text))) {
            const note = hiSichosiReplyNote_(text);
            if (note) saveHiSichosiReplyNotice_(props, studentId, messageId, note, arrivedAt.toISOString());
          }
        } catch (error) {
          console.error('Hi Sichosi result could not be saved.', error.name || 'Error');
        }
      }
    }
  } finally {
    try {
      const now = Date.now();
      const configuration = hiSichosiMailConfig_(props);
      const duration = HI_SICHOSI_RESULT_WINDOW_MS;
      const remaining = windows.filter(row => row.sentAt + duration > now);
      windows.filter(row => row.sentAt + duration <= now).forEach(row => props.deleteProperty(row.key));
      if (remaining.length && configuration.enabled) {
        const cadence = remaining.some(row => row.sentAt + HI_SICHOSI_WINDOW_MS > now)
          ? HI_SICHOSI_CHECK_MS : HI_SICHOSI_LATE_CHECK_MS;
        scheduleHiSichosiPoll_(Math.min(cadence, ...remaining.map(row => row.sentAt + duration - now)), fired);
      } else {
        props.deleteProperty(HI_SICHOSI_POLL_DUE);
        hiSichosiPollTriggers_().forEach(trigger => ScriptApp.deleteTrigger(trigger));
      }
    } finally {
      lock.releaseLock();
    }
  }
}
