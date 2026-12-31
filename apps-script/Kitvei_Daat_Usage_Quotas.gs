const KD_QUOTA_CONFIG = 'KD_CHARACTER_QUOTA_CONFIG_V3';
const KD_QUOTA_REPORT = 'KD_QUOTA_REPORT_ID_V1';
const KD_QUOTA_SYNC = 'KD_CHARACTER_QUOTA_SYNC_V18';
const KD_PROVIDER_CHARGES = 'חיובי ספק לפי עבודה';
const KD_PROVIDER_BALANCE = 'יתרת ספק לפי חודש עברי';
const KD_PROVIDER_DETAILED_SOURCE = 'KD_PROVIDER_DETAILED_SOURCE';
const KD_CREDIT_RESET = 'KD_CREDIT_RESET_V1';
const KD_CREDIT_RESET_SHEET = 'נקודות ייחוס לאיפוס קרדיטים';
const KD_QUOTA_OVERVIEW = 'סיכום מכסות ושימוש';
const KD_CREDIT_DETAIL = 'מכסות לפי תלמיד - קרדיטים';
const KD_CREDIT_MONTHLY = 'סיכום מכסות חודשי - קרדיטים';
const KD_CREDIT_SOURCE_MONTHS = 'שימוש לפי חודש - מקור';
const KD_CREDIT_SOURCE_STUDENTS = 'שימוש לפי תלמיד - כל הזמן';
const KD_CREDIT_OVERRIDES = 'מכסות אישיות בקרדיטים';
const KD_QUOTA_HISTORY = 'היסטוריית שימוש לפי בחור';
const KD_QUOTA_BACKUP_FOLDER = 'KD_QUOTA_BACKUP_FOLDER';
const KD_QUOTA_BACKUP_DATE = 'KD_QUOTA_BACKUP_DATE';
const KD_QUOTA_GREGORIAN_LEDGER = 'בסיס לסנכרון דוח לועזי';
const KD_QUOTA_DETAIL = 'מכסות תווים לפי תלמיד';
const KD_QUOTA_MONTHLY = 'סיכום מכסות תווים חודשי';
const KD_QUOTA_SETTINGS = 'הגדרות התראות מכסה';
const KD_QUOTA_MAIL = 'יומן התראות מכסה';
const KD_QUOTA_OVERRIDES = 'מכסות אישיות לפי חודש';
const KD_QUOTA_EDIT = 'KD_QUOTA_EDIT_';
const KD_QUOTA_FORM_CONFIG = 'KD_QUOTA_FORM_CONFIG';
const KD_QUOTA_REPLACEMENT_FORM = 'KD_QUOTA_REPLACEMENT_FORM';
const KD_QUOTA_PREVIOUS_FORM = 'KD_QUOTA_PREVIOUS_FORM:';
const KD_QUOTA_FORM_EDIT = 'KD_QUOTA_FORM_EDIT_';
const KD_QUOTA_PENDING = 'KD_QUOTA_ACCEPTED_';
const KD_CHARACTERS_PER_UNIT = 1000;
const KD_CREDITS_PER_UNIT = 1.5;
const KD_MILLICREDITS_PER_CREDIT = 1000;
const KD_CREDIT_PURCHASES_SHEET = 'רכישת קרדיטים לפי חודש';
const KD_MONTHLY_PACKAGE_BEFORE_VAT_SHEKELS = 1100;
const KD_MONTHLY_PACKAGE_VAT_RATE = 0.18;
const KD_MONTHLY_PACKAGE_SHEKELS = Number((KD_MONTHLY_PACKAGE_BEFORE_VAT_SHEKELS * (1 + KD_MONTHLY_PACKAGE_VAT_RATE)).toFixed(2));
const KD_MONTHLY_PACKAGE_CREDITS = 1500;
const KD_REPORT_MONEY_HEADERS = ['עלות שימוש בש״ח', 'יתרה בש״ח'];
const KD_MONEY_REPORT_SCHEMA = 5;
const KD_MONTHLY_GIFT_CREDITS = 5;
const KD_MONTHLY_CARRYOVER_MONTH = '5787-04';
const KD_MONTHLY_CARRYOVER_CREDITS = 2.29;
const KD_REPORT_STUDENT_BASELINES = 'KD_REPORT_STUDENT_BASELINES';
const KD_DECLARATION_ACCOUNT_BLOCK = 'KD_DECLARATION_ACCOUNT_BLOCK_';
const KD_CREDITS_USED_HEADER = 'קרדיטים שנוצלו';
const KD_CREDITS_REMAINING_HEADER = 'קרדיטים שנותרו';
// Keep provider snapshots and reset baselines in thousandths of a credit.
function kdCreditCharacters_(milliCredits) {
  return Math.round(milliCredits / KD_CREDITS_PER_UNIT);
}
function kdQuotaFromStorage_(value, settings) {
  if (!kdCreditMode_(settings)) return kdValidateQuotaUnits_(value);
  if (!Number.isFinite(value) || value < 0) throw new Error('מכסה לא תקינה במקור הנתונים.');
  return kdValidateQuotaUnits_(Math.round(value * 1000 / KD_CREDITS_PER_UNIT) / 1000);
}
function kdQuotaToStorage_(units, settings) {
  return kdCreditMode_(settings) ? Math.round(units * 1000) * KD_CREDITS_PER_UNIT / 1000 : units;
}
function kdConvertedUsage_(parsed) {
  const converted = new Map();
  parsed.forEach(function(rows, month) {
    converted.set(month, rows.map(function(row) { return [row[0], kdCreditCharacters_(row[1])]; }));
  });
  return converted;
}
const KD_HEBREW_MONTHS = ['תשרי', 'חשוון', 'כסלו', 'טבת', 'שבט', 'אדר א', 'אדר', 'ניסן', 'אייר',
  'סיוון', 'תמוז', 'אב', 'אלול'];
const KD_GREGORIAN_MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט',
  'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
const KD_ENGLISH_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august',
  'september', 'october', 'november', 'december'];

function kdCreditMode_(settings) {
  return settings.usageBasis === 'credits';
}

function kdQuotaMaster_(props) {
  const id = props.getProperty(TORADELIA_MASTER_SHEET_PROPERTY);
  const reportId = props.getProperty(KD_QUOTA_REPORT);
  if (id && id === reportId) {
    throw new Error('הגיליון הראשי ועותק השיתוף מוגדרים לאותו קובץ. הגדר את TORADELIA_MASTER_SPREADSHEET_ID לגיליון הראשי.');
  }
  const book = id ? SpreadsheetApp.openById(id) : null;
  const mapping = book?.getSheetByName(TORADELIA_HANDWRITING_MAPPING_TAB);
  const headers = mapping ? mapping.getRange('A1:B1').getDisplayValues()[0] : [];
  if (headers[0]?.trim() !== 'תעודת זהות' || headers[1]?.trim() !== 'שם מלא') {
    throw new Error('לא זוהה הגיליון הראשי. ב־Script Properties הגדר TORADELIA_MASTER_SPREADSHEET_ID למזהה של הגיליון עם מיפוי תמלול כתב יד.');
  }
  return book;
}

function kdQuotaShareId_(props, master, settings) {
  const reportId = props.getProperty(KD_QUOTA_REPORT);
  if (reportId && reportId === master.getId()) throw new Error('עותק השיתוף חייב להיות בקובץ נפרד מהגיליון הראשי.');
  if (reportId && reportId === settings.sourceId) throw new Error('קובץ מקור הנתונים ועותק השיתוף חייבים להיות קבצים נפרדים.');
  return reportId;
}

/**
 * Run manually after verifying both IDs. Preserves management tabs in the primary workbook before removal from the share.
 */
function repairKitveiDaatSharedQuotaReport() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const props = PropertiesService.getScriptProperties();
    const master = kdQuotaMaster_(props);
    const reportId = kdQuotaShareId_(props, master, kdQuotaConfig_(props));
    if (!reportId) throw new Error('עותק השיתוף טרם הוגדר.');
    const report = SpreadsheetApp.openById(reportId);
    const privateNames = new Set([KD_QUOTA_SETTINGS, 'הגדרות דוח חודשי', KD_QUOTA_MAIL, KD_QUOTA_HISTORY, KD_QUOTA_OVERRIDES, KD_CREDIT_OVERRIDES,
      KD_QUOTA_GREGORIAN_LEDGER, TORADELIA_HANDWRITING_MAPPING_TAB, TORADELIA_CODES_TAB]);
    const tabs = report.getSheets().filter(function(tab) { return privateNames.has(tab.getName()); });
    if (!tabs.length) {
      Logger.log('לא נמצאו לשוניות ניהול בעותק השיתוף.');
      return [];
    }
    if (![KD_QUOTA_DETAIL, KD_QUOTA_MONTHLY, KD_CREDIT_DETAIL, KD_CREDIT_MONTHLY, 'מכסות לפי תלמיד', 'סיכום שימוש חודשי']
      .some(function(name) { return report.getSheetByName(name); })) {
      throw new Error('לא נמצאה בעותק לשונית נתוני שימוש. ודא שהוגדר קובץ השיתוף הנכון.');
    }

    const moved = [];
    tabs.forEach(function(tab) {
      const name = tab.getName();
      const main = master.getSheetByName(name);
      const archiveName = 'הועבר מעותק השיתוף - ' + name + ' - ' + tab.getSheetId();
      let destination = main ? archiveName : name;
      let sequence = 1;
      const fingerprint = (sheet) => {
        const range = sheet.getDataRange();
        return JSON.stringify([range.getValues(), range.getFormulas()]);
      };
      const before = fingerprint(tab);
      while (master.getSheetByName(destination) && fingerprint(master.getSheetByName(destination)) !== before) {
        destination = archiveName + ' - ' + sequence++;
      }
      const archived = master.getSheetByName(destination) || tab.copyTo(master).setName(destination);
      SpreadsheetApp.flush();
      if (fingerprint(archived) !== before) {
        throw new Error('העתקת הלשונית לא הושלמה: ' + name);
      }
      if (main && name === KD_QUOTA_SETTINGS && !kdReadQuotaRecipients_(main).length) {
        const recipients = kdReadQuotaRecipients_(archived);
        if (recipients.length) kdSaveQuotaRecipients_(main, recipients.join('\n'), []);
      }
      SpreadsheetApp.flush();
      report.deleteSheet(tab);
      moved.push(destination);
    });
    props.deleteProperty(KD_QUOTA_SYNC);
    Logger.log('לשוניות שנשמרו בגיליון הראשי: ' + moved.join(', '));
    return moved;
  } finally {
    lock.releaseLock();
  }
}

const KD_SCAN_OVERAGE = 'KD_SCAN_OVERAGE:';
const KD_SCAN_OVERAGE_PAYMENT = 'KD_SCAN_OVERAGE_PAYMENT:';
const KD_VERIFIED_TOPUP_ALERT = 'הטענה נקלטה';
const KD_SCAN_DECLARATION_CONTROL = 'ניהול הצהרות תשלום';
const KD_SCAN_BLOCK_DETAIL = 'שליחת סריקות והגהות נחסמה לאחר בדיקת הצהרת תשלום';

function kdScanOverageReviews_(props) {
  return Object.entries(props.getProperties()).filter(([key]) => key.startsWith(KD_SCAN_OVERAGE))
    .map(([key, value]) => Object.assign({ id: key.slice(KD_SCAN_OVERAGE.length) }, JSON.parse(value)));
}

// Sheet editors can revoke a declaration, but this operation never changes a manual block.
function kdSyncScanDeclarationControls_(props, master, month) {
  const reviews = kdScanOverageReviews_(props).filter(review => review.month === month);
  let sheet = master.getSheetByName(KD_SCAN_DECLARATION_CONTROL);
  if (!sheet && !reviews.length) return;
  if (!sheet) sheet = master.insertSheet(KD_SCAN_DECLARATION_CONTROL);
  if (!sheet.getLastRow()) {
    sheet.setRightToLeft(true).setFrozenRows(1);
    sheet.getRange('A:E').setNumberFormat('@');
    sheet.appendRow(['מזהה הצהרה', 'מועד הצהרה', 'שם תלמיד', 'תעודת זהות', 'חודש', 'בטל הצהרה', 'מצב']);
    sheet.hideColumns(1);
  } else if (sheet.getRange('F1').getValue() !== 'בטל הצהרה' || sheet.getRange('G1').getValue() !== 'מצב') {
    throw new Error('כותרות גיליון ניהול הצהרות התשלום אינן תקינות.');
  }
  const rows = sheet.getLastRow() > 1 ? sheet.getRange(2, 1, sheet.getLastRow() - 1, 7).getValues() : [];
  const byId = new Map();
  reviews.forEach(review => {
    if (!review.controlId) {
      review.controlId = Utilities.getUuid();
      props.setProperty(KD_SCAN_OVERAGE + review.id, JSON.stringify(review));
    }
    byId.set(review.controlId, review);
  });

  const existing = new Set();
  rows.forEach(([id, at, name, studentId, period, requested, status], index) => {
    if (!id) return;
    existing.add(id);
    const review = byId.get(id);
    if (review && requested === true && !review.revokedAt) {
      review.revokedAt = new Date().toISOString();
      props.setProperty(KD_SCAN_OVERAGE + review.id, JSON.stringify(review));
      kdQueueAccountEvent_(props, 'revoke:' + review.controlId, 'scan-overage-revoked', {
        studentId: review.studentId, detail: 'הצהרת התשלום בוטלה מגיליון הניהול'
      }, review.revokedAt);
    }
    const nextStatus = review?.revokedAt ? 'בוטלה' :
      review ? 'פעילה' : status === 'בוטלה' ? status : 'אינה פעילה';
    if (requested === true || nextStatus !== status) {
      sheet.getRange(index + 2, 6, 1, 2).setValues([[false, nextStatus]]);
    }
  });
  const missing = reviews.filter(review => !existing.has(review.controlId));
  if (missing.length) {
    const start = sheet.getLastRow() + 1;
    const end = start + missing.length - 1;
    if (end > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), end - sheet.getMaxRows());
    sheet.getRange(start, 1, missing.length, 7).setValues(missing.map(review => [
      review.controlId, review.at, kdSafeCell_(review.name), review.studentId, kdMonthLabel_(review.month),
      false, review.revokedAt ? 'בוטלה' : 'פעילה'
    ]));
    sheet.getRange(start, 6, missing.length, 1).insertCheckboxes();
  }
}

function kdScanDeclarationBlockHistory_(master, reviews) {
  const sheet = master.getSheetByName(KD_PAYMENT_JOURNAL);
  if (!sheet || sheet.getLastRow() < 2) return [];
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 6).getValues();
  const revoked = new Map();
  function recordRevocation(studentId, at) {
    const id = kdQuotaMappingId_(studentId);
    const time = new Date(at).getTime();
    if (id && Number.isFinite(time) && time > (revoked.get(id) ?? -Infinity)) revoked.set(id, time);
  }
  rows.forEach(([, at, kind, studentId]) => {
    if (kind === 'ביטול הצהרת תשלום') recordRevocation(studentId, at);
  });
  reviews.forEach(review => {
    if (review.revokedAt) recordRevocation(review.studentId, review.revokedAt);
  });

  // Some older rows retained the cancellation status only in the control tab.
  // A later declaration starts a fresh alert even if the old journal row was removed.
  const controls = master.getSheetByName(KD_SCAN_DECLARATION_CONTROL);
  const controlRows = controls && controls.getLastRow() > 1
    ? controls.getRange(2, 1, controls.getLastRow() - 1, 7).getValues() : [];
  const byStudent = new Map();
  controlRows.forEach(([id, at, , studentId, , , status]) => {
    const student = kdQuotaMappingId_(studentId);
    const time = new Date(at).getTime();
    if (!id || !student || !Number.isFinite(time) || !['פעילה', 'בוטלה', 'אינה פעילה'].includes(status)) return;
    const entries = byStudent.get(student) || [];
    entries.push({ time, revoked: status === 'בוטלה' });
    byStudent.set(student, entries);
  });
  const freshDeclaration = new Map();
  for (const [student, entries] of byStudent) {
    entries.sort((a, b) => a.time - b.time);
    let lastCancellation = -1;
    entries.forEach((entry, index) => { if (entry.revoked) lastCancellation = index; });
    if (lastCancellation >= 0) {
      freshDeclaration.set(student, entries[lastCancellation + 1]?.time ?? Infinity);
    }
  }
  return rows.filter(([, at, , studentId, , detail]) => {
    if (detail !== KD_SCAN_BLOCK_DETAIL) return false;
    const student = kdQuotaMappingId_(studentId);
    const time = new Date(at).getTime();
    return time > (revoked.get(student) ?? -Infinity) && time >= (freshDeclaration.get(student) ?? -Infinity);
  })
    .map(([id, at, kind, studentId, name]) => ({ id, at, name, studentId: kdQuotaMappingId_(studentId) }))
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
}

const KD_SCAN_BLOCK_FORM = 'KD_SCAN_BLOCK_FORM_V1';
const KD_SCAN_BLOCK_FORM_HANDLER = 'applyKitveiDaatScanBlockFormResponse';
const KD_SCAN_BLOCK_CONFIRM = 'אשר';

function prepareKitveiDaatScanBlockForm() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const props = PropertiesService.getScriptProperties();
    const config = JSON.parse(props.getProperty(KD_SCAN_BLOCK_FORM) || '{}');
    const form = config.id ? FormApp.openById(config.id) : FormApp.create('כתבי דעת – אישור חסימת שליחה', false);
    config.id = form.getId();
    props.setProperty(KD_SCAN_BLOCK_FORM, JSON.stringify(config));
    form.setDescription('פתחו את הטופס מקישור ההצהרה במייל. כדי לחסום שליחת סריקות והגהות, בחרו ״אשר״ ולחצו ״שלח״.')
      .setAllowResponseEdits(false).setPublishingSummary(false)
      .setConfirmationMessage('הבקשה התקבלה. אם הקוד תקף וההתראה עדיין פתוחה, שליחת סריקות והגהות תיחסם.');
    const code = config.codeId ? form.getItemById(config.codeId).asTextItem() :
      (form.getItems(FormApp.ItemType.TEXT).find(item => item.getTitle() === 'קוד חסימה')?.asTextItem() || form.addTextItem());
    code.setTitle('קוד חסימה').setRequired(true)
      .setValidation(FormApp.createTextValidation().requireTextMatchesPattern('^[a-f0-9]{64}$').build());
    config.codeId = code.getId();
    props.setProperty(KD_SCAN_BLOCK_FORM, JSON.stringify(config));
    const choice = config.confirmId ? form.getItemById(config.confirmId).asMultipleChoiceItem() :
      (form.getItems(FormApp.ItemType.MULTIPLE_CHOICE).find(item => item.getTitle() === 'אישור חסימת שליחה')?.asMultipleChoiceItem() || form.addMultipleChoiceItem());
    choice.setTitle('אישור חסימת שליחה').setChoiceValues([KD_SCAN_BLOCK_CONFIRM]).setRequired(true);
    config.confirmId = choice.getId();
    props.setProperty(KD_SCAN_BLOCK_FORM, JSON.stringify(config));
    if (!ScriptApp.getProjectTriggers().some(trigger =>
      trigger.getHandlerFunction() === KD_SCAN_BLOCK_FORM_HANDLER && trigger.getTriggerSourceId() === config.id)) {
      ScriptApp.newTrigger(KD_SCAN_BLOCK_FORM_HANDLER).forForm(form).onFormSubmit().create();
    }
    Logger.log('פתח את הטופס ופרסם אותו לנמעני ההתראות: ' + form.getEditUrl());
    return form.getEditUrl();
  } finally {
    lock.releaseLock();
  }
}

function kdScanBlockFormLink_(props, token) {
  const config = JSON.parse(props.getProperty(KD_SCAN_BLOCK_FORM) || '{}');
  if (!config.id || !Number.isInteger(config.codeId) || !Number.isInteger(config.confirmId)) return '';
  try {
    const form = FormApp.openById(config.id);
    if ((form.supportsAdvancedResponderPermissions() && !form.isPublished()) || !form.isAcceptingResponses()) return '';
    const code = form.getItemById(config.codeId).asTextItem();
    return form.createResponse().withItemResponse(code.createResponse(token)).toPrefilledUrl();
  } catch (error) {
    console.error('Kitvei Daat scan block form:', error.message);
    return '';
  }
}

function applyKitveiDaatScanBlockFormResponse(event) {
  if (!event?.source || !event.response) return;
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const props = PropertiesService.getScriptProperties();
    const config = JSON.parse(props.getProperty(KD_SCAN_BLOCK_FORM) || '{}');
    if (event.source.getId() !== config.id) return;
    const responses = new Map(event.response.getItemResponses().map(answer =>
      [answer.getItem().getId(), String(answer.getResponse()).trim()]));
    const code = responses.get(config.codeId);
    if (!/^[a-f0-9]{64}$/.test(code || '') || responses.get(config.confirmId) !== KD_SCAN_BLOCK_CONFIRM) return;
    const review = kdActiveScanBlockReview_(props, code);
    if (review && !review.resolved) kdResolveScanOverage_(props, kdQuotaMaster_(props), review, true);
  } finally {
    lock.releaseLock();
  }
}

function kdActiveScanBlockReview_(props, code) {
  if (!kdQuotaConfig_(props).requireScanOverageDeclaration) return null;
  const review = kdScanOverageReviews_(props).find(item => item.code === code);
  const issued = Date.parse(review?.at || '');
  return !review?.revokedAt && Number.isFinite(issued) && Date.now() - issued <= 30 * 86400000 ? review : null;
}

function kdNotifyScanOverage_(props, master, review) {
  if (review.mailSent || review.resolved || review.revokedAt) return;
  try {
    const recipients = kdReadQuotaRecipients_(kdQuotaSettingsSheet_(master));
    kdValidateQuotaRecipients_(recipients);
    if (!recipients.length) return;
    const blockUrl = kdScanBlockFormLink_(props, review.code);
    const subject = 'כתבי דעת — הצהרה על רכישת יחידות';
    const message = review.name + ' (' + review.studentId + ') הצהיר על רכישת יחידות בנדרים פלוס. הסריקה שוחררה לחודש ' +
      kdMonthLabel_(review.month) + '. יש לבדוק את התשלום מול נדרים פלוס.';
    const fallback = 'אפשר לחסום שליחה גם בתוכנה דרך ניהול מלא → התראות.';
    MailApp.sendEmail({
      to: recipients.join(','), subject: subject,
      body: message + (blockUrl ? '\n\nלאישור החסימה: ' + blockUrl : '') + '\n\n' + fallback,
      htmlBody: '<div dir="rtl"><p>' + kdQuotaHtml_(message) + '</p>' +
        (blockUrl ? '<p><a style="display:inline-block;background:#174c81;color:white;padding:9px 14px;border-radius:6px" href="' +
          kdQuotaHtml_(blockUrl) + '">חסום שליחת סריקות והגהות</a></p>' : '') +
        '<p>' + kdQuotaHtml_(fallback) + '</p></div>'
    });
    review.mailSent = true;
    props.setProperty(KD_SCAN_OVERAGE + review.id, JSON.stringify(review));
  } catch (error) {
    console.error('Kitvei Daat payment declaration notification:', error.message);
  }
}

function kdResolveScanOverage_(props, master, review, block) {
  if (review.resolved) return;
  if (block) {
    const mapping = master.getSheetByName(TORADELIA_HANDWRITING_MAPPING_TAB);
    const rows = mapping.getDataRange().getDisplayValues();
    const matching = rows.flatMap((row, index) => index > 0 && kdQuotaMappingId_(row[0]) === review.studentId ? [index + 1] : []);
    if (matching.length !== 1) throw new Error('לא נמצא שיוך יחיד לתלמיד. יש לבדוק את רשימת התלמידים.');
    const header = String(rows[0]?.[2] || '').trim();
    if (header && header !== 'חסימת כניסה') throw new Error('עמודת החסימה בגיליון אינה מזוהה.');
    if (!header) {
      if (rows.some(row => String(row[2] || '').trim())) throw new Error('העמודה המיועדת לחסימה כבר בשימוש.');
      mapping.getRange('C1').setValue('חסימת כניסה');
    }
    mapping.getRange(matching[0], 3).setValue('חסום');
    SpreadsheetApp.flush();
    props.setProperty(KD_DECLARATION_ACCOUNT_BLOCK + review.studentId, 'blocked');
  }
  review.resolved = block ? 'blocked' : 'reviewed';
  props.setProperty(KD_SCAN_OVERAGE + review.id, JSON.stringify(review));
  kdQueueAccountEvent_(props, Utilities.getUuid(), 'scan-overage-review', {
    studentId: review.studentId,
    detail: block ? KD_SCAN_BLOCK_DETAIL : 'הצהרת תשלום סומנה כנבדקה'
  });
}

function kdScanOverageBlockPage_(params, save) {
  const code = String(params?.code || '');
  if (!/^[0-9a-f]{64}$/.test(code)) return kdQuotaPage_('<p>קישור החסימה אינו תקין.</p>', 'בדיקת הצהרת תשלום');
  const props = PropertiesService.getScriptProperties();
  const lock = LockService.getScriptLock();
  try {
    if (!lock.tryLock(4000)) throw new Error('המערכת עסוקה. נסה שוב בעוד מספר רגעים.');
    try {
      const review = kdActiveScanBlockReview_(props, code);
      if (!review) {
        throw new Error('קישור החסימה אינו תקף. אפשר לבדוק את ההתראה דרך התוכנה.');
      }
      if (review.resolved) return kdQuotaPage_('<p>ההתראה כבר טופלה.</p>', 'בדיקת הצהרת תשלום');
      if (save) {
        kdResolveScanOverage_(props, kdQuotaMaster_(props), review, true);
        return kdQuotaPage_('<p>שליחת סריקות והגהות נחסמה לתלמיד.</p>', 'בדיקת הצהרת תשלום');
      }
      return kdQuotaPage_('<p>לחסום שליחת סריקות והגהות עבור ' + kdQuotaHtml_(review.name) +
        ' (' + kdQuotaHtml_(review.studentId) + ')?</p>' +
        '<form method="post" target="_top" action="' + kdQuotaHtml_(ScriptApp.getService().getUrl()) + '">' +
        '<input type="hidden" name="action" value="quota-overage-block-save">' +
        '<input type="hidden" name="code" value="' + code + '"><button type="submit">אשר חסימה</button></form>',
        'בדיקת הצהרת תשלום');
    } finally {
      lock.releaseLock();
    }
  } catch (error) {
    return kdQuotaPage_('<p role="alert">' + kdQuotaHtml_(error.message) + '</p>', 'בדיקת הצהרת תשלום');
  }
}

function kdScanQuotaMonth_(props, settings, month, studentId, usage) {
  if (!settings.enabled || settings.requireScanOverageDeclaration !== true || !usage?.balance.reached) return null;
  const saved = props.getProperty(KD_SCAN_OVERAGE + month + ':' + studentId);
  return saved && !JSON.parse(saved).revokedAt ? null : month;
}

function kdScanQuotaCheck_(props, studentId) {
  const settings = kdQuotaConfig_(props);
  if (!settings.enabled || settings.requireScanOverageDeclaration !== true) return null;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(4000)) throw new Error('דוח השימוש מתעדכן. נסה שוב בעוד מספר רגעים.');
  try {
    const current = kdQuotaConfig_(props);
    if (!current.enabled || current.requireScanOverageDeclaration !== true) return null;
    const month = kdCurrentMonth_();
    const master = kdQuotaMaster_(props);
    const usage = kdQuotaUsageIndex_(master, current).get(month + ':' + studentId);
    return kdScanQuotaMonth_(props, current, month, studentId, usage);
  } finally {
    lock.releaseLock();
  }
}

const KD_MANAGEMENT_ALERT_READ = 'KD_MANAGEMENT_ALERT_READ:';
const KD_MANAGEMENT_ALERT_HISTORY = 'היסטוריית התראות ניהול';

function kdManagementAlertId_(kind, ...parts) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
    JSON.stringify([kind, ...parts]))).replace(/=+$/, '');
}

function kdAlertUnread_(state, defaultUnread) {
  return state === 'unread' || (!state && defaultUnread);
}

function kdReadManagementHistory_(props, master, includeNedarim) {
  const sheet = master.getSheetByName(KD_MANAGEMENT_ALERT_HISTORY);
  const saved = props.getProperties();
  const rows = sheet && sheet.getLastRow() > 1
    ? sheet.getRange(2, 1, sheet.getLastRow() - 1, Math.min(sheet.getLastColumn(), 9)).getDisplayValues() : [];
  const entries = new Map();
  for (const [alertId, at, title, status, monthLabel, name, studentId, units, json] of rows) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(alertId) || (!includeNedarim && (title.includes('נדרים') || title === KD_VERIFIED_TOPUP_ALERT))) continue;
    let details = null;
    try { if (json) details = JSON.parse(json); } catch (_) {}
    if (details && typeof details === 'object' && title === 'עסקת נדרים טעונה אימות') {
      details.date = kdNedarimDisplayDate_(details.date);
      details.phone = kdNedarimPhone_(details.phone);
    }
    entries.set(alertId, { alertId, at, title, status, monthLabel, name, studentId, units, details,
      unread: kdAlertUnread_(saved[KD_MANAGEMENT_ALERT_READ + alertId], false) });
  }
  const ledger = includeNedarim && master.getSheetByName(KD_NEDARIM_REVIEW);
  if (ledger && ledger.getLastRow() >= 4) {
    const records = ledger.getRange(4, 1, ledger.getLastRow() - 3, kdNedarimLedgerWidth_(ledger)).getValues();
    for (const record of records) {
      if (record[6] !== 'זוכה' || !/^[1-9]\d{0,19}$/.test(String(record[0])) ||
          !Number.isFinite(new Date(record[1]).getTime())) continue;
      const payment = kdNedarimPendingEntry_(record);
      if (entries.has(kdManagementAlertId_('nedarim-declaration-topup', payment.transaction))) continue;
      const alertId = kdManagementAlertId_(payment.assigned ? 'nedarim-verification' : 'nedarim-pending', payment.transaction);
      const old = entries.get(alertId);
      const month = kdHebrewMonthForDate_(Utilities.formatDate(new Date(payment.at), 'Asia/Jerusalem', 'yyyy-MM-dd'));
      entries.set(alertId, { alertId, at: old?.at || payment.at, title: 'תשלום נדרים זוכה',
        status: 'טופלה', monthLabel: kdMonthLabel_(month), name: payment.name, studentId: payment.studentId,
        details: { cents: payment.cents, units: Number(record[9]) || payment.units },
        unread: kdAlertUnread_(saved[KD_MANAGEMENT_ALERT_READ + alertId], false) });
    }
  }
  return [...entries.values()];
}

