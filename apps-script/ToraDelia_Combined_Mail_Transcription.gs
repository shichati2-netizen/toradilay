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
    // 1. חיבור לקובץ המאוחד וללשונית מיפוי תעודת זהות -> שם מלא.
    const spreadsheet = getCombinedToraDeliaSpreadsheet_();
    const sheet = getOrCreateHandwritingMappingTab_(spreadsheet);

    // 2. חיבור לדרייב ותוויות Gmail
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
    let writtenRows = 0;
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
        // כדי שלא ייכנסו בטעות למסלול הרישום הישן של קובצי Word.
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

          // 2. חילוץ השם מתוך המייל
          const rawPersonName = extractNameFromMessage(message);
          const parsedName = splitEmailNameToFirstAndLast(rawPersonName);

          Logger.log(
            'חולץ מהמייל עבור ת.ז ' + id + ': שם פרטי="' +
            parsedName.firstName + '", שם משפחה="' + parsedName.lastName + '"'
          );

          try {
            // 3. שמירת הקובץ בתיקייה בדרייב לפי 9 הספרות
            const destinationFolder = getOrCreateFolder(parentFolder, id);
            const created = saveAttachment(destinationFolder, wordFile);

            if (created) {
              savedFiles++;
              filesSavedInThread++;
            }

            // 4. שמירת הקשר בין תעודת הזהות לשם המלא בלשונית מיפוי כתב היד.
            const wasWritten = appendToHandwritingMappingIfNotExists(sheet, parsedName.firstName, parsedName.lastName, id);
            if (wasWritten) {
              writtenRows++;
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
        // כל קובצי ה-Word זוהו, נשמרו ונרשמו בשיטס בהצלחה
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
    Logger.log('שורות חדשות שנכתבו בשיטס: ' + writtenRows);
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


// ==================== כתיבה לגיליון Google Sheets ====================

function appendToHandwritingMappingIfNotExists(sheet, firstName, lastName, id) {
  const cleanId = String(id || '').replace(/\D/g, '');
  const fullName = [String(firstName || '').trim(), String(lastName || '').trim()]
    .filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  if (!/^\d{9}$/.test(cleanId) || !fullName) {
    Logger.log('לא נשמר מיפוי: תעודת זהות או שם מלא חסרים עבור ' + id);
    return false;
  }

  const lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    const existingRows = sheet.getRange(2, 1, lastRow - 1, 2).getDisplayValues();
    for (let i = 0; i < existingRows.length; i++) {
      if (String(existingRows[i][0] || '').replace(/\D/g, '') !== cleanId) continue;
      const oldName = String(existingRows[i][1] || '').replace(/\s+/g, ' ').trim();
      if (!oldName) {
        sheet.getRange(i + 2, 2).setValue(fullName);
        Logger.log('הושלם שם חסר עבור ת.ז ' + cleanId + ': ' + fullName);
        return true;
      }
      if (oldName !== fullName) {
        Logger.log('התנגשות מיפוי עבור ת.ז ' + cleanId + ': קיים "' + oldName + '" ונמצא "' + fullName + '". לא בוצע שינוי.');
      } else {
        Logger.log('ת.ז ' + cleanId + ' כבר ממופה ל-' + fullName + ' (לא נוספה שורה כפולה).');
      }
      return false;
    }
  }

  sheet.appendRow([cleanId, fullName]);
  Logger.log('נוסף מיפוי ת.ז לשם: [' + cleanId + ' -> ' + fullName + ']');
  return true;
}


// ==================== חילוץ ופיצול שם מתוך המייל ====================

function splitEmailNameToFirstAndLast(extractedName) {
  if (!extractedName) {
    return { firstName: '', lastName: '' };
  }

  const cleaned = cleanExtractedName(extractedName);
  const parts = cleaned.split(/\s+/).filter(Boolean);

  if (parts.length === 0) {
    return { firstName: '', lastName: '' };
  }

  if (parts.length === 1) {
    return { firstName: parts[0], lastName: '' };
  }

  // במייל סדר המילים הוא: שם משפחה ולאחריו שם פרטי
  const lastName = parts[0];
  const firstName = parts.slice(1).join(' ');

  return {
    firstName: firstName,
    lastName: lastName
  };
}


function extractNameFromMessage(message) {
  const sources = [
    message.getBody(),
    message.getPlainBody(),
    message.getSubject()
  ];

  for (let i = 0; i < sources.length; i++) {
    const text = htmlToText(sources[i]);

    const match = text.match(
      /בתיקייה\s+של\s+(.+?)(?=\s*(?:,|;|[.!?]|ממש\s+כמו|כמו\s+בעבודה|$))/i
    );

    if (match && match[1]) {
      const name = cleanExtractedName(match[1]);
      if (name) {
        return name;
      }
    }
  }

  return null;
}


function cleanExtractedName(value) {
  return String(value || '')
    // הסרת כותרות, תפקידים וכינויים
    .replace(/^(מר|גב'|גברת|עו"ד|עו״ד|רו"ח|רו״ח|ד"ר|ד״ר|פרופ'|פרופסור|הרב)\s+/i, '')
    // הסרת סוגריים ותוכנם
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    // הסרת מירכאות וגרשיים
    .replace(/[\"'״׳“”‘’`]/g, '')
    // מנקים סימני פיסוק שנשארו בקצוות
    .replace(/^[.,;:!?—–־\s-]+|[.,;:!?—–־\s-]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}


function htmlToText(value) {
  return String(value || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\s*br\b[^>]*>/gi, ' ')
    .replace(/<\/(p|div|td|tr|li|h[1-6])\s*>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;|&#xA0;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, function (match, number) {
      return String.fromCharCode(Number(number));
    })
    .replace(/&#x([0-9a-f]+);/gi, function (match, hex) {
      return String.fromCharCode(parseInt(hex, 16));
    })
    .replace(/[\u200e\u200f\u00a0]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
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
    processHandwritingReplies_();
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

        attachments.forEach(function(attachment) {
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


// Called under the script lock shared by the reply processors. A direct
// In-Reply-To match identifies the originating scan even in a shared Gmail thread.
function processHandwritingReplies_() {
  const properties = PropertiesService.getScriptProperties().getProperties();
  Object.keys(properties).filter(function(key) {
    return key.indexOf(TRANSCRIPTION_STATUS_PREFIX) === 0;
  }).forEach(function(key) {
    const requestId = key.slice(TRANSCRIPTION_STATUS_PREFIX.length);
    try {
      const record = JSON.parse(properties[key]);
      const request = record.request;
      if (record.status !== 'pending' || !request || request.kind !== 'handwriting' ||
          !request.sentMessageId || !request.handwritingReplySender || !request.purpose) return;

      const sent = GmailApp.getMessageById(request.sentMessageId);
      if (!sent) return;
      const messageId = String(sent.getHeader('Message-ID') || '').trim();
      if (!messageId) return;
      const replies = sent.getThread().getMessages();
      for (const reply of replies) {
        if (reply.getId() === request.sentMessageId ||
            extractEmailAddress_(reply.getFrom()) !== request.handwritingReplySender ||
            String(reply.getHeader('In-Reply-To') || '').trim() !== messageId) continue;
        const attachments = reply.getAttachments({ includeInlineImages: false, includeAttachments: true });
        const results = attachments.filter(function(attachment) {
          return scanResultExtension_(attachment, request.purpose) !== '';
        });
        if (results.length !== 1) continue;
        const result = storeHandwritingReply_(requestId, request, results[0]);
        saveTranscriptionReplyStatus_(requestId, {
          status: 'completed',
          savedFileNames: [result.getName()],
          savedFileId: result.getId()
        });
        break;
      }
    } catch (error) {
      Logger.log('שמירת תוצאת סריקה תיבדק שוב: ' + requestId + ' (' +
        (error && error.message ? error.message : String(error)) + ')');
    }
  });
}

function scanResultExtension_(attachment, purpose) {
  const name = String(attachment.getName() || '');
  const extension = (name.match(/\.(docx?|pdf)$/i) || [])[1];
  if (!extension || attachment.getSize() <= 0) return '';
  const type = extension.toLowerCase();
  if (purpose === 'proofread' && type === 'pdf') return type;
  if (purpose === 'initial' && (type === 'doc' || type === 'docx')) return type;
  return '';
}

function storeHandwritingReply_(requestId, request, attachment) {
  const proofread = request.purpose === 'proofread';
  const extension = scanResultExtension_(attachment, request.purpose);
  const bytes = attachment.getBytes();
  const signature = bytes.slice(0, 8).map(function(byte) { return byte & 255; });
  const signatures = {
    pdf: [37, 80, 68, 70, 45],
    doc: [208, 207, 17, 224, 161, 177, 26, 225],
    docx: [80, 75, 3, 4]
  };
  if (!extension || !signatures[extension].every(function(byte, index) { return byte === signature[index]; })) {
    throw new Error('קובץ התוצאה אינו תואם לפורמט הצפוי.');
  }

  const folder = DriveApp.getFolderById(request.folderId);
  const baseName = (proofread
    ? request.targetFileName.replace(/\.[^.]+$/, '')
      .replace(/\s*(?:[-_–—]\s*)?(?:סריקה|תמלול\s*ראשוני|הגהה(?:\s*\d+)?)\s*$/i, '')
    : request.targetFileName).replace(/[\s_-]+$/g, '').trim();
  if (!baseName) throw new Error('שם המסמך בבקשת הסריקה חסר.');

  const marker = 'Kinyan Daat scan request: ' + requestId;
  const stagingName = '.kinyan-daat-' + requestId + '.pending';
  const files = folder.getFiles();
  let latestVersion = 0;
  let initialVersionExists = false;
  let result = null;
  while (files.hasNext()) {
    const file = files.next();
    const name = file.getName();
    if (name === stagingName) {
      result = file;
      continue;
    }
    const version = name.match(/^(.*?)\s*(?:[-_–—]\s*)?הגהה\s*(\d*)\.pdf$/i);
    const sameDocumentVersion = version && version[1].trim().toLowerCase() === baseName.toLowerCase();
    const initialVersion = /\.docx?$/i.test(name) &&
      name.replace(/\.docx?$/i, '').toLowerCase() === (baseName + ' - תמלול ראשוני').toLowerCase();
    if (!sameDocumentVersion && !initialVersion) continue;
    if (file.getDescription() === marker) return file;
    if (sameDocumentVersion) latestVersion = Math.max(latestVersion, Number(version[2] || 0));
    if (initialVersion) initialVersionExists = true;
  }
  if (!proofread && initialVersionExists) throw new Error('כבר קיים תמלול ראשוני בשם זה.');

  const targetName = baseName + (proofread ? ' - הגהה ' + (latestVersion + 1) : ' - תמלול ראשוני') + '.' + extension;
  if (!result) {
    const mimeTypes = {
      pdf: 'application/pdf',
      doc: 'application/msword',
      docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    };
    result = folder.createFile(Utilities.newBlob(bytes, mimeTypes[extension], stagingName));
  }
  result.setDescription(marker);
  result.setName(targetName);
  return result;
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


function handleTranscriptionSend_(body) {
  if (!isAuthorizedTranscriptionToken_(body.token)) {
    return transcriptionJsonOutput_({ ok: false, error: 'מפתח החיבור אינו תקין.' });
  }

  // Use a user-level lock for outgoing submissions. Background Gmail/Drive
  // processors use the script lock, so their scheduled work cannot block sending.
  // The user lock still serializes simultaneous send requests from this Web App.
  const lock = LockService.getUserLock();
  if (!lock.tryLock(15000)) {
    return transcriptionJsonOutput_({
      ok: false,
      error: 'בקשת תמלול אחרת עדיין נשלחת. המתן כמה שניות ונסה שוב.'
    });
  }

  try {
    const requestId = String(body.requestId || '').trim().toLowerCase();
    const studentId = String(body.studentId || '').replace(/\D/g, '');
    const kind = String(body.kind || '');
    const model = String(body.model || '');
    const recipient = normalizeRecipientEmail_(body.recipient);
    const folderId = String(body.folderId || '').slice(0, 200);
    const folderName = String(body.folderName || studentId).slice(0, 160);
    // Keep request metadata for a future verified reply-correlation flow.
    // Do not put these values in the OCR email until the provider contract is confirmed.
    const purpose = body.purpose === 'initial' || body.purpose === 'proofread'
      ? body.purpose : '';
    const targetFileId = String(body.targetFileId || '').slice(0, 200);
    const targetFileName = String(body.targetFileName || '').slice(0, 160);
    const attachmentsInput = Array.isArray(body.attachments) ? body.attachments : [];

    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(requestId)) {
      return transcriptionJsonOutput_({ ok: false, error: 'מזהה בקשה לא תקין.' });
    }
    if (!/^\d{9}$/.test(studentId)) {
      return transcriptionJsonOutput_({ ok: false, error: 'מספר תעודת הזהות אינו תקין.' });
    }
    let replySenders;
    try {
      replySenders = saveTranscriptionReplySenders_(body.replySenders);
    } catch (configError) {
      return transcriptionJsonOutput_({
        ok: false,
        error: configError && configError.message
          ? String(configError.message).slice(0, 500)
          : 'לא ניתן לשמור את כתובות המודלים שהגיעו מ-ToraDelia.'
      });
    }
    if (kind !== 'audio' && kind !== 'handwriting') {
      return transcriptionJsonOutput_({ ok: false, error: 'סוג התמלול אינו תקין.' });
    }
    if (model !== 'model1' && model !== 'model2') {
      return transcriptionJsonOutput_({ ok: false, error: 'המודל שנבחר אינו תקין.' });
    }
    // Pass the configured destination address directly to GmailApp without rewriting it.
    if (attachmentsInput.length < 1 || attachmentsInput.length > 20) {
      return transcriptionJsonOutput_({ ok: false, error: 'יש לצרף בין קובץ אחד ל-20 קבצים.' });
    }

    const properties = PropertiesService.getScriptProperties();
    const sentKey = transcriptionSentKey_(requestId);
    const existing = properties.getProperty(sentKey);
    if (existing) {
      return transcriptionJsonOutput_({
        ok: true,
        duplicate: true,
        requestId: requestId,
        status: 'pending'
      });
    }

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
      return Utilities.newBlob(bytes, mimeType, filename);
    });

    // המייל נשלח ללא נושא וללא טקסט בגוף. רק הקבצים המצורפים נשלחים.
    const subject = '';
    const bodyText = '';

    const gmailSendStartedAt = Date.now();
    Logger.log(
      'ToraDelia mail send started: request=' + requestId +
      ', fileCount=' + attachments.length +
      ', totalBytes=' + totalBytes
    );
    const mailOptions = { attachments: attachments, name: 'שיחתי' };
    const scanRequest = kind === 'handwriting' && !!purpose;
    const configuredReplySender = model === 'model2' ? replySenders.handwritingModel2 : replySenders.handwritingModel1;
    const handwritingReplySender = scanRequest && /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(configuredReplySender) &&
      configuredReplySender !== replySenders.audioModel1 && configuredReplySender !== replySenders.audioModel2
      ? configuredReplySender : '';
    let sentMessageId = '';
    if (handwritingReplySender) {
      const sent = GmailApp.createDraft(recipient, subject, bodyText, mailOptions).send();
      sentMessageId = sent.getId();
    } else {
      GmailApp.sendEmail(recipient, subject, bodyText, mailOptions);
    }
    Logger.log(
      'ToraDelia mail send completed: request=' + requestId +
      ', elapsedMs=' + (Date.now() - gmailSendStartedAt)
    );

    properties.setProperty(sentKey, new Date().toISOString());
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
        recipient: recipient,
        handwritingReplySender: handwritingReplySender,
        sentMessageId: sentMessageId,
        createdAt: new Date().toISOString()
      }
    });
    return transcriptionJsonOutput_({
      ok: true,
      requestId: requestId,
      status: 'pending',
      recipient: recipient
    });
  } catch (error) {
    return transcriptionJsonOutput_({
      ok: false,
      error: error && error.message ? String(error.message).slice(0, 500) : 'שליחת המייל נכשלה.'
    });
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
      savedFileId: status.savedFileId || undefined,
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
  if (value.savedFileId) record.savedFileId = String(value.savedFileId).slice(0, 200);
  if (value.request && typeof value.request === 'object' || existingRequest) {
    const request = value.request && typeof value.request === 'object' ? value.request : existingRequest;
    record.request = {
      kind: String(request.kind || '').slice(0, 30),
      model: String(request.model || '').slice(0, 30),
      purpose: request.purpose === 'initial' || request.purpose === 'proofread' ? request.purpose : '',
      studentId: String(request.studentId || '').replace(/\D/g, '').slice(0, 9),
      folderId: String(request.folderId || '').slice(0, 200),
      folderName: String(request.folderName || '').slice(0, 160),
      targetFileId: String(request.targetFileId || '').slice(0, 200),
      targetFileName: String(request.targetFileName || '').slice(0, 160),
      recipient: String(request.recipient || '').slice(0, 254),
      handwritingReplySender: String(request.handwritingReplySender || '').slice(0, 254),
      sentMessageId: String(request.sentMessageId || '').slice(0, 200),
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
  const senders = getTranscriptionReplySenderMap_();
  return !!sender && !!senders && Object.keys(senders).some(function(key) {
    return senders[key] === sender;
  });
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