function kdNedarimAlertState_(props, rows, kind) {
  return rows.map(row => {
    const alertId = kdManagementAlertId_(row.assigned ? 'nedarim-verification' : kind, row.transaction);
    return { ...row, alertId, unread: kdAlertUnread_(props.getProperty(KD_MANAGEMENT_ALERT_READ + alertId), true) };
  });
}

function kdArchiveManagementAlert_(props, master, entry, kind, month, handled) {
  const key = KD_MANAGEMENT_ALERT_READ + entry.alertId;
  const state = props.getProperty(key);
  if (state && state !== 'unread' && !handled) return;
  const timestamp = new Date().toISOString();
  const sheet = master.getSheetByName(KD_MANAGEMENT_ALERT_HISTORY) || master.insertSheet(KD_MANAGEMENT_ALERT_HISTORY);
  if (!sheet.getLastRow()) {
    sheet.setRightToLeft(true).setFrozenRows(1);
    sheet.getRange('A:F').setNumberFormat('@');
    sheet.appendRow(['מזהה התראה', 'זמן עדכון', 'סוג התראה', 'מצב', 'חודש עברי', 'שם', 'תעודת זהות', 'יחידות שנוצלו', 'פרטי ההתראה']);
    sheet.getRange('G:G').setNumberFormat('@');
  }
  const existing = sheet.getLastRow() > 1 && sheet.getRange(2, 1, sheet.getLastRow() - 1, 1)
    .createTextFinder(entry.alertId).matchEntireCell(true).findNext();
  if (!existing) {
    const heading = sheet.getRange(1, 9);
    if (!heading.getDisplayValue()) heading.setValue('פרטי ההתראה');
    sheet.appendRow([entry.alertId, timestamp, kind, handled ? 'טופלה' : 'נקראה', kdMonthLabel_(month),
      kdSafeCell_(entry.name || entry.payerName || ''), kdSafeCell_(entry.studentId || ''),
      typeof entry.used === 'number' ? entry.used / KD_CHARACTERS_PER_UNIT : '', JSON.stringify(entry)]);
    SpreadsheetApp.flush();
  } else if (handled) {
    sheet.getRange(existing.getRow(), 4).setValue('טופלה');
  }
  props.setProperty(key, timestamp);
}

function kdManagementAlerts_(props, master, settings, month, pending) {
  const data = kdStationQuotaAlerts_(master, settings, month);
  const mapping = data.overages.length ? master.getSheetByName(TORADELIA_HANDWRITING_MAPPING_TAB) : null;
  const rows = mapping?.getDataRange().getDisplayValues() || [];
  const blocked = new Set(rows[0]?.[2] === 'חסימת כניסה' ? rows.slice(1)
    .filter(row => ['חסום', 'TRUE'].includes(String(row[2]).trim().toUpperCase()))
    .map(row => kdQuotaMappingId_(row[0])) : []);
  const saved = props.getProperties();
  const item = (data, alertId, active = true) => Object.assign({}, data, {
    alertId: alertId,
    unread: kdAlertUnread_(saved[KD_MANAGEMENT_ALERT_READ + alertId], active)
  });
  const overages = data.overages.map(entry => item(entry, kdManagementAlertId_('quota', month, entry.id), !blocked.has(entry.id)));
  const unlinked = data.unlinked.map(entry => item(entry, kdManagementAlertId_('unlinked', entry.month, kdName_(entry.name))));
  const paymentDeclarations = pending.map(({ id, studentId, name, at }) =>
    item({ id, studentId, name, at }, kdManagementAlertId_('payment', id, at)));
  return Object.assign({}, data, { overages, unlinked, paymentDeclarations,
    alertCount: [...overages, ...unlinked, ...paymentDeclarations].filter(entry => entry.unread).length });
}

function kdQuotaReportLinks_() {
  const url = typeof kdMonthlyReportPreviewPage_ === 'function' ? ScriptApp.getService().getUrl() : null;
  let form = null;
  try {
    if (typeof kdMonthlyReportRequestUrl_ === 'function') form = kdMonthlyReportRequestUrl_() || null;
  } catch (error) {
    console.error('Kitvei Daat report form URL:', error.message);
  }
  return { monthlyReportPreviewUrl: url ? url + '?action=monthly-report-preview' : null, monthlyReportFormUrl: form };
}

function kdReadQuotaNavigation_(props, body) {
  const settings = kdQuotaConfig_(props);
  if (!body.creditsSupported && kdCreditMode_(settings)) throw new Error('יש לעדכן את התוכנה לגרסה שתומכת בתצוגת קרדיטים.');
  const master = kdQuotaMaster_(props);
  const month = kdCurrentMonth_();
  const output = { ok: true, metric: 'characters' };
  if (body.action === 'quota-nedarim-mode') {
    return Object.assign(output, { nedarimMode: props.getProperty(KD_NEDARIM_BASELINE)
      ? kdNedarimLedger_(master, false).getRange('B1').getDisplayValue() : null });
  }
  if (body.action === 'quota-alerts') {
    return Object.assign(output, kdManagementAlerts_(props, master, settings, month, []));
  }
  if (body.action === 'quota-payment-alerts') {
    const enabled = settings.requireScanOverageDeclaration === true;
    if (body.countOnly !== true) {
      const lock = LockService.getScriptLock();
      if (lock.tryLock(1)) {
        try {
          if (enabled) {
            try {
              kdSyncScanDeclarationControls_(props, master, month);
            } catch (error) {
              console.error('Kitvei Daat declaration controls:', error.message);
            }
          }
          kdFlushAccountsJournal_(props, master);
        } catch (error) {
          console.error('Kitvei Daat declaration history:', error.message);
        } finally {
          lock.releaseLock();
        }
      }
    }
    const reviews = enabled ? kdScanOverageReviews_(props) : [];
    const pending = reviews.filter(review => !review.resolved && !review.revokedAt);
    const alerts = kdManagementAlerts_(props, master, settings, month, pending);
    const includeNedarim = body.includeNedarim === true;
    const nedarim = includeNedarim ? kdNedarimAlertState_(props, kdNedarimPendingAlerts_(props, master), 'nedarim-pending') : [];
    const nedarimVerification = includeNedarim ? kdNedarimAlertState_(props, kdNedarimVerificationAlerts_(props, master), 'nedarim-verification') : [];
    const active = new Set([...(alerts.overages || []), ...(alerts.unlinked || []), ...alerts.paymentDeclarations,
      ...nedarim, ...nedarimVerification].map(entry => entry.alertId));
    const history = body.countOnly !== true || Object.entries(props.getProperties()).some(([key, value]) =>
      key.startsWith(KD_MANAGEMENT_ALERT_READ) && value === 'unread') ? kdReadManagementHistory_(props, master, includeNedarim)
        .filter(entry => !active.has(entry.alertId)) : [];
    return Object.assign(output, {
      enabled, count: pending.length,
      alertCount: alerts.alertCount + [...nedarim, ...nedarimVerification, ...history].filter(entry => entry.unread).length,
      alertHistory: body.countOnly === true ? undefined : history,
      nedarimPayments: body.countOnly === true ? undefined : nedarim,
      nedarimVerificationAlerts: body.countOnly === true ? undefined : nedarimVerification,
      nedarimMode: body.includeNedarim === true && body.countOnly !== true && props.getProperty(KD_NEDARIM_BASELINE)
        ? kdNedarimLedger_(master, false).getRange('B1').getDisplayValue() : undefined,
      paymentDeclarations: body.countOnly === true ? undefined : alerts.paymentDeclarations,
      declarationBlocks: body.countOnly === true ? undefined : kdScanDeclarationBlockHistory_(master, reviews)
    });
  }
  const limits = kdQuotaOverrides_(props, master, settings, month, true);
  const settingsSheet = master.getSheetByName(KD_QUOTA_SETTINGS);
  const reset = kdCreditReset_(props);
  return Object.assign(output, {
    settings: Object.assign(kdPublicQuotaConfig_(settings, limits, month, kdMonthlyCreditPurchases_(master).get(month) ?? null),
      { resetEpoch: reset?.id || '' }),
    reportId: props.getProperty(KD_QUOTA_REPORT),
    ...kdQuotaReportLinks_(),
    settingsUrl: settingsSheet ? master.getUrl() + '#gid=' + settingsSheet.getSheetId() : undefined,
    recipients: settingsSheet ? kdReadQuotaRecipients_(settingsSheet) : [],
    monthlyReportRecipients: typeof kdMonthlyReportRecipients_ === 'function' ? kdMonthlyReportRecipients_(master) : undefined,
    resetRequired: kdQuotaSourceResetRequired_(props, settings, reset)
  });
}

function kdQuotaAction_(body) {
  if (!isAuthorizedTranscriptionToken_(body.token)) {
    return transcriptionJsonOutput_({ ok: false, error: 'מפתח החיבור אינו תקין.' });
  }
  if (body.metric !== 'characters') {
    return transcriptionJsonOutput_(body.action === 'quota-student' ? { ok: true, enabled: false } :
      { ok: false, error: 'יש לעדכן את התוכנה לגרסת מכסות התווים.' });
  }
  const props = PropertiesService.getScriptProperties();
  // Opening management screens reads the last stored settings and synced report.
  // An ongoing report import must not prevent navigation.
  if (['quota-config', 'quota-alerts', 'quota-payment-alerts', 'quota-nedarim-mode'].includes(body.action)) {
    try {
      return transcriptionJsonOutput_(kdReadQuotaNavigation_(props, body));
    } catch (error) {
      return transcriptionJsonOutput_({ ok: false, error: error.message });
    }
  }
  if (body.action === 'quota-student' && body.scanCheck === true) {
    const studentId = String(body.studentId || '');
    try {
      if (!/^\d{9}$/.test(studentId)) throw new Error('תעודת הזהות אינה תקינה.');
      return transcriptionJsonOutput_({ ok: true, metric: 'characters', scanOverageMonth: kdScanQuotaCheck_(props, studentId) });
    } catch (error) {
      return transcriptionJsonOutput_({ ok: false, error: error.message });
    }
  }
  const lock = LockService.getScriptLock();
  try {
    if (!lock.tryLock(4000)) throw new Error('דוח השימוש מתעדכן. נסה שוב בעוד מספר רגעים.');
    try {
      let settings = kdQuotaConfig_(props);
      const output = { ok: true, metric: 'characters' };
      if (!body.creditsSupported && (kdCreditMode_(settings) || body.settings?.usageBasis === 'credits')) {
        throw new Error('יש לעדכן את התוכנה לגרסה שתומכת בתצוגת קרדיטים.');
      }
      if (body.action === 'quota-student' && !settings.enabled && body.checkDeclarationBlock !== true) {
        return transcriptionJsonOutput_(Object.assign(output, { enabled: false }));
      }
      const master = kdQuotaMaster_(props);
      if (body.action === 'quota-set-nedarim-mode') {
        if (!props.getProperty(KD_NEDARIM_BASELINE)) throw new Error('קליטת תשלומי נדרים טרם הופעלה.');
        if (!['ידני', 'אוטומטי'].includes(body.mode) || body.confirm !== true) throw new Error('יש לאשר את מצב הזיכוי.');
        const cell = kdNedarimLedger_(master, false).getRange('B1');
        if (cell.getDisplayValue() !== body.expectedMode) throw new Error('מצב הזיכוי השתנה. רענן את ההתראות.');
        cell.setValue(body.mode);
        SpreadsheetApp.flush();
        return transcriptionJsonOutput_(Object.assign(output, { nedarimMode: body.mode }));
      }
      if (body.action === 'quota-assign-nedarim') {
        if (body.confirm !== true || !['ידני', 'אוטומטי'].includes(body.expectedMode) ||
            typeof body.sourceRevision !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(body.sourceRevision) ||
            !Number.isSafeInteger(body.expectedCents) || body.expectedCents < 1 ||
            typeof body.studentId !== 'string' || !/^\d{9}$/.test(body.studentId) ||
            typeof body.transaction !== 'string' || !/^[1-9]\d{0,19}$/.test(body.transaction)) {
          throw new Error('פרטי שיוך העסקה אינם תקינים.');
        }
        return transcriptionJsonOutput_(Object.assign(output, kdNedarimAssignStudent_(props, master, body)));
      }
      if (body.action === 'quota-approve-nedarim') {
        if (body.confirm !== true || !Number.isSafeInteger(body.units) || body.units < 1 || body.units > 10000000 ||
            !Number.isSafeInteger(body.expectedCents) || body.expectedCents < 1 || !/^\d{9}$/.test(body.studentId || '') ||
            !/^[1-9]\d{0,19}$/.test(body.transaction || '') ||
            (body.targetStudentId !== undefined && (typeof body.targetStudentId !== 'string' || !/^\d{9}$/.test(body.targetStudentId)))) throw new Error('פרטי האישור אינם תקינים.');
        if (!props.getProperty(KD_NEDARIM_BASELINE)) throw new Error('קליטת תשלומי נדרים טרם הופעלה.');
        const { ledger, row, logged, source, payment } = kdNedarimPaymentForApproval_(master, body.transaction);
        const targetId = body.targetStudentId || body.studentId;
        const expectedStudent = logged[6] === 'זוכה' ? targetId : body.studentId;
        if (String(logged[2]) !== expectedStudent || Math.round(Number(logged[4]) * 100) !== body.expectedCents) {
          throw new Error('פרטי העסקה השתנו. רענן את ההתראות.');
        }
        let approved = payment;
        if (logged[6] !== 'זוכה' && targetId !== body.studentId) {
          if (kdNedarimRecordedCredit_(master, payment)) throw new Error('העסקה כבר נרשמה במכסה ואינה ניתנת לשיוך מחדש.');
          approved = kdNedarimClassify_(source, kdJournalStudentNames_(master), targetId);
          const issue = approved.problem || kdNedarimAssignmentIssue_(props, source, approved.cents);
          if (issue) throw new Error(issue);
          kdNedarimSaveAssignment_(ledger, row, logged, source, approved, 'ממתין לאישור');
        }
        const creditedUnits = logged[6] === 'זוכה' ? Number(logged[9]) :
          kdNedarimCredit_(props, master, ledger, row, approved, body.units);
        kdNedarimFlushJournal_(props, master);
        return transcriptionJsonOutput_(Object.assign(output, { creditedUnits, studentName: String(logged[3]) }));
      }
      if (body.action === 'quota-read-alert') {
        const month = kdCurrentMonth_();
        const pending = settings.requireScanOverageDeclaration ? kdScanOverageReviews_(props)
          .filter(review => !review.resolved && !review.revokedAt) : [];
        const alerts = kdManagementAlerts_(props, master, settings, month, pending);
        const includeNedarim = body.includeNedarim === true;
        const payments = includeNedarim ? kdNedarimAlertState_(props, kdNedarimPendingAlerts_(props, master), 'nedarim-pending') : [];
        const verification = includeNedarim ? kdNedarimAlertState_(props, kdNedarimVerificationAlerts_(props, master), 'nedarim-verification') : [];
        const find = rows => rows.find(item => item.alertId === body.alertId);
        const overage = find(alerts.overages);
        const unlinked = find(alerts.unlinked);
        const payment = find(alerts.paymentDeclarations);
        const pendingNedarim = find(payments);
        const verifyNedarim = find(verification);
        const active = new Set([...alerts.overages, ...alerts.unlinked, ...alerts.paymentDeclarations,
          ...payments, ...verification].map(item => item.alertId));
        const history = kdReadManagementHistory_(props, master, includeNedarim).filter(item => !active.has(item.alertId));
        const archived = find(history);
        const entry = overage || unlinked || payment || pendingNedarim || verifyNedarim || archived;
        if (!entry) throw new Error('ההתראה אינה זמינה.');
        const nextUnread = body.unread === true;
        const key = KD_MANAGEMENT_ALERT_READ + body.alertId;
        if (nextUnread) props.setProperty(key, 'unread');
        else if (archived) props.setProperty(key, new Date().toISOString());
        else kdArchiveManagementAlert_(props, master, Object.assign({ studentId: overage?.id }, entry),
          overage ? 'חריגה מהמכסה' : unlinked ? 'שימוש שטרם שויך' : payment ? 'הצהרת תשלום' :
            pendingNedarim ? 'תשלום נדרים ממתין לאישור' : 'עסקת נדרים טעונה אימות',
          unlinked?.month || (payment ? payment.id.split(':')[0] : month), body.handled === true);
        return transcriptionJsonOutput_(Object.assign(output, {
          alertCount: alerts.alertCount + [...payments, ...verification, ...history].filter(item => item.unread).length
            - Number(entry.unread) + Number(nextUnread)
        }));
      }
      if (body.action === 'quota-review-payment') {
        const reviews = settings.requireScanOverageDeclaration ? kdScanOverageReviews_(props) : [];
        const review = reviews.find(item => item.id === body.id);
        if (!review || review.revokedAt) throw new Error('ההתראה לא נמצאה או שההצהרה בוטלה.');
        kdResolveScanOverage_(props, master, review, body.block === true);
        return transcriptionJsonOutput_(Object.assign(output, { resolved: review.resolved }));
      }
      if (body.action === 'quota-accounts-journal') {
        const month = typeof body.month === 'string' && /^5\d{3}-(0[1-9]|1[0-3])$/.test(body.month) ? body.month : '';
        const offset = Number.isSafeInteger(body.offset) && body.offset >= 0 ? body.offset : 0;
        return transcriptionJsonOutput_(Object.assign(output, kdReadAccountsJournal_(props, master, month, offset, body.kind, body.query)));
      }
      kdQuotaShareId_(props, master, settings);
      if (body.action === 'quota-save-recipients') {
        if (body.recipientType === 'monthly-report') {
          const recipients = kdSaveMonthlyReportRecipients_(master, body.recipients, body.expectedRecipients);
          return transcriptionJsonOutput_(Object.assign(output, { monthlyReportRecipients: recipients }));
        }
        // Preserve the former shared recipients before changing the alert list.
        if (typeof kdEnsureMonthlyReportSettings_ === 'function') kdEnsureMonthlyReportSettings_(master);
        const sheet = kdQuotaSettingsSheet_(master);
        const recipients = kdSaveQuotaRecipients_(sheet, body.recipients, body.expectedRecipients);
        return transcriptionJsonOutput_(Object.assign(output, { recipients: recipients }));
      }
      const month = kdCurrentMonth_();
      if (body.action === 'quota-sync') kdSyncScanDeclarationControls_(props, master, month);
      let limits = kdQuotaOverrides_(props, master, settings, month);
      const editingStudent = body.action === 'quota-search' || body.action === 'quota-set-student';
      if (body.action === 'quota-reset-credits') {
        if (!settings.enabled || !kdCreditMode_(settings)) throw new Error('איפוס זמין כשהמכסה פעילה במצב קרדיטים.');
        const previous = kdCreditReset_(props);
        if ((previous?.id || '') !== body.expectedEpoch) throw new Error('כבר נרשם איפוס חדש. טען שוב את הגדרות המכסה.');
        try {
          kdSyncUsage_(props, master, settings, month, limits, true);
          return transcriptionJsonOutput_(Object.assign(output, { synced: true, resetEpoch: kdCreditReset_(props).id }));
        } catch (error) {
          if (kdCreditReset_(props)?.id !== previous?.id) {
            console.error('Kitvei Daat report after credit reset:', error.message);
            return transcriptionJsonOutput_(Object.assign(output, { synced: false, resetEpoch: kdCreditReset_(props).id }));
          }
          throw error;
        }
      }
      if (body.action === 'quota-link-student') {
        if (settings.enabled) kdSyncUsage_(props, master, settings, month, limits);
        if (!settings.enabled) throw new Error('יש להפעיל את מעקב המכסות תחילה.');
        const linked = kdLinkStationStudent_(props, master, settings, body);
        kdArchiveManagementAlert_(props, master, linked, 'שימוש שטרם שויך', body.month, true);
        return transcriptionJsonOutput_(Object.assign(output, {
          synced: kdTryQuotaRefresh_(props, master, settings, month, limits)
        }));
      }
      let resetRequired = false;
      let purchaseSyncPending = false;
      if (body.action === 'quota-save') {
        const previousPurchase = kdMonthlyCreditPurchases_(master).get(month) ?? null;
        if (body.settings?.revision !== kdQuotaRevision_(settings, month, previousPurchase)) {
          throw new Error('המכסות או רישום הרכישה השתנו. פתח מחדש את לשונית המכסות ונסה שוב.');
        }
        const next = kdQuotaValidate_(Object.assign({
          charactersPerCredit: settings.charactersPerCredit
        }, body.settings, {
          requireScanOverageDeclaration: body.settings?.requireScanOverageDeclaration ?? settings.requireScanOverageDeclaration,
          verifyOverageNedarim: body.settings?.verifyOverageNedarim ?? settings.verifyOverageNedarim
        }));
        if (kdCreditMode_(settings) !== kdCreditMode_(next)) limits = kdQuotaOverrides_(props, master, next, month);
        const changedSettings = JSON.stringify(kdStoredQuotaConfig_(settings)) !== JSON.stringify(kdStoredQuotaConfig_(next));
        settings = next;
        const reset = kdCreditMode_(settings) && kdCreditReset_(props);
        resetRequired = kdQuotaSourceResetRequired_(props, settings, reset);
        const purchase = body.settings.monthlyCreditPurchase;
        const purchaseChanged = kdCreditMode_(settings) && purchase !== undefined && purchase !== previousPurchase;
        if (purchaseChanged) {
          kdSaveMonthlyCreditPurchase_(master, month, purchase);
          kdQueueAccountEvent_(props, Utilities.getUuid(), 'purchase', {
            credits: (purchase ?? 0) - (previousPurchase ?? 0),
            detail: kdMonthLabel_(month) + ' · ' + (previousPurchase ?? 0) + ' ← ' + (purchase ?? 0) + ' קרדיטים'
          });
        }
        if (settings.enabled) {
          if (purchaseChanged && !resetRequired) {
            purchaseSyncPending = !kdTryQuotaRefresh_(props, master, settings, month, limits);
          } else {
            try {
              kdSyncUsage_(props, master, settings, month, limits);
              resetRequired = false;
            } catch (error) {
              if (error.code !== 'KD_QUOTA_RESET_REQUIRED') throw error;
              resetRequired = true;
            }
          }
        }
        kdStoreQuotaConfig_(props, settings);
        if (changedSettings) kdQueueAccountEvent_(props, Utilities.getUuid(), 'settings', { detail: 'הגדרות המכסות עודכנו' });
      } else if (settings.enabled) {
        if (editingStudent) kdTryQuotaRefresh_(props, master, settings, month, limits);
        else kdSyncUsage_(props, master, settings, month, limits);
      }
      if (editingStudent) {
        if (!settings.enabled) throw new Error('יש להפעיל את מעקב המכסות תחילה.');
        const index = kdQuotaUsageIndex_(master, settings);
        if (body.action === 'quota-search') {
          return transcriptionJsonOutput_(Object.assign(output, {
            students: kdQuotaSearch_(master, settings, index, limits, month, body.query), usageBasis: kdCreditMode_(settings) ? 'credits' : 'characters', monthLabel: kdMonthLabel_(month), month: month
          }));
        }
        if (body.usageBasis && (body.usageBasis === 'credits') !== kdCreditMode_(settings)) {
          throw new Error('בסיס המכסה השתנה. חפש שוב את הבחור לפני שמירה.');
        }
        if (body.month !== month) throw new Error('התחיל חודש חדש. חפש שוב את הבחור לפני שמירה.');
        const id = String(body.studentId || '');
        const key = month + ':' + id;
        const student = /^\d{9}$/.test(id) && kdQuotaSearch_(master, settings, index, limits, month, id)
          .find(function(entry) { return entry.id === id; });
        if (!student || student.limit !== body.expectedLimit ||
            (body.expectedPersonalLimit !== undefined && student.hasPersonalLimit !== body.expectedPersonalLimit)) {
          throw new Error('המכסה או השיוך השתנו. חפש שוב את הבחור.');
        }
        const units = body.units === null ? null : kdValidateQuotaUnits_(body.units);
        const updated = kdUpdateStudentQuota_(props, master, settings, limits, month, key, units);
        const limit = kdStudentQuotaLimit_(settings, limits, month, id);
        return transcriptionJsonOutput_(Object.assign(output, { synced: updated, limit: limit, hasPersonalLimit: limits.has(key),
          balance: student.balance ? kdQuotaBalance_(student.balance.used, limit, settings.alerts) : null
        }));
      }
      if (body.action !== 'quota-student') {
        const settingsSheet = kdQuotaSettingsSheet_(master);
        return transcriptionJsonOutput_(Object.assign(output, {
          settings: Object.assign(kdPublicQuotaConfig_(settings, limits, month, kdMonthlyCreditPurchases_(master).get(month) ?? null),
            { resetEpoch: kdCreditReset_(props)?.id || '' }),
          reportId: props.getProperty(KD_QUOTA_REPORT),
          ...kdQuotaReportLinks_(),
          purchaseSyncPending: purchaseSyncPending,
          settingsUrl: master.getUrl() + '#gid=' + settingsSheet.getSheetId(),
          recipients: kdReadQuotaRecipients_(settingsSheet),
          monthlyReportRecipients: typeof kdMonthlyReportRecipients_ === 'function' ? kdMonthlyReportRecipients_(master) : undefined,
          resetRequired: resetRequired
        }));
      }
      const studentId = String(body.studentId || '');
      if (!/^\d{9}$/.test(studentId)) throw new Error('תעודת הזהות אינה תקינה.');
      const confirming = typeof body.confirmOverageMonth === 'string';
      const reportBlock = body.checkDeclarationBlock === true &&
        (props.getProperty(KD_DECLARATION_ACCOUNT_BLOCK + studentId) ||
          kdScanOverageReviews_(props).some(review => review.studentId === studentId && review.resolved === 'blocked'));
      if (reportBlock) {
        const mapping = master.getSheetByName(TORADELIA_HANDWRITING_MAPPING_TAB);
        const blocked = mapping.getDataRange().getDisplayValues().slice(1).some(row =>
          kdQuotaMappingId_(row[0]) === studentId && row[2] === 'חסום');
        if (blocked) return transcriptionJsonOutput_(Object.assign(output, { enabled: true, declarationBlocked: true }));
        props.deleteProperty(KD_DECLARATION_ACCOUNT_BLOCK + studentId);
      }
      if (!settings.enabled) return transcriptionJsonOutput_(Object.assign(output, { enabled: false }));
      const usage = kdQuotaUsageIndex_(master, settings).get(month + ':' + studentId);
      if (settings.verifyOverageNedarim && usage) {
        const limit = kdStudentQuotaLimit_(settings, limits, month, studentId);
        usage.balance = kdQuotaBalance_(usage.balance.used, limit, settings.alerts);
      }
      let scanOverageMonth = kdScanQuotaMonth_(props, settings, month, studentId, usage);
      if (confirming) {
        if (month !== body.confirmOverageMonth) throw new Error('התחיל חודש חדש. יש לבדוק שוב את יתרת המכסה.');
        const paymentKey = KD_SCAN_OVERAGE_PAYMENT + month + ':' + studentId;
        const reservedTransaction = props.getProperty(paymentKey);
        if (settings.requireScanOverageDeclaration && settings.verifyOverageNedarim && (scanOverageMonth || reservedTransaction)) {
          const currentLimit = kdStudentQuotaLimit_(settings, limits, month, studentId);
          if (reservedTransaction || usage.balance.used >= currentLimit) {
            const payment = kdVerifyOverageNedarim_(props, master, studentId, month, paymentKey, reservedTransaction);
            if (!payment) return transcriptionJsonOutput_(Object.assign(output, { overagePaymentNotFound: true }));
            const reviewId = month + ':' + studentId;
            props.setProperty(KD_SCAN_OVERAGE + reviewId, JSON.stringify({
              id: reviewId, studentId, name: payment.name, month, at: new Date().toISOString(),
              controlId: Utilities.getUuid(), resolved: 'reviewed', verifiedTransaction: payment.transaction
            }));
            props.deleteProperty(paymentKey);
          }
          return transcriptionJsonOutput_(Object.assign(output, { overageDeclarationAccepted: true }));
        }
        if (scanOverageMonth) {
          const review = {
            id: month + ':' + studentId, studentId: studentId, name: usage.name, month: month,
            at: new Date().toISOString(), controlId: Utilities.getUuid(), code: (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '')
          };
          props.setProperty(KD_SCAN_OVERAGE + review.id, JSON.stringify(review));
          kdQueueAccountEvent_(props, Utilities.getUuid(), 'scan-overage-declaration', {
            studentId: studentId,
            detail: 'התלמיד הצהיר שקנה יחידות נוספות בנדרים פלוס לחודש ' + kdMonthLabel_(month)
          });
          try {
            kdSyncScanDeclarationControls_(props, master, month);
          } catch (error) {
            console.error('Kitvei Daat declaration controls:', error.message);
          }
          scanOverageMonth = null;
        }
      }
      return transcriptionJsonOutput_(Object.assign(output, { overageDeclarationAccepted: confirming }, usage ? {
        enabled: true, month: month, studentName: usage.name, scanOverageMonth: scanOverageMonth, usageBasis: kdCreditMode_(settings) ? 'credits' : 'characters', balance: usage.balance,
        charactersPerCredit: kdCreditMode_(settings) ? settings.charactersPerCredit ?? null : undefined,
        usageNote: kdCreditMode_(settings) ? master.getSheetByName(KD_CREDIT_DETAIL)?.getRange('A1').getNote() : undefined
      } : { enabled: true, pendingAssociation: true }));
    } finally {
      lock.releaseLock();
    }
  } catch (error) {
    console.error('Kitvei Daat character quotas:', error.message);
    return transcriptionJsonOutput_({ ok: false, error: String(error.message || error) });
  }
}

function kdCurrentMonth_() {
  return kdHebrewMonthForDate_(Utilities.formatDate(new Date(), 'Asia/Jerusalem', 'yyyy-MM-dd'));
}

// Hebrew calendar postponements, using 1 Tishri 5784 as the Gregorian anchor.
function kdHebrewNewYear_(year) {
  function elapsed(y) {
    const months = Math.floor((235 * y - 234) / 19);
    const days = 29 * months + Math.floor((12084 + 13753 * months) / 25920);
    return (3 * (days + 1)) % 7 < 3 ? days + 1 : days;
  }
  const base = elapsed(year);
  const delay = elapsed(year + 1) - base === 356 ? 2 : base - elapsed(year - 1) === 382 ? 1 : 0;
  return base + delay;
}

function kdHebrewMonthForDate_(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match || Number(match[1]) < 1900) throw new Error('נדרש תאריך לועזי תקין (YYYY-MM-DD).');
  const date = new Date(iso + 'T00:00:00Z');
  if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== iso) {
    throw new Error('נדרש תאריך לועזי תקין (YYYY-MM-DD).');
  }
  const day = (date.valueOf() - Date.UTC(2023, 8, 16)) / 86400000 + kdHebrewNewYear_(5784);
  let year = Number(match[1]) + 3760;
  while (kdHebrewNewYear_(year + 1) <= day) year++;
  while (kdHebrewNewYear_(year) > day) year--;
  const start = kdHebrewNewYear_(year);
  const length = kdHebrewNewYear_(year + 1) - start;
  const months = [30, length % 10 === 5 ? 30 : 29, length % 10 === 3 ? 29 : 30, 29, 30,
    length > 380 ? 30 : 0, 29, 30, 29, 30, 29, 30, 29];
  let remaining = day - start;
  for (let month = 0; month < months.length; month++) {
    if (remaining < months[month]) return year + '-' + String(month + 1).padStart(2, '0');
    remaining -= months[month];
  }
  throw new Error('לא ניתן לחשב את חודש המכסה.');
}

function kdHebrewYearLabel_(year) {
  let remainder = year % 1000;
  if (remainder === 0) return 'ה׳';
  if (year === 5005) return 'ה׳ה׳';
  let letters = '';
  const numerals = [
    [400, 'ת'], [300, 'ש'], [200, 'ר'], [100, 'ק'], [90, 'צ'], [80, 'פ'], [70, 'ע'], [60, 'ס'],
    [50, 'נ'], [40, 'מ'], [30, 'ל'], [20, 'כ'], [10, 'י'], [9, 'ט'], [8, 'ח'], [7, 'ז'],
    [6, 'ו'], [5, 'ה'], [4, 'ד'], [3, 'ג'], [2, 'ב'], [1, 'א']
  ];
  for (const [value, letter] of numerals) {
    if (remainder === 15 || remainder === 16) {
      letters += remainder === 15 ? 'טו' : 'טז';
      break;
    }
    while (remainder >= value) {
      letters += letter;
      remainder -= value;
    }
  }
  return letters.length === 1 ? letters + '׳' : letters.slice(0, -1) + '״' + letters.slice(-1);
}

function kdParseHebrewYear_(label) {
  if (/^5\d{3}$/.test(label)) return label;
  if (/^ה['׳]$/.test(label)) return '5000';
  const letters = label.replace(/^ה['׳](?=\S)/, '').replace(/["'״׳]/g, '');
  const values = { א: 1, ב: 2, ג: 3, ד: 4, ה: 5, ו: 6, ז: 7, ח: 8, ט: 9, י: 10, כ: 20, ל: 30,
    מ: 40, נ: 50, ס: 60, ע: 70, פ: 80, צ: 90, ק: 100, ר: 200, ש: 300, ת: 400 };
  let year = 5000;
  for (const letter of letters) {
    if (!values[letter]) return '';
    year += values[letter];
  }
  return year < 6000 && kdHebrewYearLabel_(year).replace(/^ה׳(?=\S)/, '').replace(/[״׳]/g, '') === letters ? String(year) : '';
}

function kdMonthLabel_(key) {
  const [year, month] = key.split('-').map(Number);
  const isLeap = kdHebrewNewYear_(year + 1) - kdHebrewNewYear_(year) > 380;
  return (month === 7 && isLeap ? 'אדר ב' : KD_HEBREW_MONTHS[month - 1]) + ' ' + kdHebrewYearLabel_(year);
}

function kdQuotaBalance_(used, limit, alerts) {
  return {
    used: used, limit: limit, remaining: Math.max(0, limit - used),
    percent: limit ? used * 100 / limit : null, reached: used >= limit, alerts: alerts
  };
}

function kdValidateQuotaUnits_(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 10000000 ||
      Math.round(value * KD_CHARACTERS_PER_UNIT) / KD_CHARACTERS_PER_UNIT !== value) {
    throw new Error('מכסה ביחידות חייבת להיות מספר חיובי או אפס, עד שלוש ספרות אחרי הנקודה.');
  }
  return value;
}

function kdQuotaValidate_(raw) {
  raw = raw || {};
  if (raw.metric !== 'characters') throw new Error('יש לעדכן את התוכנה לגרסת מכסות התווים.');
  if (!Array.isArray(raw.alerts) || raw.alerts.some(function(value) {
    return !Number.isInteger(value) || value < 1 || value > 100;
  })) throw new Error('ספי ההתראה חייבים להיות אחוזים שלמים בין 1 ל־100.');
  const suppliedSource = String(raw.sourceId || '').trim();
  const openId = suppliedSource.match(/^https:\/\/drive\.google\.com\/open\?(?:[^#]*&)?id=([\w-]+)(?:[&#].*)?$/);
  const match = suppliedSource.match(/^(?:https:\/\/drive\.google\.com\/file\/d\/|https:\/\/docs\.google\.com\/spreadsheets\/d\/)([\w-]+)(?:[/?#].*)?$|^([\w-]+)$/);
  const sourceId = match ? match[1] || match[2] : openId ? openId[1] : '';
  if ((raw.enabled || suppliedSource) && !/^[\w-]{10,120}$/.test(sourceId)) {
    throw new Error('יש להזין מזהה או קישור תקין לדוח התווים ב־Drive.');
  }
  const overrides = {};
  Object.entries(raw.overrides || {}).forEach(function(pair) {
    if (!/^\d{9}$/.test(pair[0])) throw new Error('תעודת זהות בהחרגות אינה תקינה.');
    overrides[pair[0]] = { units: pair[1].units === null ? null : kdValidateQuotaUnits_(pair[1].units),
      sourceName: String(pair[1].sourceName || '').trim().slice(0, 200) };
  });
  if (raw.usageBasis !== undefined && !['characters', 'credits'].includes(raw.usageBasis)) {
    throw new Error('סוג המכסה אינו תקין.');
  }
  const settings = { metric: 'characters', usageBasis: raw.usageBasis || 'characters', enabled: raw.enabled === true, sourceId: sourceId,
    requireScanOverageDeclaration: raw.requireScanOverageDeclaration === true,
    verifyOverageNedarim: raw.verifyOverageNedarim === true,
    institutionUnits: kdValidateQuotaUnits_(raw.institutionUnits), personalUnits: kdValidateQuotaUnits_(raw.personalUnits),
    alerts: [...new Set(raw.alerts)].sort(function(a, b) { return a - b; }), overrides: overrides };
  settings.charactersPerCredit = KD_CHARACTERS_PER_UNIT / KD_CREDITS_PER_UNIT;
  settings.unitVersion = 1;
  if (settings.enabled && !settings.personalUnits) throw new Error('יש להגדיר מכסת ברירת מחדל לתלמיד לפני הפעלה.');
  if (Utilities.newBlob(JSON.stringify(settings)).getBytes().length > 8500) {
    throw new Error('הגדרות ההחרגות גדולות מדי לשמירה.');
  }
  return settings;
}

function kdQuotaConfig_(props) {
  const existing = props.getProperty(KD_QUOTA_CONFIG);
  const previous = props.getProperty('KD_CHARACTER_QUOTA_CONFIG_V2');
  if (existing || previous) {
    const saved = JSON.parse(existing || previous);
    // Migrate the default only. Period overrides, reset baselines and aliases stay intact.
    const storedCredits = kdCreditMode_(saved) && (!saved.unitVersion || saved.unitVersion === 2);
    if (storedCredits) {
      saved.institutionUnits = kdQuotaFromStorage_(saved.institutionUnits || 0, saved);
      if (saved.unitVersion === 2) saved.personalUnits = kdQuotaFromStorage_(saved.personalUnits, saved);
      Object.values(saved.overrides || {}).forEach(function(entry) {
        if (entry.units != null) entry.units = kdQuotaFromStorage_(entry.units, saved);
      });
    }
    if (!saved.unitVersion) saved.personalUnits = 10;
    saved.unitVersion = 1;
    saved.charactersPerCredit = KD_CHARACTERS_PER_UNIT / KD_CREDITS_PER_UNIT;
    return saved;
  }
  const legacy = JSON.parse(props.getProperty('KD_QUOTA_CONFIG_V1') || '{}');
  const overrides = {};
  Object.entries(legacy.overrides || {}).forEach(function(pair) {
    overrides[pair[0]] = { units: null, sourceName: pair[1].sourceName || '' };
  });
  return { metric: 'characters', enabled: false, sourceId: legacy.sourceId || '',
    institutionUnits: 0, personalUnits: 10, unitVersion: 1, charactersPerCredit: KD_CHARACTERS_PER_UNIT / KD_CREDITS_PER_UNIT, alerts: [50, 75, 100], overrides: overrides };
}

function kdStoredQuotaConfig_(settings) {
  const aliases = {};
  Object.entries(settings.overrides).forEach(function(pair) {
    if (pair[1].sourceName) aliases[pair[0]] = { units: null, sourceName: pair[1].sourceName };
  });
  return Object.assign({}, settings, { overrides: aliases });
}

function kdStoreQuotaConfig_(props, settings) {
  const stored = kdStoredQuotaConfig_(settings);
  stored.unitVersion = 2;
  stored.personalUnits = kdQuotaToStorage_(settings.personalUnits, settings);
  stored.institutionUnits = kdQuotaToStorage_(settings.institutionUnits, settings);
  props.setProperty(KD_QUOTA_CONFIG, JSON.stringify(stored));
}

function kdQuotaOverrides_(props, master, settings, month, readOnly = false) {
  const limits = new Map();
  const sheet = master.getSheetByName(kdCreditMode_(settings) ? KD_CREDIT_OVERRIDES : KD_QUOTA_OVERRIDES);
  if (sheet) sheet.getDataRange().getValues().slice(1).forEach(function(row) {
    const key = row[0] + ':' + row[1];
    if (!/^5\d{3}-\d{2}:\d{9}$/.test(key)) return;
    if (row[2] === '') limits.delete(key);
    else limits.set(key, kdQuotaFromStorage_(row[2], settings));
  });
  if (!props.getProperty(KD_QUOTA_CONFIG)) {
    const previous = new Map(limits);
    Object.entries(settings.overrides).forEach(function(pair) {
      const key = month + ':' + pair[0];
      if (pair[1].units !== null && !limits.has(key)) limits.set(key, pair[1].units);
    });
    if (!readOnly) {
      kdWritePeriodOverrides_(master, settings, previous, limits, month);
      kdStoreQuotaConfig_(props, settings);
    }
  }
  return limits;
}

function kdWritePeriodOverrides_(master, settings, previous, limits, month) {
  const edits = [];
  const keys = new Set([...previous.keys(), ...limits.keys()]);
  keys.forEach(function(key) {
    if (key.startsWith(month + ':') && previous.get(key) !== limits.get(key)) {
      edits.push([month, key.split(':')[1], limits.has(key) ? kdQuotaToStorage_(limits.get(key), settings) : '', new Date()]);
    }
  });
  if (!edits.length) return;
  const name = kdCreditMode_(settings) ? KD_CREDIT_OVERRIDES : KD_QUOTA_OVERRIDES;
  const sheet = master.getSheetByName(name) || master.insertSheet(name);
  if (!sheet.getLastRow()) {
    sheet.setRightToLeft(true).setFrozenRows(1);
    sheet.getRange('A:B').setNumberFormat('@');
    sheet.appendRow(['חודש עברי', 'תעודת זהות', kdCreditMode_(settings) ? 'מכסה בקרדיטים' : 'מכסה ביחידות', 'עודכן בתאריך']);
  }
  sheet.getRange(sheet.getLastRow() + 1, 1, edits.length, edits[0].length).setValues(edits);
  SpreadsheetApp.flush();
}

function kdValidateMonthlyCreditPurchase_(credits) {
  if (typeof credits !== 'number' || !Number.isFinite(credits) || credits < 0 || credits > 10000000 ||
      Math.round(credits * KD_MILLICREDITS_PER_CREDIT) / KD_MILLICREDITS_PER_CREDIT !== credits) {
    throw new Error('יש להזין כמות קרדיטים בין 0 ל־10,000,000, עד שלוש ספרות אחרי הנקודה.');
  }
  return credits;
}

function kdMonthlyCreditPurchases_(master) {
  const sheet = master.getSheetByName(KD_CREDIT_PURCHASES_SHEET);
  const purchases = new Map();
  if (!sheet?.getLastRow()) return purchases;
  sheet.getDataRange().getValues().slice(1).forEach(function(row) {
    if (/^5\d{3}-\d{2}$/.test(row[0]) && row[2] !== '') {
      purchases.set(row[0], kdValidateMonthlyCreditPurchase_(row[2]));
    }
  });
  return purchases;
}

function kdSaveMonthlyCreditPurchase_(master, month, credits) {
  if (credits !== null) kdValidateMonthlyCreditPurchase_(credits);
  let sheet = master.getSheetByName(KD_CREDIT_PURCHASES_SHEET);
  if (!sheet) {
    if (credits === null) return;
    sheet = master.insertSheet(KD_CREDIT_PURCHASES_SHEET);
  }
  if (!sheet.getLastRow()) {
    sheet.setRightToLeft(true).setFrozenRows(1);
    sheet.getRange('A:A').setNumberFormat('@');
    sheet.getRange('C:C').setNumberFormat('#,##0.00#');
    sheet.appendRow(['מזהה חודש עברי', 'חודש', 'קרדיטים שנרכשו', 'עודכן בתאריך']);
    sheet.hideColumns(1);
  }
  const index = sheet.getDataRange().getValues().slice(1).findIndex(function(row) { return row[0] === month; });
  const values = [month, kdMonthLabel_(month), credits ?? '', new Date()];
  if (index < 0) sheet.appendRow(values);
  else sheet.getRange(index + 2, 1, 1, values.length).setValues([values]);
  SpreadsheetApp.flush();
}

function kdQuotaRevision_(settings, month, monthlyCreditPurchase) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
    JSON.stringify([month, kdStoredQuotaConfig_(settings), monthlyCreditPurchase])));
}

function kdPublicQuotaConfig_(settings, limits, month, monthlyCreditPurchase) {
  const output = kdStoredQuotaConfig_(settings);
  output.usageBasis = kdCreditMode_(settings) ? 'credits' : 'characters';
  output.requireScanOverageDeclaration = settings.requireScanOverageDeclaration === true;
  output.verifyOverageNedarim = settings.verifyOverageNedarim === true;
  output.charactersPerCredit = settings.charactersPerCredit ?? null;
  limits.forEach(function(units, key) {
    if (!key.startsWith(month + ':')) return;
    const id = key.split(':')[1];
    output.overrides[id] = { units: units, sourceName: output.overrides[id]?.sourceName || '' };
  });
  output.monthlyCreditPurchase = monthlyCreditPurchase;
  output.revision = kdQuotaRevision_(settings, month, monthlyCreditPurchase);
  output.monthLabel = kdMonthLabel_(month);
  return output;
}

function kdCharacterCount_(value) {
  const count = String(value).replace(/[,\s]/g, '');
  if (!/^\d+$/.test(count) || !Number.isSafeInteger(Number(count))) {
    throw new Error('נדרש מספר תווים שלם. אם אין שימוש יש להזין 0.');
  }
  return Number(count);
}

function kdGregorianMonth_(input) {
  const label = String(input).replace(/[\u200e\u200f]/g, '').trim();
  const iso = /^(20\d{2})[-/](0?[1-9]|1[0-2])$/.exec(label);
  if (iso) return iso[1] + '-' + iso[2].padStart(2, '0');
  const named = /^([א-ת]+)[\s-]+(20\d{2})$/.exec(label);
  const index = named ? KD_GREGORIAN_MONTHS.indexOf(named[1]) : -1;
  return index < 0 ? '' : named[2] + '-' + String(index + 1).padStart(2, '0');
}

function kdGregorianMonthLabel_(value) {
  const month = kdGregorianMonth_(value);
  if (month) return KD_GREGORIAN_MONTHS[Number(month.slice(5)) - 1] + ' ' + month.slice(0, 4);
  const named = /^([a-z]+)\.?[,\s-]+(20\d{2})$/i.exec(String(value).replace(/[\u200e\u200f]/g, '').trim());
  if (!named) return value;
  const name = named[1].toLowerCase();
  const index = KD_ENGLISH_MONTHS.findIndex(function(entry) {
    return entry === name || entry.slice(0, 3) === name;
  });
  return index < 0 ? value : KD_GREGORIAN_MONTHS[index] + ' ' + named[2];
}

function kdCreditCount_(value) {
  const text = String(value).trim().replace(/,/g, '');
  if (!/^\d+(?:\.\d{1,3})?$/.test(text)) throw new Error('ערך לא תקין בעמודה קרדיטים: ' + value);
  const scaled = Math.round(Number(text) * KD_CHARACTERS_PER_UNIT);
  if (!Number.isSafeInteger(scaled)) throw new Error('ערך הקרדיטים גדול מדי.');
  return scaled;
}

function kdReadProviderUsage_(workbook) {
  const metrics = [['עבודות'], ['עמודים', 'עמודיסריקה'], ['הגהותשנקראו'], ['עמודיהגהה'], ['סהכעמודים'], ['קרדיטים', 'סהכקרדיטים']];
  let months = null;
  let students = null;
  workbook.getSheets().forEach(function(sheet) {
    const values = sheet.getDataRange().getDisplayValues();
    if (!months) months = kdUsageTable_(values, [['חודש'], ['תלמידים']].concat(metrics));
    const title = td_normalizeHeader_(sheet.getName());
    const allTime = title.includes('כלהזמן') || values.slice(0, 5).some(function(row) {
      return row.some(function(cell) { return td_normalizeHeader_(cell).includes('שימושלפיתלמידכלהזמן'); });
    });
    if (allTime && !students) students = kdUsageTable_(values, [['תלמיד', 'שםתלמיד', 'שםמלא']].concat(metrics));
  });
  function normalize(rows) {
    return rows && rows.map(function(row) {
      return [row[0], ...row.slice(1, -1).map(kdHistoryNumber_), kdCreditCount_(row[row.length - 1]) / KD_CHARACTERS_PER_UNIT];
    });
  }
  return { months: normalize(months), students: normalize(students) };
}

function kdSourceUsageRows_(sheet, dated, credits = false) {
  const names = ['תלמיד', 'שםתלמיד', 'שםהתלמיד', 'שםמלא'];
  const total = credits ? ['קרדיטים', 'סהכקרדיטים'] : ['תווים', 'מספרתווים', 'תוויםשנוצלו', 'סהכתווים', 'סךתווים', 'סךהכלתווים', 'כמותתווים'];
  const scan = ['תוויסריקה', 'תוויםסריקה', 'תוויסריקהחדשה', 'תוויםבסריקה'];
  const proof = ['תוויהגהה', 'תוויםהגהה', 'תוויםבהגהה', 'תוויהגהות'];
  const dates = ['תאריך', 'תאריךשימוש', 'תאריךעבודה', 'תאריךשליחה', 'תאריךתמלול'];
  const required = dated ? [names, dates] : [names];
  const values = sheet.getDataRange().getDisplayValues();
  const combined = kdUsageTable_(values, required.concat([total]));
  const separate = combined || credits ? null : kdUsageTable_(values, required.concat([scan, proof]));
  if (!combined && !separate) return null;
  return (combined || separate).filter(function(row) {
    return !/^סהכ/.test(td_normalizeHeader_(row[0]));
  }).map(function(row) {
    const offset = required.length;
    const count = credits ? kdCreditCount_(row[offset]) : kdCharacterCount_(row[offset]) + (combined ? 0 : kdCharacterCount_(row[offset + 1]));
    if (!Number.isSafeInteger(count)) throw new Error('סך התווים אינו תקין.');
    return dated ? [row[0], count, row[1]] : [row[0], count];
  });
}

function kdAddCharacterUsage_(detail, month, name, count) {
  if (!detail.has(month)) detail.set(month, new Map());
  const students = detail.get(month);
  const key = kdName_(name);
  const sum = (students.get(key)?.[1] || 0) + count;
  if (!Number.isSafeInteger(sum)) throw new Error('סך התווים אינו תקין.');
  students.set(key, [name, sum]);
}

function kdUsageRowsFromGroups_(groups) {
  return new Map([...groups].map(function(pair) { return [pair[0], [...pair[1].values()]]; }));
}

function kdDatedUsage_(rows) {
  const grouped = new Map();
  rows.forEach(function(row) {
    const local = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(row[2]);
    const iso = local ? local[3] + '-' + local[2].padStart(2, '0') + '-' + local[1].padStart(2, '0') : row[2];
    kdAddCharacterUsage_(grouped, kdHebrewMonthForDate_(iso), row[0], row[1]);
  });
  return kdUsageRowsFromGroups_(grouped);
}

function kdDetailedProviderReport_(workbook) {
  const jobs = [];
  const balances = new Map();
  let recognized = false;
  const columnsFor = (headers, fields) => fields.map(aliases =>
    headers.findIndex(header => aliases.some(alias => header === td_normalizeHeader_(alias))));
  const jobColumns = [
    ['תאריך'], ['שעה'], ['חודש עברי'], ['פעולה'], ['קרדיטים שירדו'], ['קובץ'],
    ['תלמיד', 'שם תלמיד', 'שם התלמיד', 'שם מלא', 'שם משתמש', 'שם הלקוח', 'שם'], ['מספר עבודה', 'מזהה עבודה'],
    ['תווים', 'מספר תווים'], ['עמודים', 'מספר עמודים'], ['קרדיטים שנוספו'],
    ['תאריך סריקה', 'תאריך הסריקה', 'תאריך שליחה', 'תאריך השליחה'],
    ['שעת סריקה', 'שעת הסריקה', 'שעת שליחה', 'שעת השליחה']
  ];
  const balanceColumns = [
    ['חודש עברי'], ['יתרה בתחילת החודש'], ['קרדיטים שנוספו'], ['ירדו על פעולות'],
    ['ירדו מחוץ לפורטל'], ['יתרה בסוף החודש']
  ];
  for (const sheet of workbook.getSheets()) {
    let job = null;
    let balance = null;
    for (const row of sheet.getDataRange().getDisplayValues()) {
      const headers = row.map(td_normalizeHeader_);
      if (headers.includes('חודשעברי')) {
        const jobHeader = columnsFor(headers, jobColumns);
        const balanceHeader = columnsFor(headers, balanceColumns);
        if (jobHeader.slice(0, 6).every(column => column >= 0)) {
          if (jobHeader[6] < 0) throw new Error('בטבלת עבודות הספק חסרה עמודה של שם התלמיד.');
          recognized = true;
          job = jobHeader;
          balance = null;
          continue;
        }
        if (balanceHeader.every(column => column >= 0)) {
          balance = balanceHeader;
          job = null;
          continue;
        }
      }
      if (headers.every(value => !value)) continue;
      const cells = columns => columns.map(column => String(row[column] ?? '').trim());
      if (job) {
        const [date, time, monthLabel, action, debit, file, name, workNumber, characters, pages, added, scanDate, scanTime] = cells(job);
        const isTotalRow = headers[job[0]] === 'סהכ' && !time && !monthLabel && !action && !file && !name && !workNumber;
        if (isTotalRow) continue;
        if (!action && !debit && !added) continue;
        const credits = debit ? kdCreditCount_(debit) : 0;
        const addedCredits = added ? kdCreditCount_(added) : 0;
        const month = kdMonth_(monthLabel);
        const timestamp = kdProviderTimestamp_(date, time);
        if (!month || !timestamp || !action) throw new Error('בשורת חיוב הספק חסרים תאריך, שעה, חודש עברי או פעולה תקינים.');
        jobs.push({ month, timestamp, scanAt: kdProviderTimestamp_(scanDate, scanTime), action, name, file, workNumber, credits, addedCredits,
          characters: kdHistoryNumber_(characters), pages: kdHistoryNumber_(pages) });
      } else if (balance) {
        const [monthLabel, opening, added, charged, external, closing] = cells(balance);
        const month = kdMonth_(monthLabel);
        if (!month) continue;
        if (balances.has(month)) throw new Error('נמצאו שתי שורות סיכום של הספק לאותו חודש עברי.');
        const signedCredit = value => value.startsWith('-') ? -kdCreditCount_(value.slice(1)) : kdCreditCount_(value);
        balances.set(month, [signedCredit(opening), kdCreditCount_(added), kdCreditCount_(charged),
          kdCreditCount_(external), signedCredit(closing)]);
      }
    }
  }
  return recognized ? { jobs, balances } : null;
}

function kdProviderTimestamp_(date, time) {
  const day = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(date);
  const clock = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(time);
  if (!day || !clock) return '';
  const pad = value => value.padStart(2, '0');
  const local = day[3] + '-' + pad(day[2]) + '-' + pad(day[1]) + ' ' +
    pad(clock[1]) + ':' + clock[2] + ':' + (clock[3] || '00');
  const zone = 'Asia/Jerusalem';
  const format = 'yyyy-MM-dd HH:mm:ss';
  const parsed = Utilities.parseDate(local, zone, format);
  return Utilities.formatDate(parsed, zone, format) === local ? parsed.toISOString() : '';
}

function kdProviderJobInResetPeriod_(month, timestamp, reset) {
  if (!reset) return true;
  if (month < reset.month) return false;
  const at = new Date(timestamp).getTime();
  return Number.isFinite(at) && at > new Date(reset.at).getTime();
}

function kdProviderJobUsage_(jobs, reset) {
  const grouped = new Map();
  for (const job of jobs) {
    if (!job.credits) continue;
    if (!kdProviderJobInResetPeriod_(job.month, job.timestamp, reset)) continue;
    kdAddCharacterUsage_(grouped, job.month, job.name, job.credits);
  }
  return kdUsageRowsFromGroups_(grouped);
}

function kdProviderPeriodBalance_(month, reset, closing, jobs) {
  if (!Number.isFinite(closing)) return null;
  if (reset?.month !== month) return { closing };
  let netDebits = 0;
  let largestAddition = 0;
  for (const job of jobs) {
    if (!kdProviderJobInResetPeriod_(month, job.timestamp, reset)) continue;
    const addition = job.addedCredits || 0;
    netDebits += job.credits - addition;
    largestAddition = Math.max(largestAddition, addition);
  }
  return { closing, opening: closing + netDebits, largestAddition };
}

function kdMonthlyPurchasedUsage_(month, chargedCredits, purchasedCredits = KD_MONTHLY_PACKAGE_CREDITS, providerBalance = null) {
  const packageShekels = kdReportCreditMoney_(purchasedCredits);
  if (providerBalance) {
    const remainingCredits = Math.max(0, Number(providerBalance.closing.toFixed(3)));
    const available = providerBalance.opening === undefined || providerBalance.largestAddition >= purchasedCredits
      ? purchasedCredits : Math.min(purchasedCredits, Math.max(0, providerBalance.opening));
    const usedCredits = Math.max(0, Number((available - remainingCredits).toFixed(3)));
    return { usedCredits, remainingCredits, packageCredits: purchasedCredits, packageShekels };
  }
  const allowance = KD_MONTHLY_GIFT_CREDITS + (month === KD_MONTHLY_CARRYOVER_MONTH ? KD_MONTHLY_CARRYOVER_CREDITS : 0);
  const usedCredits = Math.max(0, Number((chargedCredits - allowance).toFixed(3)));
  const remainingCredits = Math.max(0, Number((purchasedCredits - usedCredits).toFixed(3)));
  return { usedCredits, remainingCredits, packageCredits: purchasedCredits, packageShekels };
}

function kdWriteDetailedProviderReport_(master, report, provider, roster) {
  const charges = [['מזהה פעולה', 'תאריך ושעה', 'סוג פעולה', 'תעודת זהות', 'פירוט',
    'קרדיטים', 'יחידות', KD_ACCOUNTS_NAME_HEADER, 'מזהה חודש עברי', 'תווים', 'עמודים', 'מספר עבודה', 'קרדיטים שנוספו']];
  const totals = new Map();
  const occurrences = new Map();
  const chargeLinks = [];
  for (const job of provider.jobs) {
    totals.set(job.month, (totals.get(job.month) || 0) + job.credits);
    const signature = JSON.stringify([job.timestamp, job.month, job.action, job.name, job.file,
      job.workNumber, job.credits, job.characters, job.pages, job.addedCredits]);
    const occurrence = (occurrences.get(signature) || 0) + 1;
    occurrences.set(signature, occurrence);
    const digest = Utilities.base64EncodeWebSafe(
      Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, signature));
    const ids = roster[kdName_(job.name)]?.ids;
    const studentId = ids?.size === 1 ? [...ids][0] : '';
    const credited = job.addedCredits / KD_MILLICREDITS_PER_CREDIT;
    const kind = job.credits ? 'provider-charge' : credited ? 'provider-credit' : 'provider-action';
    const detail = [job.action, job.file, job.name && !studentId ? 'טרם שויך' : '',
      credited ? 'נוספו ' + credited + ' קרדיטים אצל הספק' : ''].filter(Boolean).join(' · ');
    const id = 'provider:' + digest + ':' + occurrence;
    if (kind === 'provider-charge' && studentId && job.file) chargeLinks.push({ ...job, id, studentId });
    charges.push([id, job.timestamp, kind,
      studentId, detail, job.credits ? job.credits / KD_MILLICREDITS_PER_CREDIT : credited || '',
      job.credits ? job.credits / KD_MILLICREDITS_PER_CREDIT / KD_CREDITS_PER_UNIT : '', job.name,
      job.month, job.characters, job.pages, job.workNumber, credited || '']);
  }
  const balances = [['חודש עברי', 'יתרה בתחילת החודש', 'קרדיטים שנוספו', 'ירדו על פעולות',
    'ירדו מחוץ לפורטל', 'יתרה בסוף החודש', 'קרדיטים בשורות העבודה', 'פער מול סיכום הספק']];
  for (const month of [...provider.balances.keys()].sort().reverse()) {
    const amounts = provider.balances.get(month);
    const total = totals.get(month) || 0;
    balances.push([kdMonthLabel_(month), ...amounts.concat([total, amounts[2] - total])
      .map(value => value / KD_MILLICREDITS_PER_CREDIT)]);
  }
  const journal = kdWriteProviderTable_(master, KD_PROVIDER_CHARGES, charges);
  journal.getRange('F:G').setNumberFormat('#,##0.00#');
  try {
    kdReconcileScanCharges_(master.getSheetByName(KD_ACCOUNTS_JOURNAL), chargeLinks);
  } catch (error) {
    console.error('Kitvei Daat scan journal reconciliation:', error.message);
  }
  [master, report].forEach(book => {
    const sheet = kdWriteProviderTable_(book, KD_PROVIDER_BALANCE, balances);
    sheet.getRange('B:H').setNumberFormat('#,##0.00#');
  });
}

function kdWriteProviderTable_(book, title, rows) {
  const sheet = book.getSheetByName(title) || book.insertSheet(title);
  const lastRow = sheet.getLastRow();
  const width = rows[0].length;
  if (sheet.getMaxRows() < rows.length) sheet.insertRowsAfter(sheet.getMaxRows(), rows.length - sheet.getMaxRows());
  const range = sheet.getRange(1, 1, rows.length, width);
  range.setNumberFormat('@').setValues(rows.map(row => row.map(kdSafeCell_)));
  if (lastRow > rows.length) sheet.getRange(rows.length + 1, 1, lastRow - rows.length, width).clearContent();
  sheet.setRightToLeft(true).setFrozenRows(1);
  sheet.getRange(1, 1, 1, width).setBackground('#183452').setFontColor('#ffffff').setFontWeight('bold');
  return sheet;
}

function kdReadWorkbook_(workbook, currentMonth, gregorianMonth, credits = false) {
  const datedSheet = workbook.getSheetByName('שימוש לפי תאריך');
  if (datedSheet) {
    const rows = kdSourceUsageRows_(datedSheet, true, credits);
    if (!rows) throw new Error('בלשונית שימוש לפי תאריך חסרה עמודת השימוש שנבחרה בהגדרות.');
    return { detail: kdDatedUsage_(rows) };
  }

  const hebrew = new Map();
  const gregorian = new Map();
  const dated = new Map();
  let missingCurrentGregorian = false;
  workbook.getSheets().forEach(function(sheet) {
    const label = sheet.getName();
    const month = kdMonth_(label) || kdGregorianMonth_(label);
    if (!month) return;
    const byDate = month.startsWith('20') && kdSourceUsageRows_(sheet, true, credits);
    const rows = byDate || kdSourceUsageRows_(sheet, false, credits);
    if (!rows) {
      if (month === currentMonth) throw new Error('בלשונית החודש הנוכחי חסרה עמודת תווים בדוח המקור.');
      if (month === gregorianMonth) missingCurrentGregorian = true;
      return;
    }
    if (hebrew.has(month) || gregorian.has(month) || dated.has(month)) {
      throw new Error('לשונית תלמידים כפולה לחודש ' + month);
    }
    const target = byDate ? dated : month.startsWith('20') ? gregorian : hebrew;
    target.set(month, rows);
  });
  if (credits && !hebrew.size && !gregorian.size && !dated.size) {
    const students = kdReadProviderUsage_(workbook).students;
    if (students) {
      const cumulative = students.filter(function(row) { return !/^סהכ/.test(td_normalizeHeader_(row[0])); })
        .map(function(row) { return [row[0], Math.round(row[row.length - 1] * KD_CHARACTERS_PER_UNIT)]; });
      return { detail: new Map(), gregorian: new Map([['all-time', cumulative]]), dated: new Map(), cumulative: true };
    }
    throw new Error('בדוח חסרה טבלת קרדיטים לפי תלמיד. סיכום חודשי למוסד אינו מספיק לחישוב מכסה אישית.');
  }
  if (missingCurrentGregorian && !hebrew.has(currentMonth)) {
    throw new Error('בלשונית של החודש הנוכחי חסרה עמודת השימוש שנבחרה בהגדרות.');
  }
  if (!hebrew.size && !dated.size && !gregorian.size) {
    throw new Error('בדוח המקור לא נמצאו שורות תלמידים עם ספירת תווים. נתוני עמודים בלבד אינם מספיקים למכסת תווים.');
  }
  return { detail: kdDatedUsage_([...dated.values()].flat()), hebrew: hebrew, gregorian: gregorian, dated: dated };
}

function kdImportQuotaUsage_(master, settings, workbook, currentMonth, gregorianMonth) {
  const sourceHistory = kdReadSourceHistory_(workbook);
  try {
    const detailedProvider = kdCreditMode_(settings) ? kdDetailedProviderReport_(workbook) : null;
    if (detailedProvider) {
      return { detail: kdProviderJobUsage_(detailedProvider.jobs), sourceHistory, detailedProvider };
    }
    const imported = kdReadWorkbook_(workbook, currentMonth, gregorianMonth, kdCreditMode_(settings));
    const provider = kdCreditMode_(settings) ? kdReadProviderUsage_(workbook) : null;
    return Object.assign(imported, { sourceHistory: sourceHistory, provider: provider });
  } catch (error) {
    kdArchiveQuotaHistory_(master, settings, sourceHistory);
    throw error;
  }
}

function kdReadSourceHistory_(workbook) {
  const result = [];
  const names = ['תלמיד', 'שםתלמיד', 'שםהתלמיד', 'שםמלא'];
  workbook.getSheets().forEach(function(sheet) {
    const title = sheet.getName();
    const month = kdMonth_(title) || kdGregorianMonth_(title);
    if (!month) return;
    const label = month.startsWith('20') ? month : kdMonthLabel_(month);
    try {
      const dated = kdSourceUsageRows_(sheet, true);
      let rows = dated || kdSourceUsageRows_(sheet, false) || [];
      if (dated) {
        const grouped = new Map();
        dated.forEach(function(row) { kdAddCharacterUsage_(grouped, month, row[0], row[1]); });
        rows = [...(grouped.get(month)?.values() || [])];
      }
      rows.forEach(function(row) {
        result.push(kdQuotaHistoryRow_(label, row[0], row[1], ['', '', ''], '', 'תווים בדוח הספק'));
      });
    } catch (error) {
      console.warn('Kitvei Daat history: could not read a source character total:', error.message);
    }
    const values = sheet.getDataRange().getDisplayValues();
    const pages = kdUsageTable_(values, [names, ['עמודים', 'עמודיסריקה'], ['עמודיהגהה'], ['סהכעמודים']]);
    if (!pages) return;
    pages.filter(function(row) { return !/^סהכ/.test(td_normalizeHeader_(row[0])); }).forEach(function(row) {
      result.push(kdQuotaHistoryRow_(label, row[0], '', row.slice(1).map(kdHistoryNumber_), '', 'עמודים בדוח הספק'));
    });
  });
  return result;
}

function kdHistoryNumber_(value) {
  const number = String(value).replace(/[,\s]/g, '');
  return /^\d+(?:\.\d+)?$/.test(number) && Number.isFinite(Number(number)) ? Number(number) : '';
}

function kdQuotaHistoryRow_(month, name, characters, pages, limit, origin) {
  const label = String(month);
  return [label, kdGregorianMonth_(label) ? 'לועזי' : 'עברי', name, '',
    characters === '' ? '' : characters / KD_CHARACTERS_PER_UNIT, characters,
    ...pages, limit, origin];
}

function kdHistoryFromReport_(book, tab, legacy, credits = false) {
  const sheet = book.getSheetByName(tab);
  if (!sheet) return [];
  const rows = sheet.getDataRange().getValues();
  return rows.filter(function(row) {
    return typeof row[1] === 'string' && row[1] && (kdMonth_(row[0]) || kdGregorianMonth_(row[0]));
  }).map(function(row) {
    const month = kdMonth_(row[0]);
    const label = month ? kdMonthLabel_(month) : kdGregorianMonth_(row[0]);
    if (credits) {
      const record = kdQuotaHistoryRow_(label, row[1], '', ['', '', ''], kdHistoryNumber_(row[2]), 'דוח מכסת קרדיטים');
      record[4] = kdHistoryNumber_(row[3]);
      if (String(rows[0][2]).includes('קרדיט')) {
        if (record[4] !== '') record[4] = kdQuotaFromStorage_(record[4], {usageBasis:'credits'});
        if (record[9] !== '') record[9] = kdQuotaFromStorage_(record[9], {usageBasis:'credits'});
      }
      return record;
    }
    return legacy
      ? kdQuotaHistoryRow_(label, row[1], '', [row[3], row[5], row[6]].map(kdHistoryNumber_), '', 'דוח עמודים קודם')
      : kdQuotaHistoryRow_(label, row[1], kdHistoryNumber_(row[8]), ['', '', ''], kdHistoryNumber_(row[2]), 'דוח מכסת תווים');
  });
}

function kdArchiveQuotaHistory_(master, settings, incoming = [], report) {
  const sheet = master.getSheetByName(KD_QUOTA_HISTORY) || master.insertSheet(KD_QUOTA_HISTORY);
  const existing = sheet.getLastRow() ? sheet.getDataRange().getValues().slice(1) : [];
  function historyPrefix(row) {
    return JSON.stringify([kdMonth_(row[0]) || row[0], row[10], kdName_(row[2])]);
  }
  const history = new Map(existing.map(function(row) {
    const occurrence = /:\d+$/.exec(String(row[12]));
    const month = kdMonth_(row[0]);
    if (!occurrence || !month) return [row[12], row];
    const key = historyPrefix(row) + occurrence[0];
    const formatted = [...row];
    formatted[0] = kdMonthLabel_(month);
    formatted[12] = key;
    return [key, formatted];
  }));
  const roster = kdQuotaRoster_(master, settings);
  const now = new Date();
  const currentMonth = kdCurrentMonth_();
  const previous = kdHistoryFromReport_(master, 'מכסות לפי תלמיד', true)
    .concat(kdHistoryFromReport_(master, KD_QUOTA_DETAIL, false), kdHistoryFromReport_(master, KD_CREDIT_DETAIL, false, true));
  const copy = report && !existing.length
    ? kdHistoryFromReport_(report, 'מכסות לפי תלמיד', true).concat(kdHistoryFromReport_(report, KD_QUOTA_DETAIL, false), kdHistoryFromReport_(report, KD_CREDIT_DETAIL, false, true))
    : [];
  [copy, previous, incoming].forEach(function(batch, index) {
    const names = new Map();
    batch.forEach(function(row) {
      const prefix = historyPrefix(row);
      names.set(prefix, (names.get(prefix) || 0) + 1);
    });
    const occurrences = new Map();
    batch.forEach(function(row) {
      const name = kdName_(row[2]);
      const prefix = historyPrefix(row);
      const count = (occurrences.get(prefix) || 0) + 1;
      occurrences.set(prefix, count);
      const key = prefix + ':' + count;
      const old = history.get(key);
      // Live reports also contain zero rows for users absent from the source.
      if (old && index < 2 && row[4] === 0 && old[4] > 0) return;
      const ids = roster[name]?.ids;
      row[3] = old?.[3] || (ids?.size === 1 && names.get(prefix) === 1 ? [...ids][0] : '');
      if (old && old[9] !== '' && kdMonth_(row[0]) !== currentMonth) row[9] = old[9];
      if (!old || JSON.stringify(old.slice(0, 11)) !== JSON.stringify(row)) {
        history.set(key, [...row, now, key]);
      }
    });
  });
  const headers = ['חודש', 'לוח', 'בחור', 'תעודת זהות', 'יחידות שנוצלו', 'תווים שנוצלו',
    'עמודי סריקה', 'עמודי הגהה', 'סה״כ עמודים', 'מכסה ביחידות', 'מקור הנתון', 'עודכן בתאריך', 'מפתח ארכיון'];
  const rows = [...history.values()];
  if (sheet.getLastRow() && JSON.stringify(existing) === JSON.stringify(rows)) return sheet;
  if (sheet.getMaxRows() < rows.length + 1) sheet.insertRowsAfter(sheet.getMaxRows(), rows.length + 1 - sheet.getMaxRows());
  if (!sheet.getLastRow()) {
    sheet.setRightToLeft(true).setFrozenRows(1);
    sheet.getRange('A:D').setNumberFormat('@');
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sheet.hideColumns(13);
  }
  if (existing.length > rows.length) sheet.getRange(rows.length + 2, 1, existing.length - rows.length, headers.length).clearContent();
  if (rows.length) {
    sheet.getRange(2, 1, rows.length, headers.length).setValues(rows.map(function(row) { return row.map(kdSafeCell_); }));
    const filter = sheet.getFilter();
    if (!filter || filter.getRange().getNumRows() !== rows.length + 1) {
      const criteria = filter ? headers.slice(0, -1).map(function(_, index) {
        return filter.getColumnFilterCriteria(index + 1);
      }) : [];
      if (filter) filter.remove();
      const next = sheet.getRange(1, 1, rows.length + 1, headers.length - 1).createFilter();
      criteria.forEach(function(value, index) { if (value) next.setColumnFilterCriteria(index + 1, value); });
    }
  }
  return sheet;
}

function kdBackupQuotaData_(props, master, settings) {
  const date = Utilities.formatDate(new Date(), 'Asia/Jerusalem', 'yyyy-MM-dd');
  const backupKey = date + ':' + master.getId() + ':' + settings.sourceId;
  const id = props.getProperty(KD_QUOTA_BACKUP_FOLDER);
  const folder = id ? DriveApp.getFolderById(id) : DriveApp.createFolder('כתבי דעת - גיבויי שימוש');
  if (!id) props.setProperty(KD_QUOTA_BACKUP_FOLDER, folder.getId());
  if (props.getProperty(KD_QUOTA_BACKUP_DATE) === backupKey) return folder.getUrl();
  const history = kdArchiveQuotaHistory_(master, settings);
  history.getRange('A1').setNote('התיקייה של גיבויי השימוש ב־Drive: ' + folder.getUrl());
  SpreadsheetApp.flush();
  const sources = [[master.getId(), 'גיליון מאוחד'], [kdQuotaShareId_(props, master, settings), 'עותק הדוח'],
    [settings.sourceId, 'דוח מקור']];
  const seen = new Set();
  sources.forEach(function(pair) {
    const [fileId, role] = pair;
    if (!fileId || seen.has(fileId)) return;
    const file = DriveApp.getFileById(fileId);
    const suffix = role === 'דוח מקור' ? ' - ' + fileId.slice(-8) + ' - ' + file.getName() : '';
    const name = date + ' - ' + role + suffix;
    if (!folder.getFilesByName(name).hasNext()) file.makeCopy(name, folder);
    seen.add(fileId);
  });
  props.setProperty(KD_QUOTA_BACKUP_DATE, backupKey);
  return folder.getUrl();
}

function backupKitveiDaatQuotaData() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const props = PropertiesService.getScriptProperties();
    const master = kdQuotaMaster_(props);
    const url = kdBackupQuotaData_(props, master, kdQuotaConfig_(props));
    Logger.log('גיבויי כתבי דעת: ' + url);
    return url;
  } finally {
    lock.releaseLock();
  }
}

// Monthly totals only identify how much changed since the last observation.
function kdApplyGregorianTotals_(ledger, totals, observationDate) {
  totals.forEach(function(rows, month) {
    const cumulative = month === 'all-time';
    const first = cumulative ? '1900-01-01' : month + '-01';
    const [year, number] = month.split('-').map(Number);
    const last = cumulative ? observationDate : new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);
    if (observationDate < first) return;
    const period = kdHebrewMonthForDate_(observationDate < last ? observationDate : last);
    const exactInitial = kdHebrewMonthForDate_(first) === period;
    const known = ledger.has(month);
    const states = ledger.get(month) || new Map();
    const byName = new Map();
    rows.forEach(function(row) {
      const name = kdName_(row[0]);
      byName.set(name, byName.has(name) ? null : row);
    });
    byName.forEach(function(row, name) {
      if (!row) {
        const state = states.get(name);
        if (state) state.ambiguous = true;
        else states.set(name, { label: name, unassigned: 0, portions: {}, ambiguous: true, needsBaseline: true });
        return;
      }
      const [label, count] = row;
      let state = states.get(name);
      if (!state || state.needsBaseline) {
        const baseline = state?.needsBaseline || (!known && !exactInitial);
        state = { label: label, unassigned: baseline ? count : 0, portions: {} };
        if (baseline) {
          states.set(name, state);
          return;
        }
      }
      const initial = state.unassigned + Object.values(state.portions).reduce(function(sum, value) { return sum + value; }, 0);
      const delta = count - initial;
      state.label = label;
      delete state.ambiguous;
      if (delta > 0) state.portions[period] = (state.portions[period] || 0) + delta;
      if (delta < 0) {
        let correction = -delta;
        Object.keys(state.portions).sort().reverse().forEach(function(key) {
          const removed = Math.min(correction, state.portions[key]);
          correction -= removed;
          state.portions[key] -= removed;
          if (!state.portions[key]) delete state.portions[key];
        });
        state.unassigned -= correction;
      }
      states.set(name, state);
    });
    ledger.set(month, states);
  });
  return ledger;
}

function kdGregorianUsage_(master, sourceId, totals, observationDate, dated) {
  if (!totals.size) return { detail: new Map(), unassigned: 0 };
  const sheet = master.getSheetByName(KD_QUOTA_GREGORIAN_LEDGER) || master.insertSheet(KD_QUOTA_GREGORIAN_LEDGER);
  const header = ['מזהה מקור', 'חודש לועזי', 'סיכומי מקור והפרשים', 'שם בדוח'];
  if (!sheet.getLastRow()) {
    sheet.setRightToLeft(true).setFrozenRows(1);
    sheet.getRange('A:B').setNumberFormat('@');
    sheet.appendRow(header);
  }
  const before = sheet.getDataRange().getValues().slice(1);
  const ledger = new Map();
  before.forEach(function(row) {
    if (row[0] !== sourceId) return;
    if (!ledger.has(row[1])) ledger.set(row[1], new Map());
    if (row[3]) ledger.get(row[1]).set(kdName_(row[3]), JSON.parse(row[2]));
  });
  kdApplyGregorianTotals_(ledger, totals, observationDate);
  const after = before.filter(function(row) { return row[0] !== sourceId; });
  const groups = new Map();
  let unassigned = 0;
  ledger.forEach(function(students, month) {
    if (!students.size) after.push([sourceId, month, '', '']);
    students.forEach(function(state) {
      after.push([sourceId, month, JSON.stringify(state), state.label]);
      if (dated.has(month) || state.ambiguous) return;
      unassigned += state.unassigned;
      Object.entries(state.portions).forEach(function(pair) {
        kdAddCharacterUsage_(groups, pair[0], state.label, pair[1]);
      });
    });
  });
  const length = Math.max(before.length, after.length);
  if (length && JSON.stringify(before) !== JSON.stringify(after)) {
    if (sheet.getMaxRows() < length + 1) sheet.insertRowsAfter(sheet.getMaxRows(), length + 1 - sheet.getMaxRows());
    sheet.getRange(2, 1, length, header.length).setValues(Array.from({ length: length }, function(_, index) {
      return (after[index] || ['', '', '', '']).map(kdSafeCell_);
    }));
    SpreadsheetApp.flush();
  }
  return { detail: kdUsageRowsFromGroups_(groups), unassigned: unassigned };
}

function kdQuotaReportCells_(balance, units) {
  const divisor = units ? KD_CHARACTERS_PER_UNIT : 1;
  return [balance.limit / divisor, balance.used / divisor, balance.remaining / divisor,
    Math.max(0, balance.used - balance.limit) / divisor];
}

function kdCreditReset_(props) {
  const value = props.getProperty(KD_CREDIT_RESET);
  return value ? JSON.parse(value) : null;
}

function kdQuotaSourceResetRequired_(props, settings, reset) {
  return Boolean(settings.enabled && kdCreditMode_(settings) && reset && reset.sourceId !== settings.sourceId &&
    props.getProperty(KD_PROVIDER_DETAILED_SOURCE) !== settings.sourceId);
}

function kdCreateCreditReset_(props, master, settings, month, parsed, report) {
  // Preserve the pre-reset view under its own history origin before publishing any zeroes.
  const archive = kdHistoryFromReport_(master, KD_CREDIT_DETAIL, false, true);
  if (!archive.length && report) archive.push(...kdHistoryFromReport_(report, KD_CREDIT_DETAIL, false, true));
  const reset = { id: Utilities.getUuid(), sourceId: settings.sourceId, month: month, at: new Date().toISOString() };
  const historyLabel = 'קרדיטים לפני איפוס ' + reset.at;
  archive.forEach(function(row) { row[10] = historyLabel; });
  kdArchiveQuotaHistory_(master, settings, archive, report);

  const amounts = new Map();
  (parsed.get(month) || []).forEach(function(row) {
    const name = kdName_(row[0]);
    amounts.set(name, (amounts.get(name) || 0) + row[1]);
  });
  const sheet = master.getSheetByName(KD_CREDIT_RESET_SHEET) || master.insertSheet(KD_CREDIT_RESET_SHEET);
  if (!sheet.getLastRow()) {
    sheet.setRightToLeft(true).setFrozenRows(1);
    sheet.getRange('A:B').setNumberFormat('@');
    sheet.appendRow(['מזהה איפוס', 'שם בדוח', 'קרדיטים באלפיות']);
  }
  const rows = [...amounts].map(function(entry) { return [reset.id, kdSafeCell_(entry[0]), entry[1]]; });
  reset.count = rows.length;
  if (rows.length) {
    const first = sheet.getLastRow() + 1;
    if (sheet.getMaxRows() < first + rows.length - 1) {
      sheet.insertRowsAfter(sheet.getMaxRows(), first + rows.length - 1 - sheet.getMaxRows());
    }
    sheet.getRange(first, 1, rows.length, 3).setValues(rows);
  }
  SpreadsheetApp.flush();
  props.setProperty(KD_CREDIT_RESET, JSON.stringify(reset));
  kdQueueAccountEvent_(props, reset.id, 'reset', { detail: 'נפתחה נקודת התחלה חדשה לחישוב השימוש' }, reset.at);
  return reset;
}

function kdCreditsAfterReset_(parsed, reset, baseline) {
  const remaining = new Map(baseline);
  const result = new Map();
  parsed.forEach(function(rows, month) {
    if (month < reset.month) return;
    if (month !== reset.month) {
      result.set(month, rows);
      return;
    }
    result.set(month, rows.map(function(row) {
      const name = kdName_(row[0]);
      const consumed = Math.min(row[1], remaining.get(name) || 0);
      remaining.set(name, (remaining.get(name) || 0) - consumed);
      return [row[0], row[1] - consumed];
    }));
  });
  return result;
}

function kdReadCreditResetBaseline_(master, reset) {
  if (!reset.count) return [];
  const rows = master.getSheetByName(KD_CREDIT_RESET_SHEET)?.getDataRange().getValues().slice(1) || [];
  const baseline = rows.filter(function(row) { return row[0] === reset.id; })
    .map(function(row) { return [row[1], row[2]]; });
  if (baseline.length !== reset.count) throw new Error('חסרה נקודת הייחוס לאיפוס השימוש. יש לבדוק את גיליון האיפוס.');
  return baseline;
}

function kdSyncUsage_(props, master, settings, currentMonth, limits, resetRequested = false) {
  const credits = kdCreditMode_(settings);
  const detailName = credits ? KD_CREDIT_DETAIL : KD_QUOTA_DETAIL;
  const monthlyName = credits ? KD_CREDIT_MONTHLY : KD_QUOTA_MONTHLY;
  const unit = 'יחידות';
  const rawUnit = 'תווים';
  let reset = credits ? kdCreditReset_(props) : null;
  const purchases = credits ? kdMonthlyCreditPurchases_(master) : new Map();
  const source = DriveApp.getFileById(settings.sourceId);
  const roster = kdQuotaRoster_(master, settings);
  const rosterKey = Object.keys(roster).sort().map(function(key) {
    return [key, roster[key].name, [...roster[key].ids].sort()];
  });
  const rosterHash = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify([rosterKey, kdStoredQuotaConfig_(settings), [...limits.entries()].sort()])));
  const reportId = kdQuotaShareId_(props, master, settings);
  const sourceModified = source.getLastUpdated();
  const gregorianMonth = Utilities.formatDate(new Date(), 'Asia/Jerusalem', 'yyyy-MM');
  const version = function() {
    return JSON.stringify([settings.sourceId, sourceModified.getTime(), master.getId(), rosterHash, currentMonth, gregorianMonth, reset?.id || '', [...purchases.entries()].sort(), KD_MONEY_REPORT_SCHEMA]);
  };
  if (!resetRequested && props.getProperty(KD_QUOTA_SYNC) === version() && master.getSheetByName(detailName) &&
      master.getSheetByName(monthlyName) && master.getSheetByName(KD_QUOTA_OVERVIEW) && reportId) return;

  let tempId;
  let imported;
  try {
    if (source.getMimeType() === MimeType.GOOGLE_SHEETS) {
      imported = kdImportQuotaUsage_(master, settings, SpreadsheetApp.openById(settings.sourceId), currentMonth, gregorianMonth);
    } else {
      if (!/\.xlsx$/i.test(source.getName())) throw new Error('קובץ המקור צריך להיות Excel (.xlsx) או Google Sheets.');
      if (typeof Drive === 'undefined') throw new Error('יש להפעיל את השירות המתקדם Drive API בפרויקט Apps Script.');
      tempId = Drive.Files.create({
        name: 'Kitvei Daat usage import ' + Utilities.getUuid(), mimeType: MimeType.GOOGLE_SHEETS
      }, source.getBlob(), { fields: 'id' }).id;
      imported = kdImportQuotaUsage_(master, settings, SpreadsheetApp.openById(tempId), currentMonth, gregorianMonth);
    }
  } finally {
    if (tempId) DriveApp.getFileById(tempId).setTrashed(true);
  }
  if (!resetRequested && reset && reset.sourceId !== settings.sourceId && !imported.detailedProvider) {
    const error = new Error('דוח המקור השתנה מאז איפוס השימוש. נדרש איפוס מאושר מול המקור החדש.');
    error.code = 'KD_QUOTA_RESET_REQUIRED';
    throw error;
  }

  let parsed = imported.detail;
  let basis = 'הנתונים משויכים לחודש העברי לפי תאריך העבודה או לפי לשוניות עבריות במקור.';
  if (imported.detailedProvider) basis = 'החיובים משויכים לפי החודש העברי שמופיע בכל שורת חיוב אצל הספק.';
  if (imported.gregorian?.size) {
    const date = Utilities.formatDate(new Date(Math.min(sourceModified.getTime(), Date.now())), 'Asia/Jerusalem', 'yyyy-MM-dd');
    const converted = kdGregorianUsage_(master, credits ? settings.sourceId + '|credits' : settings.sourceId, imported.gregorian, date, imported.dated);
    const groups = new Map();
    [parsed, converted.detail].forEach(function(detail) {
      detail.forEach(function(rows, month) {
        rows.forEach(function(row) { kdAddCharacterUsage_(groups, month, row[0], row[1]); });
      });
    });
    kdUsageRowsFromGroups_(groups).forEach(function(rows, month) { parsed.set(month, rows); });
    basis = (imported.cumulative ? 'שימוש לכל הזמן: הקריאה הראשונה היא בסיס להשוואה. ' : 'סיכום לועזי: ') +
      'הפרשים משויכים לחודש העברי לפי תאריך עדכון המקור. ' +
      rawUnit + ' מנקודת ייחוס שטרם שויכו: ' + (credits ? kdCreditCharacters_(converted.unassigned) : converted.unassigned) + '.';
  }
  imported.hebrew?.forEach(function(rows, month) { parsed.set(month, rows); });
  const financeLimits = credits ? JSON.parse(props.getProperty(KD_REPORT_STUDENT_BASELINES) || '{}') : null;
  if (financeLimits && financeLimits[currentMonth] === undefined) {
    financeLimits[currentMonth] = settings.personalUnits * KD_CREDITS_PER_UNIT;
    props.setProperty(KD_REPORT_STUDENT_BASELINES, JSON.stringify(financeLimits));
  }
  if (!parsed.has(currentMonth)) parsed.set(currentMonth, []);
  purchases.forEach(function(_, month) {
    if (!parsed.has(month)) parsed.set(month, []);
  });

  const report = reportId ? SpreadsheetApp.openById(reportId) : SpreadsheetApp.create('כתבי דעת – דוח שימוש ומכסות');
  if (credits && resetRequested) reset = kdCreateCreditReset_(props, master, settings, currentMonth, parsed, report);
  if (reset) {
    if (imported.detailedProvider) {
      parsed = kdProviderJobUsage_(imported.detailedProvider.jobs, reset);
      if (!parsed.has(currentMonth)) parsed.set(currentMonth, []);
      purchases.forEach(function(_, month) {
        if (!parsed.has(month)) parsed.set(month, []);
      });
    } else {
      parsed = kdCreditsAfterReset_(parsed, reset, kdReadCreditResetBaseline_(master, reset));
    }
    basis += ' בדוחות השימוש נספר שימוש שנוסף לאחר האיפוס ב־' +
      Utilities.formatDate(new Date(reset.at), 'Asia/Jerusalem', 'yyyy-MM-dd HH:mm') + '.';
  }
  const rawUsage = parsed;
  if (credits) parsed = kdConvertedUsage_(parsed);
  if (!reportId) {
    props.setProperty(KD_QUOTA_REPORT, report.getId());
    report.getSheets()[0].setName(detailName);
  }
  const metrics = ['מכסה ב' + unit, unit + ' שנוצלו', unit + ' שנותרו', 'חריגה ב' + unit, 'אחוז ניצול',
    'מכסת ' + rawUnit, rawUnit + ' שנוצלו', rawUnit + ' שנותרו', 'חריגה ב' + rawUnit, 'מצב'];
  const details = [['חודש', 'תלמיד', ...metrics, 'שיוך']];
  const summaries = [['חודש', 'תלמידים בדוח', ...metrics, 'תלמידים שהגיעו למכסה', 'שורות ללא שיוך']];
  if (credits) {
    details[0].push(KD_CREDITS_USED_HEADER, ...KD_REPORT_MONEY_HEADERS);
    summaries[0].push(KD_CREDITS_USED_HEADER, KD_CREDITS_REMAINING_HEADER, ...KD_REPORT_MONEY_HEADERS);
  }
  const history = [...(imported.sourceHistory || [])];
  const thresholds = settings.alerts;
  const provider = imported.detailedProvider;
  const ledgerMonths = new Map();
  for (const job of provider?.jobs || []) {
    if (!ledgerMonths.has(job.month)) ledgerMonths.set(job.month, []);
    ledgerMonths.get(job.month).push({
      timestamp: job.timestamp,
      credits: job.credits / KD_MILLICREDITS_PER_CREDIT,
      addedCredits: job.addedCredits / KD_MILLICREDITS_PER_CREDIT,
    });
  }
  const monthKeys = [...parsed.keys()].sort().reverse();
  monthKeys.forEach(function(month) {
    const sourceRows = parsed.get(month);
    const rawRows = rawUsage.get(month);
    const financeRows = credits ? rawRows : [];
    const financeByName = new Map();
    financeRows.forEach(([name, used]) => {
      const key = kdName_(name);
      financeByName.set(key, (financeByName.get(key) || 0) + used);
    });
    const rows = [...sourceRows];
    const counts = Object.create(null);
    let reached = 0;
    let unlinked = 0;
    sourceRows.forEach(function(row) {
      const key = kdName_(row[0]);
      counts[key] = (counts[key] || 0) + 1;
    });
    const actual = new Set(Object.keys(counts));
    if (month === currentMonth) Object.entries(roster).forEach(function(pair) {
      if (pair[1].ids.size !== 1 || counts[pair[0]]) return;
      rows.push([pair[1].name, 0]);
      counts[pair[0]] = 1;
    });
    rows.forEach(function(row, index) {
      const key = kdName_(row[0]);

      const ids = roster[key]?.ids;
      const duplicate = counts[key] !== 1 || (ids && ids.size > 1);
      const id = !duplicate && ids?.size === 1 ? [...ids][0] : '';
      const financialCredits = (financeByName.get(key) || 0) / KD_MILLICREDITS_PER_CREDIT;
      const personalBudget = financeLimits?.[month];
      const creditCells = credits ? [(rawRows[index]?.[1] ?? 0) / KD_MILLICREDITS_PER_CREDIT,
        duplicate ? '' : kdReportCreditMoney_(financialCredits),
        id && personalBudget !== undefined ? kdReportCreditMoney_(Math.max(0, personalBudget - financialCredits)) : ''] : [];
      if (actual.has(key)) {
        const limit = id ? kdStudentQuotaLimit_(settings, limits, month, id) / KD_CHARACTERS_PER_UNIT : '';
        const entry = kdQuotaHistoryRow_(kdMonthLabel_(month), row[0], credits ? '' : row[1], ['', '', ''], limit,
          credits ? 'דוח מכסת קרדיטים' : 'דוח מכסת תווים');
        if (credits) entry[4] = row[1] / KD_CHARACTERS_PER_UNIT;
        history.push(entry);
      }
      if (!id) {
        if (reset && !row[1] && !financialCredits) return;
        unlinked++;
        details.push([kdMonthLabel_(month), row[0], '', row[1] / KD_CHARACTERS_PER_UNIT, '', '', '', '', row[1], '', '', '',
          duplicate ? 'כפילות' : 'טרם שויך', ...creditCells]);
        return;
      }
      const balance = kdQuotaBalance_(row[1], kdStudentQuotaLimit_(settings, limits, month, id), thresholds);
      if (balance.reached) reached++;
      details.push([kdMonthLabel_(month), row[0], ...kdQuotaReportCells_(balance, true), balance.percent === null ? '' : balance.percent / 100,
        ...kdQuotaReportCells_(balance, false), kdQuotaFlag_(balance), 'משויך', ...creditCells]);
    });
    const rawTotal = rawRows.reduce(function(sum, row) { return sum + row[1]; }, 0);
    const total = credits ? kdCreditCharacters_(rawTotal) : rawTotal;
    if (!Number.isSafeInteger(total)) throw new Error('סך התווים לחודש אינו תקין.');
    const purchasedCredits = purchases.get(month);
    const institution = purchasedCredits === undefined
      ? Math.round(settings.institutionUnits * KD_CHARACTERS_PER_UNIT)
      : kdCreditCharacters_(Math.round(purchasedCredits * KD_MILLICREDITS_PER_CREDIT));
    const closing = provider?.balances?.get(month)?.[4];
    const providerBalance = kdProviderPeriodBalance_(month, reset, closing / KD_MILLICREDITS_PER_CREDIT, ledgerMonths.get(month) || []);
    const financial = credits ? kdMonthlyPurchasedUsage_(month, rawTotal / KD_MILLICREDITS_PER_CREDIT, purchasedCredits, providerBalance) : null;
    const financialCells = financial ? [financial.usedCredits, financial.remainingCredits,
      kdReportCreditMoney_(financial.usedCredits, financial.packageCredits, financial.packageShekels),
      kdReportCreditMoney_(Math.min(financial.remainingCredits, financial.packageCredits), financial.packageCredits, financial.packageShekels)] : [];
    const balance = kdQuotaBalance_(total, institution, thresholds);
    summaries.push([kdMonthLabel_(month), sourceRows.length, ...(institution ? [
      ...kdQuotaReportCells_(balance, true), balance.percent / 100, ...kdQuotaReportCells_(balance, false), kdQuotaFlag_(balance)
    ] : ['', total / KD_CHARACTERS_PER_UNIT, '', '', '', '', total, '', '', '']), reached, unlinked,
      ...financialCells]);
  });
  kdArchiveQuotaHistory_(master, settings, history, report);
  kdWriteUsageReport_(master, detailName, details).getRange('A1').setNote(basis);
  kdWriteUsageReport_(master, monthlyName, summaries).getRange('A1').setNote(basis);
  kdWriteSharedUsageReport_(report, detailName, details, 'שיוך', basis);
  kdWriteSharedUsageReport_(report, monthlyName, summaries, 'שורות ללא שיוך', basis);
  const overview = kdQuotaOverviewRows_(kdMonthLabel_(currentMonth), unit, summaries, details);
  kdWriteQuotaOverview_(master, overview);
  kdWriteQuotaOverview_(report, overview);
  if (imported.provider) {
    if (master.getId() !== settings.sourceId) kdWriteProviderUsage_(master, imported.provider);
    kdWriteProviderUsage_(report, imported.provider);
  }
  if (imported.detailedProvider) kdWriteDetailedProviderReport_(master, report, imported.detailedProvider, roster);
  SpreadsheetApp.flush();
  if (imported.detailedProvider) props.setProperty(KD_PROVIDER_DETAILED_SOURCE, settings.sourceId);
  else if (props.getProperty(KD_PROVIDER_DETAILED_SOURCE) === settings.sourceId) props.deleteProperty(KD_PROVIDER_DETAILED_SOURCE);
  props.setProperty(KD_QUOTA_SYNC, version());
}

function kdReportCreditMoney_(credits, packageCredits = KD_MONTHLY_PACKAGE_CREDITS, packageShekels = KD_MONTHLY_PACKAGE_SHEKELS) {
  const value = packageCredits
    ? credits * packageShekels / packageCredits
    : credits * KD_MONTHLY_PACKAGE_SHEKELS / KD_MONTHLY_PACKAGE_CREDITS;
  return Math.round(value * 100) / 100;
}

function kdQuotaOverviewRows_(label, unit, summaries, details) {
  const institution = summaries.find(function(row) { return row[0] === label; });
  const monthlyCredits = summaries[0].indexOf(KD_CREDITS_USED_HEADER);
  const studentCredits = details[0].indexOf(KD_CREDITS_USED_HEADER);
  const remainingCredits = summaries[0].indexOf(KD_CREDITS_REMAINING_HEADER);
  const monthMoney = KD_REPORT_MONEY_HEADERS.map(header => summaries[0].indexOf(header));
  const studentMoney = KD_REPORT_MONEY_HEADERS.map(header => details[0].indexOf(header));
  return [
    ['החודש העברי: ' + label, '', '', '', '', ...(monthlyCredits < 0 ? [] : ['', '', ...KD_REPORT_MONEY_HEADERS.map(() => '')])],
    ['מוסד (' + unit + ')', 'מכסה', 'נוצלו', 'נותרו', 'אחוז ניצול', ...(monthlyCredits < 0 ? [] : [KD_CREDITS_USED_HEADER, KD_CREDITS_REMAINING_HEADER, ...KD_REPORT_MONEY_HEADERS])],
    ['כלל המוסד', institution[2], institution[3], institution[4], institution[6],
      ...(monthlyCredits < 0 ? [] : [institution[monthlyCredits], institution[remainingCredits], ...monthMoney.map(column => institution[column] ?? "")])],
    ['תלמיד (' + unit + ')', 'מכסה', 'נוצלו', 'נותרו', 'אחוז ניצול', ...(studentCredits < 0 ? [] : [KD_CREDITS_USED_HEADER, '', ...KD_REPORT_MONEY_HEADERS])],
    ...details.filter(function(row) { return row[0] === label; }).map(function(row) {
      return [row[1], row[2], row[3], row[4], row[6], ...(studentCredits < 0 ? [] : [row[studentCredits], '', ...studentMoney.map(column => row[column] ?? '')])];
    })
  ];
}

function kdWriteQuotaOverview_(book, rows) {
  const sheet = book.getSheetByName(KD_QUOTA_OVERVIEW) || book.insertSheet(KD_QUOTA_OVERVIEW, 0);
  const previousRows = sheet.getLastRow();
  const width = rows[0].length;
  const clearWidth = Math.max(width, sheet.getLastColumn());
  if (rows.length > sheet.getMaxRows()) {
    sheet.insertRowsAfter(sheet.getMaxRows(), rows.length - sheet.getMaxRows());
  }
  sheet.getRange(1, 1, rows.length, width).setValues(rows.map(function(row) { return row.map(kdSafeCell_); }));
  if (clearWidth > width) sheet.getRange(1, width + 1, rows.length, clearWidth - width).clearContent();
  if (previousRows > rows.length) sheet.getRange(rows.length + 1, 1, previousRows - rows.length, clearWidth).clearContent();
  sheet.setRightToLeft(true).setFrozenRows(4);
  sheet.getRange(1, 1, 2, width).setBackground('#183452').setFontColor('#ffffff').setFontWeight('bold');
  sheet.getRange(4, 1, 1, width).setBackground('#183452').setFontColor('#ffffff').setFontWeight('bold');
  sheet.getRange('B3:D3').setNumberFormat('#,##0.###');
  sheet.getRange('E3').setNumberFormat('0.00%');
  if (rows.length > 4) {
    sheet.getRange(5, 2, rows.length - 4, 3).setNumberFormat('#,##0.###');
    sheet.getRange(5, 5, rows.length - 4, 1).setNumberFormat('0.00%');
  }
  if (width > 5) {
    sheet.getRange('F3:G3').setNumberFormat('#,##0.00##');
    sheet.setColumnWidth(7, 140);
    if (rows.length > 4) sheet.getRange(5, 6, rows.length - 4, 1).setNumberFormat('#,##0.00#');
    sheet.setColumnWidth(6, 140);
  }
  sheet.setColumnWidth(1, 220);
  const moneyColumn = rows[1].indexOf(KD_REPORT_MONEY_HEADERS[0]) + 1;
  if (moneyColumn) {
    sheet.getRange(3, moneyColumn, 1, 2).setNumberFormat('₪#,##0.00');
    if (rows.length > 4) sheet.getRange(5, moneyColumn, rows.length - 4, 2).setNumberFormat('₪#,##0.00');
  }

}

function kdWriteProviderUsage_(book, provider) {
  const metrics = ['עבודות', 'עמודים', 'הגהות שנקראו', 'עמודי הגהה', 'סה״כ עמודים', 'יחידות', KD_CREDITS_USED_HEADER];
  const reports = [
    [KD_CREDIT_SOURCE_MONTHS, ['חודש', 'תלמידים', ...metrics], provider.months?.map(function(row) {
      return [kdGregorianMonthLabel_(row[0]), ...row.slice(1)];
    })],
    [KD_CREDIT_SOURCE_STUDENTS, ['תלמיד', ...metrics], provider.students]
  ];
  reports.forEach(function(entry) {
    const [name, headers, data] = entry;
    if (!data) return;
    const sheet = book.getSheetByName(name) || book.insertSheet(name);
    const old = sheet.getLastRow();
    const rows = [headers, ...data.map(function(row) {
      const credits = row[row.length - 1];
      return [...row.slice(0, -1), credits / KD_CREDITS_PER_UNIT, credits];
    })];
    if (sheet.getMaxRows() < rows.length) sheet.insertRowsAfter(sheet.getMaxRows(), rows.length - sheet.getMaxRows());
    sheet.getRange(1, 1, rows.length, headers.length).setValues(rows.map(function(row) { return row.map(kdSafeCell_); }));
    if (old > rows.length) sheet.getRange(rows.length + 1, 1, old - rows.length, headers.length).clearContent();
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
    sheet.setRightToLeft(true).setFrozenRows(1);
    if (data.length) sheet.getRange(2, headers.length - 1, data.length, 2).setNumberFormat('#,##0.00#');
  });
}

function kdWriteSharedUsageReport_(report, name, rows, privateHeader, basis) {
  const previous = report.getSheetByName(name);
  const privateColumn = rows[0].indexOf(privateHeader) + 1;
  if (!privateColumn) throw new Error('חסרה כותרת העמודה המיועדת להסרה מהדוח המשותף.');
  if (previous && previous.getLastRow() && previous.getMaxColumns() >= privateColumn &&
      previous.getRange(1, privateColumn).getValue() === privateHeader) {
    previous.getRange(1, privateColumn, previous.getLastRow(), 1).clearContent();
  }
  const values = rows.map(function(row) {
    return row.filter(function(_, index) { return index !== privateColumn - 1; });
  });
  kdWriteUsageReport_(report, name, values).getRange('A1').setNote(basis);
}

function kdQuotaFlag_(balance) {
  if (balance.used > balance.limit) return 'חריגה מהמכסה';
  if (balance.reached) return 'המכסה מוצתה';
  const threshold = balance.alerts.filter(function(value) { return value <= balance.percent; }).pop();
  return threshold ? 'התראה מ־' + threshold + '%' : 'תקין';
}

function kdWriteUsageReport_(book, name, rows) {
  const sheet = book.getSheetByName(name) || book.insertSheet(name);
  const width = rows[0].length;
  const requiredRows = Math.max(2, rows.length);
  if (sheet.getMaxRows() < requiredRows) sheet.insertRowsAfter(sheet.getMaxRows(), requiredRows - sheet.getMaxRows());
  const filter = sheet.getFilter();
  const criteria = filter ? Array.from({ length: width }, function(_, index) {
    return index < filter.getRange().getNumColumns() ? filter.getColumnFilterCriteria(index + 1) : null;
  }) : [];
  if (filter) filter.remove();
  const previous = sheet.getLastRow();
  sheet.getRange(1, 1, requiredRows, name === KD_QUOTA_DETAIL || name === KD_CREDIT_DETAIL ? 2 : 1).setNumberFormat('@');
  sheet.getRange(1, 1, rows.length, width).setValues(rows.map(function(row) { return row.map(kdSafeCell_); }));
  if (previous > rows.length) sheet.getRange(rows.length + 1, 1, previous - rows.length, width).clearContent();
  sheet.setRightToLeft(true).setFrozenRows(1);
  sheet.getRange(1, 1, 1, width).setBackground('#183452').setFontColor('#ffffff').setFontWeight('bold').setWrap(true);
  sheet.setRowHeight(1, 38);
  sheet.setColumnWidths(1, width, 124);
  sheet.setColumnWidth(2, 190);
  const newFilter = sheet.getRange(1, 1, requiredRows, width).createFilter();
  criteria.forEach(function(item, index) { if (item) newFilter.setColumnFilterCriteria(index + 1, item); });
  const length = requiredRows - 1;
  const creditsColumn = rows[0].indexOf(KD_CREDITS_USED_HEADER) + 1;
  if (creditsColumn) sheet.getRange(2, creditsColumn, length, 1).setNumberFormat('#,##0.00#');
  for (const heading of KD_REPORT_MONEY_HEADERS) {
    const column = rows[0].indexOf(heading) + 1;
    if (column) sheet.getRange(2, column, length, 1).setNumberFormat('₪#,##0.00');
  }
  const remainingCreditsColumn = rows[0].indexOf(KD_CREDITS_REMAINING_HEADER) + 1;
  if (remainingCreditsColumn) sheet.getRange(2, remainingCreditsColumn, length, 1).setNumberFormat('#,##0.00##');
  sheet.getRange(2, 3, length, 4).setNumberFormat('#,##0.###');
  sheet.getRange(2, 7, length, 1).setNumberFormat('0.00%');
  sheet.getRange(2, 8, length, 4).setNumberFormat('#,##0');
  if (sheet.getColumnGroupDepth(8) === 0) {
    sheet.getRange('H:K').shiftColumnGroupDepth(1);
    sheet.getColumnGroup(8, 1).collapse();
  }
  const range = sheet.getRange(2, 1, length, width);
  sheet.setConditionalFormatRules([
    SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied('=OR($L2="חריגה מהמכסה",$L2="המכסה מוצתה")')
      .setBackground('#f4cccc').setFontColor('#990000').setRanges([range]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied('=LEFT($L2,5)="התראה"')
      .setBackground('#fce5cd').setFontColor('#783f04').setRanges([range]).build()
  ]);
  return sheet;
}

function kdSafeCell_(value) {
  return typeof value === 'string' && value.startsWith('=') ? "'" + value : value;
}

function kdQuotaUsageIndex_(master, settings) {
  const byStudent = new Map();
  const credits = kdCreditMode_(settings);
  const sheet = master.getSheetByName(credits ? KD_CREDIT_DETAIL : KD_QUOTA_DETAIL);
  if (!sheet) return byStudent;
  const roster = kdQuotaRoster_(master, settings);
  const ambiguous = new Set();
  const rows = sheet.getDataRange().getValues();
  const scale = credits && String(rows[0]?.[2]).includes('קרדיט') ? KD_CHARACTERS_PER_UNIT / KD_CREDITS_PER_UNIT : KD_CHARACTERS_PER_UNIT;
  rows.slice(1).forEach(function(row) {
    if (row[12] !== 'משויך') return;
    const ids = roster[kdName_(row[1])]?.ids;
    if (ids?.size !== 1) return;
    const id = [...ids][0];
    const month = kdMonth_(row[0]);
    if (!month) return;
    const key = month + ':' + id;
    if (byStudent.has(key)) ambiguous.add(key);
    byStudent.set(key, {
      name: row[1], balance: kdQuotaBalance_(Math.round(row[3] * scale), Math.round(row[2] * scale), settings.alerts)
    });
  });
  ambiguous.forEach(function(key) { byStudent.delete(key); });
  return byStudent;
}

function kdQuotaSettingsSheet_(master) {
  const existing = master.getSheetByName(KD_QUOTA_SETTINGS);
  if (existing) return existing;
  const sheet = master.insertSheet(KD_QUOTA_SETTINGS);
  sheet.setRightToLeft(true).setFrozenRows(1);
  sheet.getRange('A1').setValue('כתובות מייל להתראות מכסה').setFontWeight('bold')
    .setNote('הזינו כתובת אחת בכל שורה החל מ־A2, או מספר כתובות מופרדות בפסיקים.');
  sheet.getRange('A:A').setNumberFormat('@');
  sheet.setColumnWidth(1, 360);
  return sheet;
}

function kdReadQuotaRecipients_(sheet) {
  return kdParseQuotaRecipients_(sheet.getDataRange().getDisplayValues().slice(1).map(function(row) { return row[0]; }));
}

function kdParseQuotaRecipients_(entries) {
  return [...new Set(entries.flatMap(function(entry) {
    return String(entry).toLowerCase().split(/[\s,;]+/).filter(Boolean);
  }))];
}

function kdValidateQuotaRecipients_(recipients) {
  if (recipients.some(function(address) {
    return !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(address) || address.length > 254;
  })) throw new Error('אחת מכתובות המייל להתראות אינה תקינה.');
}

function kdSaveQuotaRecipients_(sheet, entries, expected) {
  if (typeof entries !== 'string' || entries.length > 15000 || !Array.isArray(expected)) {
    throw new Error('רשימת נמעני ההתראות אינה תקינה.');
  }
  const current = kdReadQuotaRecipients_(sheet);
  if (JSON.stringify(current) !== JSON.stringify(expected)) {
    throw new Error('רשימת הנמענים השתנתה בשיטס. פתח מחדש את לשונית המכסות לפני שמירה.');
  }
  const recipients = kdParseQuotaRecipients_([entries]);
  kdValidateQuotaRecipients_(recipients);
  const length = Math.max(recipients.length, sheet.getLastRow() - 1);
  if (length) {
    if (sheet.getMaxRows() < length + 1) sheet.insertRowsAfter(sheet.getMaxRows(), length + 1 - sheet.getMaxRows());
    sheet.getRange(2, 1, length, 1).setValues(Array.from({ length: length }, function(_, i) {
      return [kdSafeCell_(recipients[i] || '')];
    }));
    SpreadsheetApp.flush();
  }
  return recipients;
}

function kdQueueAcceptedSubmission_(props, requestId, studentId) {
  if (!kdQuotaConfig_(props).enabled) return;
  props.setProperty(KD_QUOTA_PENDING + requestId, kdCurrentMonth_() + ':' + studentId);
}

function kdTryQuotaMail_(props, master, settings) {
  try {
    kdQuotaMail_(props, master, settings);
  } catch (error) {
    console.error('Kitvei Daat quota email:', error.message);
  }
}

function installKitveiDaatQuotaForm() {
  return kdPrepareQuotaForm_(KD_QUOTA_FORM_CONFIG, 'כתבי דעת – עדכון מכסה אישית');
}

function prepareKitveiDaatReplacementQuotaForm() {
  return kdPrepareQuotaForm_(KD_QUOTA_REPLACEMENT_FORM, 'כתבי דעת – עדכון מכסה אישית (טופס חדש)');
}

function kdPrepareQuotaForm_(property, title) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const props = PropertiesService.getScriptProperties();
    const config = JSON.parse(props.getProperty(property) || '{}');
    const form = config.id ? FormApp.openById(config.id) : FormApp.create(title, false);
    config.id = form.getId();
    // Save the ID first so a retry reuses the draft if a later step fails.
    props.setProperty(property, JSON.stringify(config));
    kdConfigureQuotaForm_(form, config);
    props.setProperty(property, JSON.stringify(config));
    Logger.log('פתח את הטופס לעריכה ופרסם אותו לנמעני ההתראות: ' + form.getEditUrl());
    return form.getEditUrl();
  } finally {
    lock.releaseLock();
  }
}

function kdConfigureQuotaForm_(form, config) {
  form.setDescription('פתחו את הטופס מהקישור במייל החריגה. קוד העדכון ממולא מראש ותקף לשמירה אחת בחודש הנוכחי.')
    .setAllowResponseEdits(false).setCollectEmail(false).setPublishingSummary(false)
    .setConfirmationMessage('הבקשה נקלטה לבדיקה. המכסה תעודכן אם הקוד תקף והמכסה טרם השתנתה.');
  const fields = [
    { key: 'codeId', title: 'קוד עדכון', pattern: '^[a-fA-F0-9]{64}$', help: 'יש להשתמש בקוד שמולא מראש מהקישור במייל.' },
    { key: 'unitsId', title: 'מכסה חודשית חדשה ביחידות', pattern: '^\\d+(?:\\.\\d{1,3})?$', help: 'הזינו מכסה כוללת ביחידות, למשל 10.5. יחידה אחת היא 1,000 תווים.' }
  ];
  const items = form.getItems(FormApp.ItemType.TEXT);
  fields.forEach(function(field) {
    const existing = items.find(function(item) {
      return item.getId() === config[field.key] || item.getTitle() === field.title;
    });
    const item = existing ? existing.asTextItem() : form.addTextItem();
    item.setTitle(field.title).setHelpText(field.help).setRequired(true)
      .setValidation(FormApp.createTextValidation().setHelpText(field.help).requireTextMatchesPattern(field.pattern).build());
    config[field.key] = item.getId();
  });
  const handler = 'applyKitveiDaatQuotaFormResponse';
  if (!ScriptApp.getProjectTriggers().some(function(trigger) {
    return trigger.getHandlerFunction() === handler && trigger.getTriggerSourceId() === config.id;
  })) {
    ScriptApp.newTrigger(handler).forForm(form).onFormSubmit().create();
  }
}

function activateKitveiDaatReplacementQuotaForm() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const props = PropertiesService.getScriptProperties();
    const config = JSON.parse(props.getProperty(KD_QUOTA_REPLACEMENT_FORM) || '{}');
    if (!config.id) throw new Error('יש להריץ קודם את prepareKitveiDaatReplacementQuotaForm.');
    const replacement = kdOpenPublishedQuotaForm_(config);
    if (!replacement) throw new Error('פרסם את הטופס החדש וודא שהוא מקבל תשובות, ואז הרץ שוב.');
    if (!ScriptApp.getProjectTriggers().some(trigger =>
      trigger.getHandlerFunction() === 'applyKitveiDaatQuotaFormResponse' && trigger.getTriggerSourceId() === config.id)) {
      throw new Error('טריגר הטופס חסר. הרץ את פונקציית ההכנה מחשבון מנהל הטופס.');
    }

    const active = JSON.parse(props.getProperty(KD_QUOTA_FORM_CONFIG) || '{}');
    const updates = { [KD_QUOTA_FORM_CONFIG]: JSON.stringify(config) };
    if (active.id && active.id !== config.id) {
      updates[KD_QUOTA_PREVIOUS_FORM + active.id] = JSON.stringify(active);
    }
    props.setProperties(updates);
    props.deleteProperty(KD_QUOTA_REPLACEMENT_FORM);
    Logger.log('הטופס החדש חובר למיילים חדשים: ' + replacement.form.getPublishedUrl());
    return replacement.form.getPublishedUrl();
  } finally {
    lock.releaseLock();
  }
}

function kdOpenPublishedQuotaForm_(config) {
  if (!config.id || !Number.isInteger(config.codeId) || !Number.isInteger(config.unitsId)) return null;
  const form = FormApp.openById(config.id);
  if ((form.supportsAdvancedResponderPermissions() && !form.isPublished()) || !form.isAcceptingResponses()) return null;
  form.getItemById(config.unitsId).asTextItem();
  return { form: form, code: form.getItemById(config.codeId).asTextItem() };
}

function kdQuotaFormForMail_(props) {
  try {
    const config = JSON.parse(props.getProperty(KD_QUOTA_FORM_CONFIG) || '{}');
    return kdOpenPublishedQuotaForm_(config);
  } catch (error) {
    console.error('Kitvei Daat quota form:', error.message);
    return null;
  }
}

function applyKitveiDaatQuotaFormResponse(event) {
  if (!event?.source || !event.response) return;
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const props = PropertiesService.getScriptProperties();
    const formId = event.source.getId();
    const active = JSON.parse(props.getProperty(KD_QUOTA_FORM_CONFIG) || '{}');
    const config = active.id === formId ? active : JSON.parse(props.getProperty(KD_QUOTA_PREVIOUS_FORM + formId) || '{}');
    if (config.id !== formId) return;
    const responses = new Map(event.response.getItemResponses().map(function(answer) {
      return [answer.getItem().getId(), String(answer.getResponse()).trim()];
    }));
    const token = responses.get(config.codeId) || '';
    const value = responses.get(config.unitsId) || '';
    if (!/^[a-f0-9]{64}$/i.test(token) || !/^\d+(?:\.\d{1,3})?$/.test(value)) {
      throw new Error('קוד העדכון או המכסה אינם תקינים.');
    }
    const units = kdValidateQuotaUnits_(Number(value));
    const tokenKey = KD_QUOTA_FORM_EDIT + token;
    const stored = /^(5\d{3}-\d{2}):(\d{9})(:credits)?:(\d+)$/.exec(props.getProperty(tokenKey) || '');
    const month = kdCurrentMonth_();
    const settings = kdQuotaConfig_(props);
    if (!stored || stored[1] !== month || !settings.enabled || kdCreditMode_(settings) !== Boolean(stored[3])) {
      throw new Error('הקישור כבר שימש, פג תוקפו או אינו תקין.');
    }
    const master = kdQuotaMaster_(props);
    const limits = kdQuotaOverrides_(props, master, settings, month);
    const id = stored[2];
    const key = month + ':' + id;
    if (!kdQuotaSearch_(master, settings, new Map(), limits, month, id).some(function(student) { return student.id === id; }) ||
        kdStudentQuotaLimit_(settings, limits, month, id) !== Number(stored[4])) {
      throw new Error('המכסה או השיוך השתנו. יש לעדכן את המכסה בהגדרות התוכנה.');
    }
    kdUpdateStudentQuota_(props, master, settings, limits, month, key, units);
    props.deleteProperty(tokenKey);
  } finally {
    lock.releaseLock();
  }
}

function kdQuotaMail_(props, master, settings) {
  const credits = kdCreditMode_(settings);
  const unit = 'יחידות';
  const divisor = KD_CHARACTERS_PER_UNIT;
  const recipients = kdReadQuotaRecipients_(kdQuotaSettingsSheet_(master));
  kdValidateQuotaRecipients_(recipients);
  const index = kdQuotaUsageIndex_(master, settings);
  const currentMonth = kdCurrentMonth_();
  const records = Object.entries(props.getProperties());
  records.forEach(function(pair) {
    if ((pair[0].startsWith(KD_QUOTA_EDIT) || pair[0].startsWith(KD_QUOTA_FORM_EDIT)) &&
        !pair[1].startsWith(currentMonth + ':')) props.deleteProperty(pair[0]);
  });
  const pending = records.filter(function(pair) { return pair[0].startsWith(KD_QUOTA_PENDING); });
  const journal = master.getSheetByName(KD_QUOTA_MAIL) || master.insertSheet(KD_QUOTA_MAIL);
  if (!journal.getLastRow()) {
    journal.setRightToLeft(true).setFrozenRows(1);
    journal.appendRow(['מזהה התראה', 'תלמיד', 'חודש', 'חריגה', 'אחוז חריגה', 'אחוז ניצול',
      'נשלח בתאריך', 'נמענים', 'מזהה משלוח', 'מדד']);
  }
  if (journal.getRange('D1').getValue() === 'חריגה בתווים') journal.getRange('D1').setValue('חריגה');
  if (!journal.getRange('J1').getValue()) journal.getRange('J1').setValue('מדד');
  const entries = journal.getDataRange().getValues().slice(1);
  const existing = new Set(entries.flatMap(function(row) { return [row[0], row[8]]; }));
  const events = [];
  const firstAlerts = new Map();
  const reset = credits ? kdCreditReset_(props) : null;
  const prefix = reset && reset.month === currentMonth ? 'credits:' + reset.id + ':' : credits ? 'credits:' : '';
  index.forEach(function(usage, key) {
    if (!recipients.length || !key.startsWith(currentMonth + ':') || !usage.balance.used || !usage.balance.reached) return;
    const limitId = prefix + 'limit:' + key;
    const overId = prefix + 'over:' + key;
    if (usage.balance.used > usage.balance.limit ? !existing.has(overId) : !existing.has(limitId) && !existing.has(overId)) {
      const event = { key: key, usage: usage, request: '' };
      events.push(event);
      firstAlerts.set(key, event);
    }
  });
  pending.forEach(function(pair) {
    const [request, key] = pair;
    const usage = index.get(key);
    if (!existing.has(request) && recipients.length && !usage && key.startsWith(currentMonth + ':')) return;
    if (existing.has(request) || !recipients.length || !usage?.balance.reached) {
      props.deleteProperty(request);
      return;
    }
    const first = firstAlerts.get(key);
    if (first && !first.request) {
      first.request = request;
    } else {
      events.push({ key: key, usage: usage, request: request, submissionOnly: true });
    }
  });
  const quotaForm = events.length ? kdQuotaFormForMail_(props) : null;
  events.forEach(function(event) {
    const { key, usage, request, submissionOnly } = event;
    const balance = usage.balance;
    const month = key.split(':')[0];
    const over = Math.max(0, balance.used - balance.limit);
    const percent = function(value) { return value === null ? 'לא מוגדר (המכסה 0)' : value.toFixed(2) + '%'; };
    const overPercent = balance.limit ? over / balance.limit * 100 : null;
    const subject = (over ? 'חריגה ממכסת ה' : 'הגעה למכסת ה') + unit + ' | ' + usage.name;
    const message = ['תלמיד: ' + usage.name, 'חודש: ' + kdMonthLabel_(month), 'מכסת ' + unit + ': ' + balance.limit / divisor,
      unit + ' שנוצלו: ' + balance.used / divisor, 'סך החריגה ב' + unit + ': ' + over / divisor, 'אחוז חריגה: ' + percent(overPercent),
      'אחוז ניצול: ' + percent(balance.percent)].join('\n');
    const serviceUrl = ScriptApp.getService().getUrl();
    if (month !== currentMonth || (!quotaForm && !serviceUrl)) {
      MailApp.sendEmail(recipients.join(','), subject, message);
    } else {
      const token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
      const tokenKey = (quotaForm ? KD_QUOTA_FORM_EDIT : KD_QUOTA_EDIT) + token;
      const stored = credits ? key + ':credits' : key;
      const url = quotaForm ? quotaForm.form.createResponse()
        .withItemResponse(quotaForm.code.createResponse(token)).toPrefilledUrl()
        : serviceUrl + '?action=quota-edit&code=' + encodeURIComponent(token);
      props.setProperty(tokenKey, quotaForm ? stored + ':' + balance.limit : stored);
      const html = '<div dir="rtl"><p>' + kdQuotaHtml_(message).replace(/\n/g, '<br>') +
        '</p><a style="display:inline-block;background:#174c81;padding:10px 18px;color:#fff;text-decoration:none;border-radius:6px" href="' +
        kdQuotaHtml_(url) + '">עדכון יחידות</a></div>';
      try {
        MailApp.sendEmail(recipients.join(','), subject, message + '\nעדכון יחידות: ' + url, { htmlBody: html });
      } catch (error) {
        props.deleteProperty(tokenKey);
        throw error;
      }
    }
    const eventId = submissionOnly ? request : prefix + (over ? 'over:' : 'limit:') + key;
    journal.appendRow([eventId, kdSafeCell_(usage.name), kdMonthLabel_(month), over / divisor, percent(overPercent), percent(balance.percent),
      new Date(), recipients.join(', '), request, unit]);
    SpreadsheetApp.flush();
    if (request) props.deleteProperty(request);
  });
}

function kdStudentQuotaLimit_(settings, limits, month, id) {
  return Math.round((limits.get(month + ':' + id) ?? settings.personalUnits) * KD_CHARACTERS_PER_UNIT);
}

function kdStationQuotaAlerts_(master, settings, month) {
  const credits = kdCreditMode_(settings);
  const data = { enabled: settings.enabled, monthLabel: kdMonthLabel_(month), usageBasis: credits ? 'credits' : 'characters', overages: [], unlinked: [] };
  if (!settings.enabled) return data;
  kdQuotaUsageIndex_(master, settings).forEach(function(entry, key) {
    if (key.startsWith(month + ':') && entry.balance.used > entry.balance.limit) {
      data.overages.push({ id: key.split(':')[1], name: entry.name, used: entry.balance.used, limit: entry.balance.limit });
    }
  });
  const sheet = master.getSheetByName(credits ? KD_CREDIT_DETAIL : KD_QUOTA_DETAIL);
  const rows = sheet ? sheet.getDataRange().getValues().slice(1) : [];
  const missing = new Map();
  rows.forEach(function(row) {
    const period = kdMonth_(row[0]);
    const name = String(row[1] || '').trim();
    if (!period || !name || !['טרם שויך', 'כפילות'].includes(row[12])) return;
    const used = Math.round(Number(row[3]) * KD_CHARACTERS_PER_UNIT);
    if (!Number.isFinite(used) || used <= 0) return;
    const key = period + ':' + kdName_(name);
    const entry = missing.get(key);
    if (entry) {
      entry.used += used;
      entry.duplicate = true;
    } else {
      missing.set(key, { name: name, month: period, monthLabel: row[0], used: used, duplicate: row[12] === 'כפילות' });
    }
  });
  data.unlinked = [...missing.values()];
  return data;
}

function kdLinkStationStudent_(props, master, settings, body) {
  const id = String(body.studentId || '');
  const sourceName = String(body.sourceName || '').trim();
  const key = kdName_(sourceName);
  const mapping = master.getSheetByName(TORADELIA_HANDWRITING_MAPPING_TAB);
  const students = (mapping ? mapping.getDataRange().getDisplayValues().slice(1) : [])
    .filter(function(row) { return kdQuotaMappingId_(row[0]) === id && kdName_(row[1]); });
  if (!/^\d{9}$/.test(id) || students.length !== 1) throw new Error('יש לבחור תלמיד עם רשומה יחידה בגיליון המיפוי.');
  const report = master.getSheetByName(kdCreditMode_(settings) ? KD_CREDIT_DETAIL : KD_QUOTA_DETAIL);
  const rows = report ? report.getDataRange().getValues().slice(1) : [];
  const matching = rows.filter(function(row) { return kdMonth_(row[0]) === body.month && kdName_(row[1]) === key; });
  if (matching.length !== 1 || matching[0][12] !== 'טרם שויך' || !(matching[0][8] > 0)) {
    throw new Error('השורה כבר שויכה, השתנתה או מופיעה בכפילות. רענן את ההתראות.');
  }
  const sameNameRows = rows.filter(function(row) { return kdName_(row[1]) === key && row[8] > 0; });
  if (sameNameRows.some(function(row) { return row[12] === 'כפילות' || row[12] === 'משויך'; })) {
    throw new Error('השם מופיע בשורות נוספות שאינן חד־משמעיות. יש לבדוק את דוח המקור בניהול המלא.');
  }
  const alias = kdName_(settings.overrides[id]?.sourceName);
  const original = kdName_(students[0][1]);
  const roster = kdQuotaRoster_(master, settings);
  if ([...(roster[key]?.ids || [])].some(function(existing) { return existing !== id; })) {
    throw new Error('השם כבר משויך לתלמיד אחר.');
  }
  const names = new Set([alias, original].filter(Boolean));
  if ((alias && alias !== key) || rows.some(function(row) {
    const name = kdName_(row[1]);
    return names.has(name) && name !== key && row[12] === 'משויך' && row[8] > 0;
  })) throw new Error('לתלמיד יש שיוך פעיל בשם אחר. יש לבדוק את השיוך בניהול המלא לפני החלפתו.');
  const overrides = Object.assign({}, settings.overrides, {
    [id]: Object.assign({}, settings.overrides[id], { units: null, sourceName: sourceName })
  });
  const next = kdQuotaValidate_(Object.assign({}, settings, { overrides: overrides }));
  settings.overrides = next.overrides;
  kdStoreQuotaConfig_(props, settings);
  return { alertId: kdManagementAlertId_('unlinked', body.month, key), name: sourceName, studentId: id, used: matching[0][8] };
}

function kdQuotaSearch_(master, settings, index, limits, month, query) {
  const term = kdName_(String(query || '').slice(0, 120));
  if (term.length < 2) throw new Error('יש להזין לפחות שתי אותיות או ספרות.');
  const mapping = master.getSheetByName(TORADELIA_HANDWRITING_MAPPING_TAB);
  const students = new Map();
  const rows = mapping ? mapping.getDataRange().getDisplayValues().slice(1) : [];
  rows.forEach(function(row) {
    const id = kdQuotaMappingId_(row[0]);
    const name = row[1].trim();
    if (/^\d{9}$/.test(id) && (id.includes(term) || kdName_(name).includes(term))) {
      const key = month + ':' + id;
      students.set(id, { id: id, name: name, limit: kdStudentQuotaLimit_(settings, limits, month, id),
        hasPersonalLimit: limits.has(key), balance: index.get(key)?.balance ?? null });
    }
  });
  return [...students.values()].slice(0, 20);
}

function kdUpdateStudentQuota_(props, master, settings, limits, month, key, units) {
  if (kdCurrentMonth_() !== month) throw new Error('התחיל חודש חדש. פתח מחדש את המכסה לפני שמירה.');
  const previous = new Map(limits);
  if (units === null) limits.delete(key);
  else limits.set(key, units);
  kdWritePeriodOverrides_(master, settings, previous, limits, month);
  if (previous.get(key) !== limits.get(key)) {
    const change = (limits.get(key) ?? settings.personalUnits) - (previous.get(key) ?? settings.personalUnits);
    kdQueueAccountEvent_(props, Utilities.getUuid(), 'quota', {
      studentId: key.slice(-9), units: Math.round(change * 1000) / 1000,
      detail: units === null ? 'החזרה למכסת ברירת המחדל' : 'מכסה אישית חדשה: ' + units + ' יחידות'
    });
  }
  return kdTryQuotaRefresh_(props, master, settings, month, limits);
}

function kdTryQuotaRefresh_(props, master, settings, month, limits) {
  try {
    kdSyncUsage_(props, master, settings, month, limits);
    return true;
  } catch (error) {
    console.error('Kitvei Daat quota report refresh:', error.message);
    return false;
  }
}

function kdQuotaHtml_(value) {
  return String(value).replace(/[&<>"']/g, function(character) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character];
  });
}

function kdQuotaEditPage_(params, save) {
  const props = PropertiesService.getScriptProperties();
  const token = String(params.code || '');
  const invalid = 'הקישור כבר שימש, פג תוקפו או אינו תקין.';
  const lock = LockService.getScriptLock();
  try {
    if (!/^[a-f0-9]{64}$/i.test(token)) throw new Error(invalid);
    if (!lock.tryLock(4000)) throw new Error('המכסות מתעדכנות. נסה שוב בעוד כמה רגעים.');
    try {
      const tokenKey = KD_QUOTA_EDIT + token;
      const stored = props.getProperty(tokenKey);
      const key = stored?.replace(/:credits$/, '');
      const month = kdCurrentMonth_();
      if (!key || !key.startsWith(month + ':')) throw new Error(invalid);
      const settings = kdQuotaConfig_(props);
      if (!settings.enabled || kdCreditMode_(settings) !== stored.endsWith(':credits')) throw new Error(invalid);
      const master = kdQuotaMaster_(props);
      const limits = kdQuotaOverrides_(props, master, settings, month);
      kdTryQuotaRefresh_(props, master, settings, month, limits);
      const usage = kdQuotaUsageIndex_(master, settings).get(key);
      if (!usage) throw new Error('נתוני השימוש של הבחור אינם זמינים.');
      const id = key.split(':')[1];
      const balance = kdQuotaBalance_(usage.balance.used, kdStudentQuotaLimit_(settings, limits, month, id), settings.alerts);
      usage.balance = balance;
      usage.unit = 'יחידות';
      if (save) {
        if (String(params.expectedLimit) !== String(balance.limit)) {
          return kdQuotaEditForm_(token, usage, month, 'המכסה השתנתה בינתיים. בדוק את הנתונים ושמור שוב.');
        }
        const value = String(params.units || '');
        if (!/^\d+(?:\.\d{1,3})?$/.test(value)) {
          return kdQuotaEditForm_(token, usage, month, 'יש להזין מספר יחידות תקין, עד שלוש ספרות אחרי הנקודה.');
        }
        const units = Number(value);
        try {
          kdValidateQuotaUnits_(units);
        } catch (error) {
          return kdQuotaEditForm_(token, usage, month, error.message);
        }
        const synced = kdUpdateStudentQuota_(props, master, settings, limits, month, key, units);
        props.deleteProperty(tokenKey);
        return kdQuotaPage_('<p role="status">המכסה של ' + kdQuotaHtml_(usage.name) + ' עודכנה ל־' +
          units + ' ' + usage.unit + ' לחודש ' + kdMonthLabel_(month) + '.</p>' +
          (synced ? '' : '<p>הדוח יוצג עם המכסה החדשה בסנכרון הבא.</p>'));
      }
      return kdQuotaEditForm_(token, usage, month);
    } finally {
      lock.releaseLock();
    }
  } catch (error) {
    console.error('Kitvei Daat quota editor:', error.message);
    return kdQuotaPage_('<p role="alert">' + kdQuotaHtml_(error.message) + '</p>');
  }
}

function kdQuotaEditForm_(token, usage, month, error) {
  const balance = usage.balance;
  const oldUnits = balance.limit / KD_CHARACTERS_PER_UNIT;
  const url = ScriptApp.getService().getUrl();
  return kdQuotaPage_('<h2>' + kdQuotaHtml_(usage.name) + '</h2><p>חודש ' + kdMonthLabel_(month) + '</p>' +
    '<dl><dt>מכסה נוכחית</dt><dd>' + oldUnits + ' ' + usage.unit + '</dd><dt>' + usage.unit + ' שנוצלו</dt><dd>' +
    balance.used / KD_CHARACTERS_PER_UNIT + '</dd><dt>חריגה ב' + usage.unit + '</dt><dd>' +
    Math.max(0, balance.used - balance.limit) / KD_CHARACTERS_PER_UNIT + '</dd></dl>' +
    (error ? '<p role="alert">' + kdQuotaHtml_(error) + '</p>' : '') +
    '<form method="post" target="_top" action="' + kdQuotaHtml_(url) + '">' +
    '<input type="hidden" name="action" value="quota-edit-save"><input type="hidden" name="code" value="' + token +
    '"><input type="hidden" name="expectedLimit" value="' + balance.limit + '">' +
    '<label for="units">מכסת ' + usage.unit + ' חדשה לחודש הזה</label><input id="units" name="units" type="number" min="0" ' +
    'max="10000000" step="0.001" required value="' + oldUnits +
    '"><button type="submit">שמור מכסה</button></form>');
}

function kdQuotaPage_(body, title = 'עדכון יחידות') {
  return HtmlService.createHtmlOutput('<!doctype html><html lang="he" dir="rtl"><head><style>' +
    'body{font:16px system-ui,sans-serif;background:#edf3f9;color:#13304f;margin:0;padding:24px}' +
    'main{max-width:580px;margin:24px auto;background:#fff;border:1px solid #d4e0ec;padding:24px;border-radius:12px}' +
    'h1,h2{margin:0 0 12px}dl{display:grid;grid-template-columns:1fr 1fr;gap:8px}dd{margin:0;font-weight:700}' +
    'form{display:grid;gap:8px;margin-top:20px}input,button{font:inherit;padding:9px;border-radius:6px}' +
    'input{border:1px solid #71879c}button{border:0;background:#174c81;color:white;cursor:pointer}' +
    '[role=alert]{color:#991b1b}</style></head><body><main><h1>' + kdQuotaHtml_(title) + '</h1>' + body +
    '</main></body></html>').setTitle(title + ' · כתבי דעת')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function syncKitveiDaatUsageQuotas() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const props = PropertiesService.getScriptProperties();
    const settings = kdQuotaConfig_(props);
    if (settings.enabled || props.getKeys().some(key => key.startsWith(KD_ACCOUNTS_PENDING))) {
      const master = kdQuotaMaster_(props);
      try {
        kdFlushAccountsJournal_(props, master);
      } catch (error) {
        console.error('Kitvei Daat accounts journal: ' + error.message);
      }
      if (!settings.enabled) return;
      const month = kdCurrentMonth_();
      try {
        kdSyncScanDeclarationControls_(props, master, month);
      } catch (error) {
        console.error('Kitvei Daat declaration controls:', error.message);
      }
      if (settings.requireScanOverageDeclaration) {
        kdScanOverageReviews_(props).forEach(review => {
          if ((review.resolved || review.revokedAt) && review.month !== month) props.deleteProperty(KD_SCAN_OVERAGE + review.id);
        });
      }
      const limits = kdQuotaOverrides_(props, master, settings, month);
      try {
        kdSyncUsage_(props, master, settings, month, limits);
      } finally {
        try {
          kdBackupQuotaData_(props, master, settings);
        } catch (error) {
          console.error('Kitvei Daat backup:', error.message);
        }
      }
    }
  } finally {
    lock.releaseLock();
  }
}

// Mail jobs are independent of routine usage sync. Each job skips work when disabled
// by an empty recipient list, and shares the existing script lock for deduplication.
function sendKitveiDaatQuotaAlerts() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(0)) return;
  try {
    const props = PropertiesService.getScriptProperties();
    const settings = kdQuotaConfig_(props);
    if (!settings.enabled) return;
    const master = kdQuotaMaster_(props);
    const sheet = master.getSheetByName(KD_QUOTA_SETTINGS);
    if (!sheet || !kdReadQuotaRecipients_(sheet).length) return;
    if (settings.requireScanOverageDeclaration) {
      kdScanOverageReviews_(props).forEach(review => kdNotifyScanOverage_(props, master, review));
    }
    kdTryQuotaMail_(props, master, settings);
  } finally {
    lock.releaseLock();
  }
}

function sendKitveiDaatMonthlyReports() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(0)) return;
  try {
    const props = PropertiesService.getScriptProperties();
    const settings = kdQuotaConfig_(props);
    if (!settings.enabled || typeof kdMonthlyReportAfterSync_ !== 'function' ||
        !props.getProperty(KD_MONTHLY_REPORT_STARTED)) return;
    const month = kdCurrentMonth_();
    if (!kdMonthlyReportIsDue_(month, new Date()) ||
        props.getProperty(KD_MONTHLY_REPORT_DELIVERY + month) === 'sent') return;
    const master = kdQuotaMaster_(props);
    const preferences = kdMonthlyReportPreferences_(master);
    if (!preferences?.recipients.length) return;
    kdSyncUsage_(props, master, settings, month, kdQuotaOverrides_(props, master, settings, month));
    kdMonthlyReportAfterSync_(props, master, settings, month);
  } finally {
    lock.releaseLock();
  }
}

function sendKitveiDaatAllNotifications() {
  try {
    sendKitveiDaatQuotaAlerts();
  } catch (error) {
    console.error('Kitvei Daat quota alerts:', error.message);
  }
  sendKitveiDaatMonthlyReports();
}

function installKitveiDaatSeparateMailTriggers() {
  kdInstallMailTriggers_('separate');
}

function installKitveiDaatCombinedMailTrigger() {
  kdInstallMailTriggers_('combined');
}

function kdInstallMailTriggers_(mode) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const master = kdQuotaMaster_(PropertiesService.getScriptProperties());
    if (typeof kdEnsureMonthlyReportSettings_ === 'function') kdEnsureMonthlyReportSettings_(master);
    const handlers = ['sendKitveiDaatQuotaAlerts', 'sendKitveiDaatMonthlyReports', 'sendKitveiDaatAllNotifications'];
    const wanted = mode === 'combined' ? [handlers[2]] : handlers.slice(0, 2);
    const existing = ScriptApp.getProjectTriggers().filter(trigger => handlers.includes(trigger.getHandlerFunction()));
    const retained = new Set();
    existing.forEach(trigger => {
      const name = trigger.getHandlerFunction();
      if (!wanted.includes(name) || retained.has(name)) ScriptApp.deleteTrigger(trigger);
      else retained.add(name);
    });
    wanted.forEach(name => {
      if (!retained.has(name)) ScriptApp.newTrigger(name).timeBased().everyMinutes(15).create();
    });
  } finally {
    lock.releaseLock();
  }
}

function kdName_(name) {
  return String(name || '').normalize('NFKC').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .trim().replace(/\s+/g, ' ').toLowerCase();
}

function kdQuotaMappingId_(value) {
  const id = String(value || '').trim().replace(/^'/, '');
  return /^\d{1,9}$/.test(id) ? id.padStart(9, '0') : '';
}

function kdQuotaRoster_(master, settings) {
  const roster = Object.create(null);
  function add(name, id) {
    const label = String(name || '').trim();
    const key = kdName_(label);
    if (!key || !/^\d{9}$/.test(id)) return;
    const entry = roster[key] || (roster[key] = { name: label, ids: new Set() });
    entry.ids.add(id);
  }
  const mapping = master.getSheetByName(TORADELIA_HANDWRITING_MAPPING_TAB);
  const aliases = new Set(Object.entries(settings.overrides).filter(function(pair) {
    return kdName_(pair[1].sourceName);
  }).map(function(pair) { return pair[0]; }));
  if (mapping) mapping.getDataRange().getDisplayValues().slice(1).forEach(function(row) {
    const id = kdQuotaMappingId_(row[0]);
    add(aliases.has(id) ? settings.overrides[id].sourceName : row[1], id);
  });
  return roster;
}

function kdMonth_(input) {
  const label = String(input || '').replace(/[\u200e\u200f]/g, '').trim();
  const iso = label.match(/^(5\d{3})-(0[1-9]|1[0-3])$/);
  if (iso) return iso[0];
  const parts = label.match(/^(.+?)\s+(\S+)$/);
  if (!parts) return '';
  const year = kdParseHebrewYear_(parts[2]);
  if (!year) return '';
  const name = td_normalizeHeader_(parts[1]);
  const aliases = { מרחשוון: 'חשוון', חשון: 'חשוון', מרחשון: 'חשוון', סיון: 'סיוון', אדרב: 'אדר' };
  const month = KD_HEBREW_MONTHS.findIndex(function(entry) {
    return td_normalizeHeader_(entry) === (aliases[name] || name);
  });
  return month < 0 ? '' : year + '-' + String(month + 1).padStart(2, '0');
}

function kdUsageTable_(values, aliases) {
  for (let index = 0; index < Math.min(25, values.length); index++) {
    const normalized = values[index].map(td_normalizeHeader_);
    const columns = aliases.map(function(names) {
      return normalized.findIndex(function(name) { return names.includes(name); });
    });
    if (columns.every(function(column) { return column >= 0; })) {
      return values.slice(index + 1).map(function(row) {
        return columns.map(function(column) { return String(row[column] ?? '').trim(); });
      }).filter(function(row) { return row[0]; });
    }
  }
  return null;
}

function installKitveiDaatUsageQuotaTrigger() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const triggers = ScriptApp.getProjectTriggers();
    const maintenance = 'syncKitveiDaatUsageQuotas';
    if (!triggers.some(trigger => trigger.getHandlerFunction() === maintenance)) {
      ScriptApp.newTrigger(maintenance).timeBased().everyMinutes(15).create();
    }
    const handler = 'syncKitveiDaatDriveChanges';
    const existing = triggers.filter(trigger => trigger.getHandlerFunction() === handler);
    const props = PropertiesService.getUserProperties();
    const key = 'KD_DRIVE_SYNC_TRIGGER_5_MINUTES';
    let current = existing.find(trigger => trigger.getUniqueId() === props.getProperty(key));
    if (!current) {
      current = ScriptApp.newTrigger(handler).timeBased().everyMinutes(5).create();
      props.setProperty(key, current.getUniqueId());
    }
    existing.filter(trigger => trigger.getUniqueId() !== current.getUniqueId()).forEach(trigger => {
      ScriptApp.deleteTrigger(trigger);
    });
  } finally {
    lock.releaseLock();
  }
}

function syncKitveiDaatDriveChanges() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(0)) return;
  try {
    const props = PropertiesService.getScriptProperties();
    const settings = kdQuotaConfig_(props);
    if (!settings.enabled || !settings.sourceId || !kdCreditMode_(settings)) return;
    const lastSync = JSON.parse(props.getProperty(KD_QUOTA_SYNC) || '[]');
    const modified = DriveApp.getFileById(settings.sourceId).getLastUpdated().getTime();
    if (lastSync[0] === settings.sourceId && lastSync[1] === modified && lastSync[8] === KD_MONEY_REPORT_SCHEMA) return;
    const master = kdQuotaMaster_(props);
    const month = kdCurrentMonth_();
    kdSyncUsage_(props, master, settings, month, kdQuotaOverrides_(props, master, settings, month));
  } finally {
    lock.releaseLock();
  }
}

const KD_ACCOUNTS_JOURNAL = 'יומן פעולות';
const KD_ACCOUNTS_PREVIOUS_JOURNAL = 'יומן חשבונות';
const KD_ACCOUNTS_NAME_HEADER = 'שם תלמיד';
const KD_ACCOUNTS_PENDING = 'KD_ACCOUNTS_EVENT:';
const KD_PAYMENT_JOURNAL = 'יומן הצהרות תשלום';

function kdIsPaymentJournalEvent_(kind) {
  return kind === 'scan-overage-declaration' || kind === 'scan-overage-review' || kind === 'scan-overage-revoked';
}

// Queue events from both the mail sender and the quota manager. Only readers holding
// the script lock write to Sheets, so concurrent sends cannot race with journal writes.
function kdQueueAccountEvent_(props, id, kind, details, at) {
  try {
    props.setProperty(KD_ACCOUNTS_PENDING + id, JSON.stringify({
      at: at || new Date().toISOString(), kind: kind, ...details
    }));
  } catch (error) {
    console.error('Kitvei Daat accounts journal: ' + kind + ' ' + id + ' ' + error.message);
  }
}

function kdJournalStudentNames_(master) {
  const mapping = master.getSheetByName(TORADELIA_HANDWRITING_MAPPING_TAB);
  const names = new Map();
  if (!mapping || mapping.getLastRow() < 2) return names;
  mapping.getRange(2, 1, mapping.getLastRow() - 1, 2).getDisplayValues().forEach(([rawId, rawName]) => {
    const id = kdQuotaMappingId_(rawId);
    const name = String(rawName).trim();
    if (id && name && !names.has(id)) names.set(id, name);
  });
  return names;
}

function kdFlushPaymentJournal_(props, master, accounts, pending) {
  const migrationKey = accounts ? 'KD_PAYMENT_JOURNAL_MIGRATED:' + master.getId() + ':' + accounts.getSheetId() : '';
  const migrate = migrationKey && props.getProperty(migrationKey) !== 'true';
  const oldRows = migrate && accounts.getLastRow() > 1
    ? accounts.getRange(2, 1, accounts.getLastRow() - 1, 8).getValues() : [];
  const migrated = oldRows.flatMap(([id, at, kind, studentId, detail, credits, units, name], index) =>
    id && kdIsPaymentJournalEvent_(kind)
      ? [{ id, at, kind, studentId, detail, name, row: index + 2 }] : []);
  if (pending.length || migrated.length) {
    const sheet = master.getSheetByName(KD_PAYMENT_JOURNAL) || master.insertSheet(KD_PAYMENT_JOURNAL);
    if (!sheet.getLastRow()) {
      sheet.setRightToLeft(true).setFrozenRows(1);
      sheet.getRange('A:F').setNumberFormat('@');
      sheet.appendRow(['מזהה פעולה', 'תאריך ושעה', 'סוג פעולה', 'תעודת זהות', KD_ACCOUNTS_NAME_HEADER, 'פירוט']);
      sheet.hideColumns(1);
    }
    const ids = new Set(sheet.getLastRow() > 1 ? sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues().flat() : []);
    const names = kdJournalStudentNames_(master);
    const rows = [];
    for (const event of [...migrated, ...pending]) {
      if (ids.has(event.id)) continue;
      const studentId = kdQuotaMappingId_(event.studentId);
      const label = event.kind === 'scan-overage-declaration' ? 'הצהרה על רכישת יחידות' :
        event.kind === 'scan-overage-revoked' ? 'ביטול הצהרת תשלום' : 'בדיקת הצהרת תשלום';
      rows.push([event.id, event.at, label, studentId, kdSafeCell_(event.name || names.get(studentId) || ''),
        kdSafeCell_(event.detail || '')]);
      ids.add(event.id);
    }
    if (rows.length) {
      const start = sheet.getLastRow() + 1;
      const end = start + rows.length - 1;
      if (end > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), end - sheet.getMaxRows());
      sheet.getRange(start, 1, rows.length, 6).setValues(rows);
      SpreadsheetApp.flush();
    }
    // Keep the old records until the separate journal contains them.
    for (const event of migrated.reverse()) accounts.deleteRow(event.row);
    if (migrated.length) SpreadsheetApp.flush();
    pending.forEach(event => props.deleteProperty(event.key));
  }
  if (migrate) props.setProperty(migrationKey, 'true');
}

function kdFlushAccountsJournal_(props, master) {
  const pending = [];
  const payment = [];
  for (const [key, value] of Object.entries(props.getProperties())) {
    if (!key.startsWith(KD_ACCOUNTS_PENDING)) continue;
    try {
      const event = JSON.parse(value);
      const destination = kdIsPaymentJournalEvent_(event.kind) ? payment : pending;
      destination.push({ ...event, key, id: key.slice(KD_ACCOUNTS_PENDING.length) });
    } catch (error) {
      console.error('Kitvei Daat accounts journal: invalid event ' + key + ' ' + error.message);
    }
  }
  let sheet = master.getSheetByName(KD_ACCOUNTS_JOURNAL);
  if (!sheet) {
    const previous = master.getSheetByName(KD_ACCOUNTS_PREVIOUS_JOURNAL);
    if (previous) sheet = previous.setName(KD_ACCOUNTS_JOURNAL);
    else if (pending.length) sheet = master.insertSheet(KD_ACCOUNTS_JOURNAL);
  }
  try {
    kdFlushPaymentJournal_(props, master, sheet, payment);
  } catch (error) {
    console.error('Kitvei Daat payment journal:', error.message);
  }
  if (!sheet) return null;
  if (sheet.getMaxColumns() < 8) sheet.insertColumnsAfter(sheet.getMaxColumns(), 8 - sheet.getMaxColumns());
  const hasRows = sheet.getLastRow() > 0;
  const needsNameColumn = hasRows && sheet.getRange('H1').getValue() !== KD_ACCOUNTS_NAME_HEADER;
  if (!pending.length && !needsNameColumn) return sheet;
  const names = kdJournalStudentNames_(master);
  if (!hasRows) {
    sheet.setRightToLeft(true).setFrozenRows(1);
    sheet.getRange('A:E').setNumberFormat('@');
    sheet.getRange('H:H').setNumberFormat('@');
    sheet.appendRow(['מזהה פעולה', 'תאריך ושעה', 'סוג פעולה', 'תעודת זהות', 'פירוט', 'קרדיטים', 'יחידות', KD_ACCOUNTS_NAME_HEADER]);
    sheet.hideColumns(1);
  } else if (needsNameColumn) {
    if (sheet.getLastColumn() >= 8) sheet.insertColumnBefore(8);
    const existingIds = sheet.getLastRow() > 1 ? sheet.getRange(2, 4, sheet.getLastRow() - 1, 1).getDisplayValues() : [];
    const values = [[KD_ACCOUNTS_NAME_HEADER], ...existingIds.map(([id]) => [kdSafeCell_(names.get(kdQuotaMappingId_(id)) || '')])];
    sheet.getRange('H:H').setNumberFormat('@');
    sheet.getRange(1, 8, values.length, 1).setValues(values);
  }
  const ids = new Set(sheet.getLastRow() > 1 ? sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues().flat() : []);
  const scanColumns = pending.some(event => event.scanName) && kdEnsureScanJournalColumns_(sheet);
  const rows = [];
  const processed = [];
  for (const event of pending) {
    if (!ids.has(event.id)) {
      const studentId = kdQuotaMappingId_(event.studentId);
      rows.push([event.id, event.at, event.kind, studentId, kdSafeCell_(event.detail || ''),
        event.credits ?? '', event.units ?? '', kdSafeCell_(names.get(studentId) || ''),
        ...(scanColumns ? [kdSafeCell_(event.scanName || '')] : [])]);
    }
    processed.push(event.key);
  }
  if (rows.length) {
    const start = sheet.getLastRow() + 1;
    const end = start + rows.length - 1;
    if (end > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), end - sheet.getMaxRows());
    sheet.getRange(start, 1, rows.length, scanColumns ? 9 : 8).setValues(rows);
    SpreadsheetApp.flush();
  }
  processed.forEach(key => props.deleteProperty(key));
  return sheet;
}

function kdReadAccountsJournal_(props, master, requestedMonth, offset, kindFilter, query) {
  const kindWanted = String(kindFilter || '').slice(0, 50);
  const words = String(query || '').normalize('NFKC').toLowerCase().trim().slice(0, 120).split(/\s+/).filter(Boolean);
  const sheet = kdFlushAccountsJournal_(props, master);
  const months = new Set([kdCurrentMonth_()]);
  const month = requestedMonth || kdCurrentMonth_();
  months.add(month);
  const summary = { sent: 0, received: 0, creditPurchases: 0, credits: 0, quotaChanges: 0, unitsAdded: 0, resets: 0, providerJobs: 0, providerCredits: 0 };
  const entries = [];
  const linkedColumns = sheet && kdHasScanJournalColumns_(sheet);
  const rows = sheet && sheet.getLastRow() > 1
    ? sheet.getRange(2, 1, sheet.getLastRow() - 1, linkedColumns ? 12 : 8).getValues() : [];
  const linked = new Set(rows.flatMap(row => row[9] ? [String(row[9])] : []));
  const provider = master.getSheetByName(KD_PROVIDER_CHARGES);
  if (provider && provider.getLastRow() > 1) {
    provider.getRange(2, 1, provider.getLastRow() - 1, 9).getValues().forEach(row => rows.push(row));
  }
  rows.forEach(([id, at, kind, studentId, detail, credits, units, studentName, providerMonth, providerId, transcriptAt]) => {
    if (kdIsPaymentJournalEvent_(kind)) return;
    const date = new Date(at);
    if (!Number.isFinite(date.getTime())) return;
    const eventMonth = (String(kind).startsWith('provider-') ? providerMonth : '') || kdHebrewMonthForDate_(Utilities.formatDate(date, 'Asia/Jerusalem', 'yyyy-MM-dd'));
    months.add(eventMonth);
    if (eventMonth !== month) return;
    if (kind === 'sent' || kind === 'hi-sichosi-sent') summary.sent++;
    if (kind === 'received') summary.received++;
    if (kind === 'purchase') {
      summary.creditPurchases++;
      summary.credits += Number(credits);
    }
    if (kind === 'quota' || kind === 'settings') summary.quotaChanges++;
    if (kind === 'quota' && units > 0) summary.unitsAdded += units;
    if (kind === 'reset') summary.resets++;
    if (kind === 'provider-charge' && typeof credits === 'number') {
      summary.providerJobs++;
      summary.providerCredits += credits;
    }
    if (kind === 'provider-charge' && linked.has(String(id))) return;
    if (kindWanted && kind !== kindWanted) return;
    if (words.length) {
      const searchable = [studentName, studentId, detail, id].join(' ').normalize('NFKC').toLowerCase();
      if (!words.every(word => searchable.includes(word))) return;
    }
    entries.push({ id: id, at: date.toISOString(), kind: kind, studentId: String(studentId), transcriptAt: transcriptAt || '',
      studentName: String(studentName || ''), detail: String(detail),
      credits: typeof credits === 'number' ? credits : null, units: typeof units === 'number' ? units : null });
  });
  entries.sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id));
  summary.credits = Math.round(summary.credits * 1000) / 1000;
  summary.unitsAdded = Math.round(summary.unitsAdded * 1000) / 1000;
  summary.providerCredits = Math.round(summary.providerCredits * 1000) / 1000;
  return { month: month, months: [...months].sort().reverse().map(key => ({ key: key, label: kdMonthLabel_(key) })),
    summary: summary, total: entries.length, entries: entries.slice(offset, offset + 50) };
}

const KD_NEDARIM_INPUT = 'תשלומי נדרים פלוס';
const KD_NEDARIM_REVIEW = 'קליטת תשלומי נדרים';
const KD_NEDARIM_BASELINE = 'KD_NEDARIM_BASELINE';
const KD_NEDARIM_TOKEN = 'KD_NEDARIM_TOKEN_';
const KD_NEDARIM_CENTS_PER_UNIT = 180;
const KD_NEDARIM_CATEGORY = 'תשלום עבור סריקות - כתבי דעת (1.8 על כל 1000 תווים) התשלום בכפולות של 1.8';
const KD_NEDARIM_HEADERS = ['מספר עסקה', 'מועד קליטה', 'תעודת זהות', 'שם תלמיד', 'סכום בש״ח', 'יחידות מחושבות',
  'מצב', 'הודעת אישור', 'פירוט', 'יחידות שזוכו', 'מועד זיכוי'];
const KD_NEDARIM_ASSIGNMENT_COLUMN = 12;
const KD_NEDARIM_ASSIGNMENT_HEADER = 'שיוך תלמיד מאומת';
const KD_NEDARIM_MARKER = 'מזהה עסקת נדרים';
const KD_NEDARIM_IDENTITY_PROBLEM = 'ת״ז חסרה או שאינה תואמת תלמיד רשום';

function kdNedarimRows_(master, headersOnly = false) {
  const sheet = master.getSheetByName(KD_NEDARIM_INPUT);
  if (!sheet || sheet.getLastRow() < 1) throw new Error('לשונית תשלומי נדרים פלוס חסרה.');
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0];
  const keys = ['מספר עסקה', 'תאריך ושעה', 'תעודת זהות', 'סכום', 'מטבע', 'קטגוריה', 'מספר אישור', 'סוג עסקה', 'מספר תשלומים'];
  const positions = keys.map(key => headers.indexOf(key));
  if (positions.some(position => position < 0)) throw new Error('כותרות הייבוא של נדרים פלוס השתנו.');
  if (headersOnly || sheet.getLastRow() < 2) return [];
  const optionalKeys = {
    payerName: ['שם משלם', 'שם המשלם', 'שם'],
    phone: ['טלפון', 'טלפון משלם', 'טלפון המשלם'],
    email: ['מייל משלם', 'מייל', 'דוא"ל', 'דוא״ל'],
    receipt: ['מספר קבלה', 'קבלה'],
    comments: ['הערות', 'הערה'],
  };
  const optionalPositions = Object.entries(optionalKeys).map(([key, titles]) =>
    [key, titles.map(title => headers.indexOf(title)).find(position => position >= 0) ?? -1]);
  const width = Math.max(...positions, ...optionalPositions.map(([, position]) => position)) + 1;
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, width).getDisplayValues().map((row, index) => ({
    row: index + 2,
    values: positions.map(position => row[position].trim()),
    details: Object.fromEntries(optionalPositions.map(([key, position]) => [key, position < 0 ? '' : row[position].trim()])),
  })).filter(entry => entry.values.some(Boolean));
}

function fixKitveiDaatNedarimIdColumn() {
  const master = kdQuotaMaster_(PropertiesService.getScriptProperties());
  const sheet = master.getSheetByName(KD_NEDARIM_INPUT);
  if (!sheet || sheet.getLastRow() < 1) throw new Error('לשונית תשלומי נדרים פלוס חסרה.');
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0];
  const column = headers.indexOf('תעודת זהות') + 1;
  if (!column) throw new Error('עמודת תעודת זהות חסרה.');
  sheet.getRange(2, column, sheet.getMaxRows() - 1).setNumberFormat('000000000');
  const rows = sheet.getLastRow() - 1;
  if (!rows) return;
  const ids = sheet.getRange(2, column, rows);
  const formulas = ids.getFormulas();
  ids.getValues().forEach(([value], index) => {
    if (typeof value === 'string' && /^\d{1,8}$/.test(value) && !formulas[index][0]) {
      ids.getCell(index + 1, 1).setNumberFormat('@').setValue(kdQuotaMappingId_(value));
    }
  });
}

function kdNedarimMoney_(raw) {
  const match = /^(\d{1,8}|\d{1,3}(?:,\d{3}){1,2})(?:[.](\d{1,2}))?$/.exec(
    String(raw).trim().replace(/^₪\s*/, '').replace(/\s*₪$/, ''));
  return match ? Number(match[1].replace(/,/g, '')) * 100 + Number((match[2] || '').padEnd(2, '0')) : null;
}

function kdNedarimPaymentIssue_(values, cents) {
  const [, , , , currency, category, confirmation, type, installments] = values;
  if (category.replace(/\s+/g, ' ') !== KD_NEDARIM_CATEGORY) return 'קטגוריה שונה מקטגוריית רכישת היחידות';
  if (!['ILS', '1', 'ש״ח'].includes(currency)) return 'העסקה אינה בשקלים';
  if (!/^[A-Za-z0-9]{1,25}$/.test(confirmation) || /^0+$/.test(confirmation) || confirmation === '1111111') {
    return 'אין מספר אישור לחיוב בנדרים';
  }
  if (/זיכוי|ביטול|החזר|הוראת קבע|הו["״']?ק/i.test(type) || Number(installments) > 1) return 'סוג העסקה דורש בירור';
  return !cents || cents % KD_NEDARIM_CENTS_PER_UNIT !== 0 ? 'הסכום אינו כפולה מדויקת של 1.80 ש״ח' : '';
}

function kdNedarimClassify_(entry, names, assignedId) {
  const [transaction, date, sourceId, amount] = entry.values;
  const studentId = assignedId || kdQuotaMappingId_(sourceId);
  const cents = kdNedarimMoney_(amount);
  const name = names.get(studentId) || '';
  const problem = !/^[1-9]\d{0,19}$/.test(transaction) ? 'מזהה עסקה חסר או שאינו תקין' :
    !/^\d{9}$/.test(studentId) || !name ? KD_NEDARIM_IDENTITY_PROBLEM : kdNedarimPaymentIssue_(entry.values, cents);
  return { transaction, date, studentId, name, cents, units: problem ? 0 : cents / KD_NEDARIM_CENTS_PER_UNIT, problem };
}

function kdNedarimLedgerWidth_(ledger) {
  return ledger.getMaxColumns() >= KD_NEDARIM_ASSIGNMENT_COLUMN &&
    ledger.getRange(3, KD_NEDARIM_ASSIGNMENT_COLUMN).getDisplayValue() === KD_NEDARIM_ASSIGNMENT_HEADER
    ? KD_NEDARIM_ASSIGNMENT_COLUMN : KD_NEDARIM_HEADERS.length;
}

function kdNedarimSourceRevision_(entry, includeComments = true) {
  const comments = String(entry.details?.comments || '').trim();
  return kdManagementAlertId_('nedarim-source', ...entry.values, ...(includeComments && comments ? [comments] : []));
}

function kdNedarimAssignmentMatches_(entry, assignment) {
  const includeComments = assignment.version === 2;
  if (assignment.source === kdNedarimSourceRevision_(entry, includeComments)) return true;
  const originalId = assignment.originalStudentId;
  if (!originalId || kdQuotaMappingId_(originalId) !== kdQuotaMappingId_(entry.values[2])) return false;
  const values = entry.values.slice();
  values[2] = originalId;
  return assignment.source === kdNedarimSourceRevision_({ ...entry, values }, includeComments);
}

function kdNedarimCommentStudent_(entry, names) {
  const note = kdName_(entry.details?.comments);
  const numbers = [...new Set([...note.matchAll(/(?:^|[^0-9])([0-9]{9})(?![0-9])/g)].map(match => match[1]))];
  if (!numbers.length) return null;
  if (numbers.length !== 1) return { issue: 'בהערות מופיעה יותר מתעודת זהות אחת' };
  const studentId = numbers[0];
  const name = names.get(studentId);
  const nameParts = note
    .replace(/(?:תעודת זהות|ת\.?\s*["״׳']?\s*ז\.?|מספר זהות)\s*[:：-]?\s*/g, '')
    .replace(new RegExp('(^|[^0-9])' + studentId + '(?![0-9])', 'g'), '$1')
    .split(/[·|;\n]/)
    .map(part => part.replace(/^[\s,.:–—-]+|[\s,.:–—-]+$/g, '')
      .replace(/^(?:שם התלמיד|שם הבחור|שם מלא|שם)\s*[:：-]\s*/, ''));
  if (name && nameParts.includes(kdName_(name))) return { studentId, name };
  return { issue: 'השם ותעודת הזהות בהערות אינם תואמים תלמיד רשום' };
}

function kdNedarimAssignment_(record) {
  const raw = record[KD_NEDARIM_ASSIGNMENT_COLUMN - 1];
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    if (/^[A-Za-z0-9_-]{43}$/.test(value?.source || '') && /^\d{9}$/.test(value.studentId)) return value;
  } catch (_) {}
  return { invalid: true };
}

function kdNedarimClassifyForLedger_(entry, names, record) {
  const assignment = record ? kdNedarimAssignment_(record) : null;
  const payment = kdNedarimClassify_(entry, names, assignment?.studentId);
  if (assignment && (!kdNedarimAssignmentMatches_(entry, assignment) || assignment.studentId !== String(record[2]))) {
    payment.problem = 'פרטי עסקת המקור השתנו לאחר השיוך';
  }
  return payment;
}

function kdNedarimAssignmentIssue_(props, entry, cents) {
  const time = kdNedarimDate_(entry.values[1]);
  if (!Number.isFinite(time)) return 'תאריך העסקה אינו ניתן לאימות';
  if (time <= Number(props.getProperty(KD_NEDARIM_BASELINE))) return 'העסקה קדמה להפעלת קליטת התשלומים';
  return kdNedarimPaymentIssue_(entry.values, cents);
}

function kdNedarimDate_(value) {
  const text = String(value ?? '').trim();
  for (const [pattern, format] of [
    [/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2}$/, 'dd/MM/yyyy HH:mm:ss'],
    [/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/, 'dd/MM/yyyy HH:mm'],
    [/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/, 'yyyy-MM-dd HH:mm:ss'],
  ]) {
    if (!pattern.test(text)) continue;
    try {
      const date = Utilities.parseDate(text, 'Asia/Jerusalem', format);
      if (Utilities.formatDate(date, 'Asia/Jerusalem', format) === text) return date.valueOf();
    } catch (_) {
      return NaN;
    }
  }
  return NaN;
}

function kdNedarimDisplayDate_(value) {
  const text = String(value ?? '').trim();
  // Older exports converted a Sheets Date to its English string with a GMT offset.
  const nativeDate = /^([A-Za-z]{3} [A-Za-z]{3} \d{2} \d{4} \d{2}:\d{2}:\d{2} GMT[+-]\d{4})(?: \([^\r\n]*\))?$/.exec(text);
  const time = nativeDate ? Date.parse(nativeDate[1]) : kdNedarimDate_(text);
  return Number.isFinite(time) ? Utilities.formatDate(new Date(time), 'Asia/Jerusalem', 'dd/MM/yyyy HH:mm:ss') : '';
}

function kdNedarimPhone_(value) {
  const phone = String(value ?? '').trim();
  // Repair the domestic formats for which Sheets can drop a single leading zero.
  const digits = phone.replace(/[ -]/g, '');
  return /^(?:[57]\d{8}|[23489]\d{7})$/.test(digits) ? '0' + phone : phone;
}

function kdNedarimLedger_(master, create) {
  let sheet = master.getSheetByName(KD_NEDARIM_REVIEW);
  if (!sheet && create) {
    sheet = master.insertSheet(KD_NEDARIM_REVIEW);
    sheet.setRightToLeft(true).setFrozenRows(3);
    sheet.getRange('A:A').setNumberFormat('@');
    sheet.getRange('C:C').setNumberFormat('@');
    sheet.getRange('A1:B2').setValues([['מצב זיכוי לעסקאות חדשות', 'ידני'], ['כתובת מנהל לאישור תשלומים', '']]);
    sheet.getRange('B1').setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['ידני', 'אוטומטי'], true)
      .setAllowInvalid(false).build());
    sheet.getRange(3, 1, 1, KD_NEDARIM_HEADERS.length).setValues([KD_NEDARIM_HEADERS]).setFontWeight('bold');
  }
  if (!sheet || sheet.getRange(3, 1, 1, KD_NEDARIM_HEADERS.length).getDisplayValues()[0]
    .some((heading, index) => heading !== KD_NEDARIM_HEADERS[index])) throw new Error('כותרות יומן קליטת נדרים אינן תקינות.');
  return sheet;
}

function kdNedarimApprovalCode_(props, transaction, studentId) {
  const code = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  props.setProperty(KD_NEDARIM_TOKEN + code, JSON.stringify({ transaction, studentId, expires: Date.now() + 30 * 86400000 }));
  return code;
}

function kdNedarimFlushJournal_(props, master) {
  try { kdFlushAccountsJournal_(props, master); }
  catch (error) { console.error('Kitvei Daat Nedarim journal:', error.name || 'Error'); }
}

function kdNedarimMarkCredited_(props, ledger, row, payment, units, previousDate) {
  ledger.getRange(row, 7, 1, 5).setValues([['זוכה', ledger.getRange(row, 8).getDisplayValue(),
    '', units, previousDate || new Date()]]);
  SpreadsheetApp.flush();
  kdQueueAccountEvent_(props, 'nedarim:' + payment.transaction, 'quota', {
    studentId: payment.studentId, name: payment.name, units,
    detail: 'תשלום נדרים פלוס #' + payment.transaction + ' · ' + payment.cents / 100 + ' ש״ח',
  });
}

function kdNedarimRecordedCredit_(master, payment) {
  for (const name of [KD_QUOTA_OVERRIDES, KD_CREDIT_OVERRIDES]) {
    const sheet = master.getSheetByName(name);
    if (!sheet || sheet.getLastRow() < 2 || sheet.getMaxColumns() < 6 ||
        sheet.getRange(1, 5).getDisplayValue() !== KD_NEDARIM_MARKER) continue;
    const match = sheet.getRange(2, 5, sheet.getLastRow() - 1).createTextFinder(payment.transaction).matchEntireCell(true).findNext();
    if (match) {
      const values = sheet.getRange(match.getRow(), 1, 1, 6).getValues()[0];
      if (String(values[1]) !== payment.studentId || !Number.isSafeInteger(values[5]) || values[5] <= 0) {
        throw new Error('עסקה זו כבר מופיעה במכסות עם נתונים שונים.');
      }
      return { at: values[3], units: values[5] };
    }
  }
  return null;
}

function kdVerifyOverageNedarim_(props, master, studentId, month, paymentKey, reservedTransaction) {
  if (!props.getProperty(KD_NEDARIM_BASELINE)) return null;
  const ledger = kdNedarimLedger_(master, false);
  const width = kdNedarimLedgerWidth_(ledger);
  const records = ledger.getLastRow() < 4 ? [] : ledger.getRange(4, 1, ledger.getLastRow() - 3, width).getValues();
  const byTransaction = new Map();
  records.forEach((record, index) => {
    const id = String(record[0]);
    byTransaction.set(id, byTransaction.has(id) ? null : { record, row: index + 4 });
  });
  const sourceByTransaction = new Map();
  for (const source of kdNedarimRows_(master)) {
    const id = source.values[0];
    sourceByTransaction.set(id, sourceByTransaction.has(id) ? null : source);
  }
  const names = kdJournalStudentNames_(master);
  let candidate = null;
  for (const [transaction, source] of sourceByTransaction) {
    if (!source || (reservedTransaction && transaction !== reservedTransaction)) continue;
    const known = byTransaction.get(transaction);
    if (known === null || (known?.record[6] === 'זוכה' && !reservedTransaction)) continue;
    const assignment = known ? kdNedarimAssignment_(known.record) : null;
    const comment = assignment ? null : kdNedarimCommentStudent_(source, names);
    if (comment?.issue) continue;
    const payment = assignment ? kdNedarimClassifyForLedger_(source, names, known.record)
      : kdNedarimClassify_(source, names, comment?.studentId);
    if (payment.studentId !== studentId || payment.problem || kdNedarimAssignmentIssue_(props, source, payment.cents)) continue;
    if (known && (Math.round(Number(known.record[4]) * 100) !== payment.cents ||
        (!comment?.studentId && String(known.record[2]) !== studentId))) continue;
    const time = kdNedarimDate_(payment.date);
    if (time > Date.now() || kdHebrewMonthForDate_(Utilities.formatDate(new Date(time), 'Asia/Jerusalem', 'yyyy-MM-dd')) !== month) continue;
    if (!candidate || time > candidate.time || (time === candidate.time && transaction.localeCompare(candidate.payment.transaction) > 0)) {
      candidate = { source, known, payment, comment, time };
    }
  }
  if (!candidate) return null;
  const { source, known, payment, comment } = candidate;
  props.setProperty(paymentKey, payment.transaction);
  let row = known?.row;
  let record = known?.record;
  if (!known) {
    const directId = kdQuotaMappingId_(source.values[2]);
    record = [payment.transaction, new Date(), kdSafeCell_(directId), kdSafeCell_(names.get(directId) || ''),
      payment.cents / 100, payment.units, 'ממתין לאישור', '', '', '', ''];
    ledger.appendRow(record);
    row = ledger.getLastRow();
  }
  if (comment?.studentId && !kdNedarimAssignment_(record) && record[6] !== 'זוכה') {
    kdNedarimSaveAssignment_(ledger, row, record, source, payment, 'ממתין לאישור');
  }
  const units = record[6] === 'זוכה' ? Number(record[9]) : kdNedarimCredit_(props, master, ledger, row, payment, payment.units);
  if (!Number.isSafeInteger(units) || units <= 0) throw new Error('זיכוי התשלום לא הושלם.');
  const alertId = kdManagementAlertId_('nedarim-declaration-topup', payment.transaction);
  const key = KD_MANAGEMENT_ALERT_READ + alertId;
  const previousAlert = props.getProperty(key);
  if (!previousAlert) {
    const [, date, , , currency, category, confirmation, type, installments] = source.values;
    kdArchiveManagementAlert_(props, master, {
      alertId, studentId, name: payment.name, transaction: payment.transaction, units, cents: payment.cents,
      date: kdNedarimDisplayDate_(date), currency, category, confirmation, type, installments,
    }, KD_VERIFIED_TOPUP_ALERT, month, true);
    props.setProperty(key, 'unread');
  }
  kdNedarimFlushJournal_(props, master);
  return payment;
}

function kdNedarimCredit_(props, master, ledger, row, payment, units) {
  const prior = kdNedarimRecordedCredit_(master, payment);
  if (prior) {
    kdNedarimMarkCredited_(props, ledger, row, payment, prior.units, prior.at);
    return prior.units;
  }
  const settings = kdQuotaConfig_(props);
  if (!settings.enabled) throw new Error('מכסות השימוש כבויות.');
  const month = kdCurrentMonth_();
  const limits = kdQuotaOverrides_(props, master, settings, month);
  const current = kdStudentQuotaLimit_(settings, limits, month, payment.studentId);
  const next = kdValidateQuotaUnits_((current + units * KD_CHARACTERS_PER_UNIT) / KD_CHARACTERS_PER_UNIT);
  const name = kdCreditMode_(settings) ? KD_CREDIT_OVERRIDES : KD_QUOTA_OVERRIDES;
  const sheet = master.getSheetByName(name) || master.insertSheet(name);
  if (!sheet.getLastRow()) {
    sheet.setRightToLeft(true).setFrozenRows(1);
    sheet.getRange('A:B').setNumberFormat('@');
    sheet.appendRow(['חודש עברי', 'תעודת זהות', kdCreditMode_(settings) ? 'מכסה בקרדיטים' : 'מכסה ביחידות', 'עודכן בתאריך']);
  }
  if (sheet.getMaxColumns() < 6) sheet.insertColumnsAfter(sheet.getMaxColumns(), 6 - sheet.getMaxColumns());
  const marker = sheet.getRange(1, 5).getDisplayValue();
  if (marker !== KD_NEDARIM_MARKER) {
    if (sheet.getLastColumn() > 4) throw new Error('עמודות זיהוי העסקאות בגיליון המכסות כבר בשימוש.');
    sheet.getRange('E:E').setNumberFormat('@');
    sheet.getRange(1, 5, 1, 2).setValues([[KD_NEDARIM_MARKER, 'יחידות שזוכו מנדרים']]);
  }
  if (kdCurrentMonth_() !== month) throw new Error('התחיל חודש חדש. נסה שוב.');
  sheet.appendRow([month, payment.studentId, kdQuotaToStorage_(next, settings), new Date(), payment.transaction, units]);
  SpreadsheetApp.flush();
  kdNedarimMarkCredited_(props, ledger, row, payment, units);
  return units;
}

function kdNedarimNotifyManager_(props, ledger, row, payment, recipients) {
  if (!recipients.length) {
    ledger.getRange(row, 9).setValue('לא הוגדרו נמענים בהגדרות המכסות');
    return;
  }
  const url = ScriptApp.getService().getUrl();
  if (!url || !url.endsWith('/exec')) throw new Error('פריסת האישור לנדרים אינה זמינה.');
  const code = kdNedarimApprovalCode_(props, payment.transaction, payment.studentId);
  const link = url + '?action=nedarim-payment&code=' + code;
  // Reserve the notification before contacting Gmail. Ambiguous sends require review.
  ledger.getRange(row, 8).setValue('ניסיון שליחה');
  SpreadsheetApp.flush();
  try {
    GmailApp.sendEmail(recipients.join(','), 'כתבי דעת — תשלום נדרים ממתין לאישור',
      'עסקה מספר ' + payment.transaction + '\nתלמיד: ' + payment.name + ' (' + payment.studentId + ')\n' +
      'סכום: ' + payment.cents / 100 + ' ש״ח\nיחידות: ' + payment.units + '\n\nפתיחת טופס האישור: ' + link);
    ledger.getRange(row, 8).setValue('נשלחה');
    ledger.getRange(row, 9).clearContent();
  } catch (error) {
    ledger.getRange(row, 8, 1, 2).setValues([['דורשת בדיקה', 'לא התקבל אישור לשליחת ההודעה. בדוק בדואר היוצא.']]);
  }
}

function kdNedarimPendingAlerts_(props, master) {
  if (!props.getProperty(KD_NEDARIM_BASELINE)) return [];
  const ledger = kdNedarimLedger_(master, false);
  return ledger.getLastRow() < 4 ? [] : ledger.getRange(4, 1, ledger.getLastRow() - 3, kdNedarimLedgerWidth_(ledger)).getValues()
    .filter(row => row[6] === 'ממתין לאישור' && Number.isSafeInteger(row[5]) && row[5] > 0)
    .map(kdNedarimPendingEntry_).reverse();
}

function kdNedarimPendingEntry_(record) {
  const [transaction, at, studentId, name, amount, units] = record;
  return { transaction: String(transaction), at: new Date(at).toISOString(), studentId: String(studentId),
    name, cents: Math.round(Number(amount) * 100), units, assigned: Boolean(record[KD_NEDARIM_ASSIGNMENT_COLUMN - 1]) };
}

// Alerts show the original payer identity separately from the verified student.

function kdNedarimVerificationAlerts_(props, master) {
  if (!props.getProperty(KD_NEDARIM_BASELINE)) return [];
  const ledger = kdNedarimLedger_(master, false);
  if (ledger.getLastRow() < 4) return [];
  const records = ledger.getRange(4, 1, ledger.getLastRow() - 3, kdNedarimLedgerWidth_(ledger)).getValues()
    .filter(record => ['חריגה', 'דורשת בדיקה'].includes(record[6]) ||
      (record[6] === 'ממתין לזיכוי אוטומטי' && Boolean(record[8])));
  if (!records.length) return [];
  const byTransaction = new Map();
  try {
    for (const entry of kdNedarimRows_(master)) {
      // Do not associate payer details without a unique, nonempty transaction identifier.
      const key = entry.values[0];
      if (key) byTransaction.set(key, byTransaction.has(key) ? null : entry);
    }
  } catch (_) {
    // Preserve alerts already recorded in the ledger when the source or roster cannot be read.
    console.error('Kitvei Daat: verification alert details could not be loaded.');
  }
  const names = kdJournalStudentNames_(master);
  return records.flatMap(record => {
    const transaction = String(record[0]);
    const entry = byTransaction.get(transaction);
    const [ , date = '', sourceStudentId, amount, currency = '', category = '', confirmation = '', type = '', installments = ''] = entry?.values || [];
    const suggestion = entry ? kdNedarimCommentStudent_(entry, names) : null;
    const assignment = kdNedarimAssignment_(record);
    const originalStudentId = String(assignment?.originalStudentId ?? record[2] ?? '').trim();
    const studentId = assignment?.studentId || String(sourceStudentId ?? originalStudentId).trim();
    const cents = kdNedarimMoney_(entry ? amount : record[4]);
    const estimatedUnits = cents && cents % KD_NEDARIM_CENTS_PER_UNIT === 0 && ['ILS', '1', 'ש״ח'].includes(currency) ? cents / KD_NEDARIM_CENTS_PER_UNIT : null;
    const loggedAt = new Date(record[1]);
    return [{
      transaction, date: kdNedarimDisplayDate_(date), at: Number.isFinite(loggedAt.valueOf()) ? loggedAt.toISOString() : '',
      studentId, originalStudentId, name: String(record[3] || ''), payerName: entry?.details?.payerName || '', phone: kdNedarimPhone_(entry?.details?.phone),
      email: entry?.details?.email || '', receipt: entry?.details?.receipt || '', comments: entry?.details?.comments || '',
      cents, amount: amount || '', currency, category, confirmation, type, installments, estimatedUnits,
      detail: String(record[8] || KD_NEDARIM_IDENTITY_PROBLEM),
      suggestedStudentId: assignment ? '' : suggestion?.studentId || '',
      suggestedStudentName: assignment ? '' : suggestion?.name || '',
      sourceAvailable: Boolean(entry), assigned: Boolean(assignment),
      sourceRevision: entry ? kdNedarimSourceRevision_(entry) : '',
      canAssign: Boolean(!assignment?.invalid && (assignment || ['חריגה', 'דורשת בדיקה'].includes(record[6])) && entry && /^[1-9]\d{0,19}$/.test(transaction) &&
        cents === Math.round(Number(record[4]) * 100) && !kdNedarimAssignmentIssue_(props, entry, cents) &&
        (!assignment || kdNedarimAssignmentMatches_(entry, assignment))),
    }];
  }).reverse();
}

function kdNedarimLedgerPayment_(master, transaction) {
  const ledger = kdNedarimLedger_(master, false);
  const match = ledger.getLastRow() > 3 && ledger.getRange(4, 1, ledger.getLastRow() - 3)
    .createTextFinder(transaction).matchEntireCell(true).findNext();
  if (!match) throw new Error('העסקה לא נמצאה ביומן הקליטה.');
  const row = match.getRow();
  const logged = ledger.getRange(row, 1, 1, kdNedarimLedgerWidth_(ledger)).getValues()[0];
  return { ledger, row, logged };
}

function kdNedarimUniqueSource_(master, transaction) {
  const matches = kdNedarimRows_(master).filter(entry => entry.values[0] === transaction);
  if (matches.length !== 1) throw new Error('העסקה חסרה או מופיעה יותר מפעם אחת.');
  return matches[0];
}

function kdNedarimPaymentForApproval_(master, transaction) {
  const { ledger, row, logged } = kdNedarimLedgerPayment_(master, transaction);
  if (logged[6] === 'זוכה') return { ledger, row, logged };
  if (logged[6] !== 'ממתין לאישור') throw new Error('העסקה אינה ממתינה לאישור.');
  const source = kdNedarimUniqueSource_(master, transaction);
  const payment = kdNedarimClassifyForLedger_(source, kdJournalStudentNames_(master), logged);
  if (payment.problem || payment.studentId !== String(logged[2]) ||
      payment.cents !== Math.round(Number(logged[4]) * 100)) throw new Error('פרטי העסקה השתנו או דורשים בירור.');
  return { ledger, row, logged, source, payment };
}

function kdNedarimAssignStudent_(props, master, request) {
  if (!props.getProperty(KD_NEDARIM_BASELINE)) throw new Error('קליטת תשלומי נדרים טרם הופעלה.');
  const { ledger, row, logged } = kdNedarimLedgerPayment_(master, request.transaction);
  if (Math.round(Number(logged[4]) * 100) !== request.expectedCents) throw new Error('סכום העסקה השתנה. רענן את ההתראות.');
  const existing = kdNedarimAssignment_(logged);
  if (existing?.invalid) throw new Error('רישום שיוך העסקה אינו תקין.');
  if (existing && existing.studentId !== request.studentId) throw new Error('העסקה כבר שויכה לתלמיד אחר.');
  if (logged[6] === 'זוכה') {
    if (!existing) throw new Error('העסקה כבר זוכתה.');
    kdNedarimFlushJournal_(props, master);
    return { pendingPayment: null, creditedUnits: Number(logged[9]), studentName: String(logged[3]) };
  }
  if (!['חריגה', 'דורשת בדיקה'].includes(logged[6]) &&
      !(existing && ['ממתין לאישור', 'ממתין לזיכוי אוטומטי'].includes(logged[6]))) {
    throw new Error('העסקה אינה ממתינה לשיוך.');
  }

  const mode = ledger.getRange('B1').getDisplayValue();
  if (mode !== request.expectedMode) throw new Error('מצב הזיכוי השתנה. רענן את ההתראות.');
  const source = kdNedarimUniqueSource_(master, request.transaction);
  if (kdNedarimSourceRevision_(source) !== request.sourceRevision) throw new Error('פרטי המקור השתנו. רענן את ההתראות.');
  const names = kdJournalStudentNames_(master);
  const payment = existing ? kdNedarimClassifyForLedger_(source, names, logged) : kdNedarimClassify_(source, names, request.studentId);
  const issue = payment.problem || kdNedarimAssignmentIssue_(props, source, payment.cents);
  if (issue) throw new Error(issue);
  if (payment.cents !== request.expectedCents) throw new Error('סכום העסקה השתנה. רענן את ההתראות.');
  if (!existing && kdNedarimRecordedCredit_(master, payment)) throw new Error('העסקה כבר זוכתה.');

  const automatic = existing ? logged[6] === 'ממתין לזיכוי אוטומטי' && mode === 'אוטומטי' : mode === 'אוטומטי';
  const state = automatic ? 'ממתין לזיכוי אוטומטי' : 'ממתין לאישור';
  if (!existing) {
    kdNedarimSaveAssignment_(ledger, row, logged, source, payment, state);
  } else if (logged[6] !== state) {
    ledger.getRange(row, 7).setValue(state);
    logged[6] = state;
  }

  const output = { pendingPayment: automatic ? null : kdNedarimAlertState_(props, [kdNedarimPendingEntry_(logged)], 'nedarim-pending')[0],
    creditedUnits: 0, studentName: payment.name };
  if (automatic) {
    try {
      output.creditedUnits = kdNedarimCredit_(props, master, ledger, row, payment, payment.units);
    } catch (error) {
      ledger.getRange(row, 9).setValue(kdSafeCell_(error.message));
      output.creditError = error.message;
    }
    kdNedarimFlushJournal_(props, master);
  }
  return output;
}

function kdNedarimSaveAssignment_(ledger, row, logged, source, payment, state) {
  if (ledger.getMaxColumns() < KD_NEDARIM_ASSIGNMENT_COLUMN) {
    ledger.insertColumnsAfter(ledger.getMaxColumns(), KD_NEDARIM_ASSIGNMENT_COLUMN - ledger.getMaxColumns());
  }
  const header = ledger.getRange(3, KD_NEDARIM_ASSIGNMENT_COLUMN);
  const label = header.getDisplayValue();
  if (label !== KD_NEDARIM_ASSIGNMENT_HEADER) {
    if (label || ledger.getLastColumn() >= KD_NEDARIM_ASSIGNMENT_COLUMN) throw new Error('עמודת תיעוד השיוך כבר בשימוש.');
    header.setValue(KD_NEDARIM_ASSIGNMENT_HEADER);
  }
  const assignment = JSON.stringify({ studentId: payment.studentId, originalStudentId: source.values[2], source: kdNedarimSourceRevision_(source), version: 2 });
  const updated = [payment.studentId, kdSafeCell_(payment.name), payment.cents / 100, payment.units, state, '', '', '', '', assignment];
  ledger.getRange(row, 3, 1, updated.length).setValues([updated]);
  SpreadsheetApp.flush();
  logged.splice(2, updated.length, ...updated);
}

function kdNedarimPaymentPage_(params, save) {
  const code = String(params.code || '');
  const props = PropertiesService.getScriptProperties();
  const lock = LockService.getScriptLock();
  try {
    if (!/^[0-9a-f]{64}$/.test(code)) throw new Error('קישור האישור אינו תקין.');
    if (!lock.tryLock(4000)) throw new Error('המכסות מתעדכנות. נסה שוב בעוד רגע.');
    try {
      const tokenKey = KD_NEDARIM_TOKEN + code;
      const token = JSON.parse(props.getProperty(tokenKey) || 'null');
      if (!token || Date.now() >= token.expires) throw new Error('קישור האישור פג תוקף או כבר שימש.');
      const master = kdQuotaMaster_(props);
      const { ledger, row, logged, payment } = kdNedarimPaymentForApproval_(master, token.transaction);
      if ((token.studentId && token.studentId !== String(logged[2])) ||
          (kdNedarimAssignment_(logged) && token.studentId !== String(logged[2]))) {
        throw new Error('שיוך התלמיד השתנה. יש לפתוח את האישור העדכני.');
      }
      if (logged[6] === 'זוכה') return kdQuotaPage_('<p>העסקה כבר זוכתה.</p>', 'אישור תשלום נדרים');
      if (save) {
        const units = Number(params.units);
        if (params.confirm !== 'yes' || !/^[1-9]\d*$/.test(String(params.units || '')) ||
            !Number.isSafeInteger(units) || units > 10000000) throw new Error('נדרש אישור מפורש ומספר יחידות שלם.');
        const credited = kdNedarimCredit_(props, master, ledger, row, payment, units);
        kdNedarimFlushJournal_(props, master);
        props.deleteProperty(tokenKey);
        return kdQuotaPage_('<p role="status">העסקה זוכתה ב־' + credited + ' יחידות.</p>', 'אישור תשלום נדרים');
      }
      return kdQuotaPage_('<p>' + kdQuotaHtml_(payment.name) + ' · עסקה ' + kdQuotaHtml_(payment.transaction) + ' · ' +
        payment.cents / 100 + ' ש״ח</p><form method="post" target="_top" action="' +
        kdQuotaHtml_(ScriptApp.getService().getUrl()) + '">' +
        '<input type="hidden" name="action" value="nedarim-payment-confirm"><input type="hidden" name="code" value="' + code + '">' +
        '<label for="units">יחידות להוספה למכסה בחודש הנוכחי</label><input type="number" id="units" name="units" min="1" ' +
        'max="10000000" step="1" value="' + payment.units + '" required>' +
        '<label><input type="checkbox" name="confirm" value="yes" required> אני מאשר להוסיף את היחידות</label>' +
        '<button type="submit">אשר וזכה</button></form>', 'אישור תשלום נדרים');
    } finally {
      lock.releaseLock();
    }
  } catch (error) {
    return kdQuotaPage_('<p role="alert">' + kdQuotaHtml_(error.message) + '</p>', 'אישור תשלום נדרים');
  }
}

function syncKitveiDaatNedarimPayments() {
  const props = PropertiesService.getScriptProperties();
  const baseline = props.getProperty(KD_NEDARIM_BASELINE);
  if (!baseline) return;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(4000)) return;
  try {
    const master = kdQuotaMaster_(props);
    const ledger = kdNedarimLedger_(master, false);
    const automatic = ledger.getRange('B1').getDisplayValue() === 'אוטומטי';
    const records = ledger.getLastRow() > 3 ? ledger.getRange(4, 1, ledger.getLastRow() - 3, kdNedarimLedgerWidth_(ledger)).getValues() : [];
    const history = new Map(records.map((record, index) => [String(record[0]), { record, row: index + 4 }]));
    const source = kdNedarimRows_(master);
    const duplicates = new Set();
    const ids = new Set();
    for (const { values } of source) {
      if (ids.has(values[0])) duplicates.add(values[0]);
      ids.add(values[0]);
    }
    const names = kdJournalStudentNames_(master);
    const settingsSheet = master.getSheetByName(KD_QUOTA_SETTINGS);
    const manager = ledger.getRange('B2').getDisplayValue().trim();
    const configured = settingsSheet ? kdReadQuotaRecipients_(settingsSheet) : [];
    const recipients = manager ? [manager] : configured.length === 1 ? configured : [];
    if (recipients.length) kdValidateQuotaRecipients_(recipients);
    for (const sourceRow of source) {
      const key = sourceRow.values[0] || 'חסר:' + sourceRow.row;
      let existing = history.get(key);
      const payment = kdNedarimClassifyForLedger_(sourceRow, names, existing?.record);
      const commentMatch = !existing || (existing.record[6] !== 'זוכה' && !kdNedarimAssignment_(existing.record))
        ? kdNedarimCommentStudent_(sourceRow, names) : null;
      if (!existing) {
        const time = kdNedarimDate_(payment.date);
        if (Number.isFinite(time) && time <= Number(baseline)) continue;
        const problem = commentMatch?.issue || (commentMatch?.studentId ? 'נמצא תלמיד מתאים לפי ההערות' : '') ||
          payment.problem || (duplicates.has(payment.transaction) ? 'מזהה העסקה מופיע יותר מפעם אחת' : '') ||
          (!Number.isFinite(time) ? 'תאריך העסקה אינו ניתן לאימות' : '');
        const state = commentMatch ? 'דורשת בדיקה' : problem ? 'חריגה' : automatic ? 'ממתין לזיכוי אוטומטי' : 'ממתין לאישור';
        const record = [kdSafeCell_(key), new Date(), kdSafeCell_(payment.studentId), kdSafeCell_(payment.name), payment.cents === null ? '' : payment.cents / 100,
          payment.units || '', state, '', problem, '', ''];
        ledger.appendRow(record);
        existing = { record, row: ledger.getLastRow() };
        history.set(key, existing);
      }
      const { record, row } = existing;
      if (commentMatch) {
        const detail = commentMatch.issue || 'נמצא תלמיד מתאים לפי ההערות';
        if (!['חריגה', 'דורשת בדיקה'].includes(record[6]) || record[8] !== detail) {
          ledger.getRange(row, 7, 1, 3).setValues([['דורשת בדיקה', record[7], detail]]);
          record[6] = 'דורשת בדיקה';
          record[8] = detail;
        }
        if (automatic && commentMatch.studentId && !duplicates.has(payment.transaction) &&
            /^[1-9]\d{0,19}$/.test(payment.transaction) &&
            !kdNedarimAssignmentIssue_(props, sourceRow, payment.cents) &&
            payment.cents === Math.round(Number(record[4]) * 100)) {
          try {
            kdNedarimAssignStudent_(props, master, { transaction: payment.transaction, studentId: commentMatch.studentId,
              expectedCents: payment.cents, expectedMode: 'אוטומטי', sourceRevision: kdNedarimSourceRevision_(sourceRow) });
          } catch (failure) {
            ledger.getRange(row, 9).setValue(kdSafeCell_(failure.message));
          }
        }
        continue;
      }
      if (payment.problem || duplicates.has(payment.transaction) || payment.studentId !== String(record[2]) ||
          payment.cents !== Math.round(Number(record[4]) * 100)) {
        if (record[6] === 'ממתין לאישור' || record[6] === 'ממתין לזיכוי אוטומטי') {
          ledger.getRange(row, 7, 1, 3).setValues([['חריגה', record[7], 'פרטי העסקה השתנו או דורשים בירור']]);
          record[6] = 'חריגה';
        }
        continue;
      }
      if (record[6] === 'ממתין לזיכוי אוטומטי' && !automatic) {
        ledger.getRange(row, 7).setValue('ממתין לאישור');
        record[6] = 'ממתין לאישור';
      }
      if (record[6] === 'ממתין לאישור' && !record[7]) kdNedarimNotifyManager_(props, ledger, row, payment, recipients);
      if (record[6] === 'ממתין לזיכוי אוטומטי' && automatic) {
        try { kdNedarimCredit_(props, master, ledger, row, payment, payment.units); }
        catch (failure) { ledger.getRange(row, 9).setValue(kdSafeCell_(failure.message)); }
      }
    }
    kdNedarimFlushJournal_(props, master);
    for (const key of props.getKeys()) {
      if (!key.startsWith(KD_NEDARIM_TOKEN)) continue;
      const token = JSON.parse(props.getProperty(key) || 'null');
      if (token && token.expires <= Date.now()) props.deleteProperty(key);
    }
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
}

function installKitveiDaatNedarimPayments() {
  const props = PropertiesService.getScriptProperties();
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const master = kdQuotaMaster_(props);
    kdNedarimRows_(master, true);
    kdNedarimLedger_(master, true);
    if (!props.getProperty(KD_NEDARIM_BASELINE)) props.setProperty(KD_NEDARIM_BASELINE, String(Date.now()));
    const handler = 'syncKitveiDaatNedarimPayments';
    const installed = ScriptApp.getProjectTriggers().filter(trigger => trigger.getHandlerFunction() === handler);
    if (!installed.length) ScriptApp.newTrigger(handler).timeBased().everyHours(1).create();
    installed.slice(1).forEach(trigger => ScriptApp.deleteTrigger(trigger));
    console.log('Kitvei Daat Nedarim intake installed. Previous transactions are excluded.');
  } finally {
    lock.releaseLock();
  }
}

const KD_SCAN_JOURNAL_COLUMNS = ['שם המסמך שנשלח', 'מזהה חיוב תמלול', 'תאריך ושעת תמלול', 'חודש חיוב תמלול'];
const KD_SCAN_MATCH_WINDOW_MS = 180000;

function kdHasScanJournalColumns_(sheet) {
  return sheet.getLastColumn() >= 12 && sheet.getRange(1, 9, 1, 4).getDisplayValues()[0]
    .every((value, i) => value === KD_SCAN_JOURNAL_COLUMNS[i]);
}

function kdEnsureScanJournalColumns_(sheet) {
  if (kdHasScanJournalColumns_(sheet)) return true;
  if (sheet.getLastColumn() > 8) return false;
  if (sheet.getMaxColumns() < 12) sheet.insertColumnsAfter(sheet.getMaxColumns(), 12 - sheet.getMaxColumns());
  sheet.getRange(1, 9, 1, 4).setValues([KD_SCAN_JOURNAL_COLUMNS]);
  sheet.getRange('I:L').setNumberFormat('@');
  return true;
}

function kdScanJournalFilename_(value) {
  return String(value || '').normalize('NFKC').replace(/[\u200e\u200f]/g, '').trim()
    .replace(/^pdf[.](\d{9}(?:-\d+)?)$/i, '$1').replace(/\.(?:pdf|docx?)$/i, '').replace(/\s+/g, ' ').toLowerCase();
}

function kdUniqueScanChargeMatches_(scans, charges) {
  const byStudent = new Map();
  for (const scan of scans) {
    if (!byStudent.has(scan.studentId)) byStudent.set(scan.studentId, []);
    byStudent.get(scan.studentId).push(scan);
  }
  const candidateCounts = new Map();
  const pairs = [];
  for (const charge of charges) {
    const observed = Date.parse(charge.scanAt || charge.timestamp);
    const file = kdScanJournalFilename_(charge.file);
    const proofread = /הגה/.test(charge.action);
    if (!file || !Number.isFinite(observed) || (!proofread && !/תמלול|תימלול/.test(charge.action))) continue;
    const candidates = (byStudent.get(charge.studentId) || []).filter(scan => {
      const sent = Date.parse(scan.at);
      return scan.proofread === proofread && Math.abs(observed - sent) <= KD_SCAN_MATCH_WINDOW_MS &&
        ((scan.name && file === kdScanJournalFilename_(scan.name)) || file === charge.studentId ||
          (file.startsWith(charge.studentId + '-') && /^\d+$/.test(file.slice(charge.studentId.length + 1))));
    });
    for (const scan of candidates) candidateCounts.set(scan.row, (candidateCounts.get(scan.row) || 0) + 1);
    if (candidates.length === 1) pairs.push({ scan: candidates[0], charge });
  }
  return pairs.filter(pair => candidateCounts.get(pair.scan.row) === 1);
}

function kdReconcileScanCharges_(sheet, charges) {
  if (!sheet || !charges.length || sheet.getLastRow() < 2 || !kdEnsureScanJournalColumns_(sheet)) return 0;
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 12).getValues();
  const linked = new Set(rows.flatMap(row => row[9] ? [String(row[9])] : []));
  const scans = [];
  rows.forEach(([id, at, kind, studentId, detail, credits, units, name, scanName, providerId], index) => {
    if (kind !== 'sent' || !/^sent-/.test(String(id)) || !/^\d{9}$/.test(String(studentId)) || providerId ||
        credits !== '' || units !== '' || !['סריקה לתמלול', 'סריקת הגהה'].includes(detail)) return;
    scans.push({ row: index + 2, at, studentId: String(studentId), proofread: detail === 'סריקת הגהה', name: scanName });
  });
  const matches = kdUniqueScanChargeMatches_(scans, charges.filter(item => !linked.has(item.id)));
  for (const { scan, charge } of matches) {
    const existing = rows[scan.row - 2];
    const credits = charge.credits / KD_MILLICREDITS_PER_CREDIT;
    // The amounts and the identity of the source charge are written together.
    sheet.getRange(scan.row, 6, 1, 7).setValues([[credits, credits / KD_CREDITS_PER_UNIT, existing[7], existing[8],
      charge.id, charge.timestamp, charge.month]]);
  }
  return matches.length;
}


/** Run once from Apps Script to reconcile historical entries already present in the two journals. */
function reconcileKitveiDaatPreviousScanCharges() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const props = PropertiesService.getScriptProperties();
    const master = kdQuotaMaster_(props);
    const journal = kdFlushAccountsJournal_(props, master);
    const report = master.getSheetByName(KD_PROVIDER_CHARGES);
    if (!journal || !report || report.getLastRow() < 2) return 0;
    const charges = report.getRange(2, 1, report.getLastRow() - 1, 9).getValues().flatMap(
      ([id, timestamp, kind, studentId, detail, credits, , , month]) => {
        if (kind !== 'provider-charge' || !id || !/^\d{9}$/.test(String(studentId)) || !/^[\d.]+$/.test(String(credits)) || !(Number(credits) > 0)) return [];
        const [action, file] = String(detail).split(' · ');
        if (!file || !/\.(?:pdf|docx?)$/i.test(file) && !/^pdf\.\d{9}(?:-\d+)?$/i.test(file)) return [];
        return [{ id, timestamp, studentId: String(studentId), action, file, credits: kdCreditCount_(credits), month }];
      });
    const count = kdReconcileScanCharges_(journal, charges);
    SpreadsheetApp.flush();
    console.log('Kitvei Daat historical scans joined: ' + count);
    return count;
  } finally {
    lock.releaseLock();
  }
}
