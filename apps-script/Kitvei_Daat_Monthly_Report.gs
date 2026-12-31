const KD_MONTHLY_REPORT_SETTINGS = 'הגדרות דוח חודשי';
const KD_MONTHLY_REPORT_VISITS = 'ספירת משתמשים חודשית';
const KD_MONTHLY_REPORT_SECRET = 'KD_MONTHLY_REPORT_VISIT_SECRET';
const KD_MONTHLY_REPORT_STARTED = 'KD_MONTHLY_REPORT_STARTED_AT';
const KD_COMPACT_REPORT_FORM = 'KD_COMPACT_MONTHLY_REPORT_FORM_ID';

function prepareKitveiDaatMonthlyReport() {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const props = PropertiesService.getScriptProperties();
    const master = kdQuotaMaster_(props);
    let sheet = master.getSheetByName(KD_MONTHLY_REPORT_SETTINGS);
    if (!sheet) {
      sheet = master.insertSheet(KD_MONTHLY_REPORT_SETTINGS).setRightToLeft(true);
      sheet.getRange('A1:B3').setValues([
        ['הגדרה', 'ערך'],
        ['נמעני הדוח החודשי', 'לפי הגדרות התראות המכסה'],
        ['תעריף חישוב בש״ח ליחידה', 1.8],
      ]);
      sheet.setFrozenRows(1).setColumnWidth(1, 230).setColumnWidth(2, 420);
    }
    const { recipients } = kdMonthlyReportPreferences_(master);
    const form = kdEnsureCompactMonthlyForm_(props, recipients);
    const triggers = ScriptApp.getProjectTriggers();
    if (!triggers.some(trigger => trigger.getHandlerFunction() === 'syncKitveiDaatUsageQuotas')) {
      ScriptApp.newTrigger('syncKitveiDaatUsageQuotas').timeBased().everyMinutes(15).create();
    }
    if (!props.getProperty(KD_MONTHLY_REPORT_SECRET)) {
      props.setProperty(KD_MONTHLY_REPORT_SECRET, Utilities.getUuid());
    }
    if (!props.getProperty(KD_MONTHLY_REPORT_STARTED)) {
      props.setProperty(KD_MONTHLY_REPORT_STARTED, new Date().toISOString());
    }
    console.log(JSON.stringify({ formReady: form.isAcceptingResponses(), recipients: recipients.length,
      formUrl: form.getPublishedUrl(), monthlyReportEnabled: true }));
  } finally {
    lock.releaseLock();
  }
}

function sendKitveiDaatMonthlyReportTest() {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const props = PropertiesService.getScriptProperties();
    const master = kdQuotaMaster_(props);
    const preferences = kdMonthlyReportPreferences_(master);
    const recipient = String(Session.getEffectiveUser().getEmail() || '').trim().toLowerCase();
    if (!recipient) throw new Error('לא נמצאה כתובת החשבון למשלוח הניסיון.');
    if (MailApp.getRemainingDailyQuota() < 1) throw new Error('מכסת המיילים היומית מוצתה.');
    const settings = kdQuotaConfig_(props);
    const report = kdMonthlyReportSource_(props, master, settings, kdCurrentMonth_());
    const form = kdEnsureCompactMonthlyForm_(props, [...new Set([...(preferences?.recipients || []), recipient])]);
    const now = new Date();
    report.notes.unshift('משלוח ניסיון. נתוני החודש נכון ל־' +
      Utilities.formatDate(now, 'Asia/Jerusalem', 'dd/MM/yyyy HH:mm') + '.');
    const expires = now.getTime() + KD_MONTHLY_REPORT_EDIT_MS;
    const pdf = kdMonthlyReportPdf_(report, 0);
    const token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    const record = { recipient, report, revision: 0, expires, test: true };
    const message = kdMonthlyReportMessage_(form, record, token, pdf);
    props.setProperty(KD_MONTHLY_REPORT_EDIT + token, JSON.stringify(record));
    MailApp.sendEmail(message);
    console.log(JSON.stringify({ sent: 1, attachment: pdf.getName(), bytes: pdf.getBytes().length }));
  } finally {
    lock.releaseLock();
  }
}

function kdRecordMonthlyReportVisit_(body) {
  if (!isAuthorizedTranscriptionToken_(body.token) || !/^\d{9}$/.test(body.studentId || '')) {
    return transcriptionJsonOutput_({ ok: false, error: 'פרטי הכניסה אינם תקינים.' });
  }
  const props = PropertiesService.getScriptProperties();
  const secret = props.getProperty(KD_MONTHLY_REPORT_SECRET);
  const response = { ok: true, metric: 'characters' };
  if (!secret) return transcriptionJsonOutput_(response);

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) {
    return transcriptionJsonOutput_({ ok: false, error: 'ספירת המשתמשים מתעדכנת.' });
  }
  try {
    const master = kdQuotaMaster_(props);
    const sheet = master.getSheetByName(KD_MONTHLY_REPORT_VISITS) ||
      master.insertSheet(KD_MONTHLY_REPORT_VISITS).setRightToLeft(true).setFrozenRows(1);
    if (!sheet.getLastRow()) {
      sheet.getRange('A:B').setNumberFormat('@');
      sheet.appendRow(['מזהה חודש עברי', 'מזהה משתמש חודשי']);
    }
    const month = kdCurrentMonth_();
    const digest = Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(month + ':' + body.studentId, secret));
    const rows = sheet.getLastRow() - 1;
    const seen = rows > 0 && sheet.getRange(2, 2, rows, 1).createTextFinder(digest).matchEntireCell(true).matchCase(true).findNext();
    if (!seen) {
      sheet.appendRow([month, digest]);
      SpreadsheetApp.flush();
    }
    return transcriptionJsonOutput_(response);
  } finally {
    lock.releaseLock();
  }
}

const KD_MONTHLY_REPORT_DELIVERY = 'KD_MONTHLY_REPORT_DELIVERY:';
const KD_MONTHLY_REPORT_EDIT = 'KD_MONTHLY_REPORT_EDIT:';
const KD_MONTHLY_CHARACTERS_PER_PAGE = 1400;
const KD_MONTHLY_REPORT_EDIT_MS = 30 * 86400000;
const KD_MONTHLY_REPORT_FIELDS = [
  ['users', 'משתמשים רשומים שנכנסו בעמדות המדווחות', 0],
  ['students', 'בחורים בתקציב', 0],
  ['defaultPages', 'מכסת ברירת מחדל לבחור (עמודים)', 3],
  ['defaultAmount', 'תקציב ברירת מחדל לבחור (ש״ח)', 2],
  ['budgetPages', 'סך התקציב לכל הבחורים (עמודים)', 3],
  ['budgetAmount', 'סך התקציב לכל הבחורים (ש״ח)', 2],
  ['scannedPages', 'עמודים שנסרקו בפועל', 0],
  ['usageAmount', 'סך עלות השימוש (ש״ח)', 2],
  ['overCount', 'בחורים שחרגו מהמכסה המקורית', 0],
  ['overPercent', 'אחוז חריגה ממוצע אצל החורגים', 2],
  ['overPages', 'סך החריגה לפני תשלומים (עמודים)', 3],
  ['overAmount', 'סך החריגה לפני תשלומים (ש״ח)', 2],
  ['paidCount', 'מתוך החורגים: בחורים ששילמו', 0],
  ['paidPages', 'סך התשלומים בשווי עמודים', 3],
  ['paidAmount', 'סך התשלומים שהתקבלו (ש״ח)', 2],
  ['remainingPages', 'חריגה שנותרה אחרי התשלומים (עמודים)', 3],
  ['remainingAmount', 'חריגה שנותרה אחרי התשלומים (ש״ח)', 2],
  ['unmatchedPages', 'עמודים שלא שויכו למכסה אישית', 0],
];

function kdMonthlyReportPreferences_(master) {
  const sheet = master.getSheetByName(KD_MONTHLY_REPORT_SETTINGS);
  if (!sheet) return null;
  const quotaSettings = master.getSheetByName(KD_QUOTA_SETTINGS);
  const recipients = quotaSettings ? kdReadQuotaRecipients_(quotaSettings) : [];
  kdValidateQuotaRecipients_(recipients);
  return { recipients };
}

function kdMonthlyReportIsDue_(month, now) {
  const timezone = 'Asia/Jerusalem';
  if (Number(Utilities.formatDate(now, timezone, 'H')) < 9) return false;
  const localDate = Utilities.formatDate(now, timezone, 'yyyy-MM-dd');
  const day = Date.parse(localDate + 'T00:00:00Z');
  const monthDaysAgo = days => kdHebrewMonthForDate_(new Date(day - days * 86400000).toISOString().slice(0, 10));
  return monthDaysAgo(0) === month && monthDaysAgo(28) === month && monthDaysAgo(29) !== month;
}

function kdMonthlyReportSource_(props, master, settings, month) {
  const charges = master.getSheetByName(KD_PROVIDER_CHARGES);
  if (!charges || props.getProperty(KD_PROVIDER_DETAILED_SOURCE) !== settings.sourceId ||
      charges.getRange(1, 11).getDisplayValue() !== 'עמודים') {
    throw new Error('הדוח החודשי ממתין לדוח ספק עם פירוט עמודים.');
  }
  const jobs = charges.getDataRange().getValues().slice(1).filter(row => row[8] === month);
  const balance = (master.getSheetByName(KD_PROVIDER_BALANCE)?.getDataRange().getValues().slice(1) || [])
    .find(row => kdMonth_(row[0]) === month);
  if (!jobs.length && !balance) throw new Error('דוח הספק עדיין אינו כולל נתונים לחודש המבוקש.');
  return kdMonthlyReportFromJobs_(props, master, month, jobs.map(row => ({
    studentId: row[3], studentName: row[7], timestamp: row[1], credits: row[2] === 'provider-charge' ? Number(row[5]) : 0,
    addedCredits: Number(row[12] || (row[2] === 'provider-credit' ? row[5] : 0)),
    characters: row[9], pages: row[2] === 'provider-credit' ? 0 : row[10],
  })), balance?.[5]);
}

function kdMonthlyNedarimPayments_(master, month) {
  if (!master.getSheetByName(KD_NEDARIM_INPUT)) return null;
  const accepted = new Map();
  for (const { values } of kdNedarimRows_(master)) {
    const [id, date, , amount] = values;
    const cents = kdNedarimMoney_(amount);
    if (!/^[1-9]\d{0,19}$/.test(id) || kdNedarimPaymentIssue_(values, cents)) continue;
    const localDate = kdNedarimDisplayDate_(date);
    if (!localDate || kdHebrewMonthForDate_(localDate.slice(0, 10).split('/').reverse().join('-')) !== month) continue;
    if (!accepted.has(id)) accepted.set(id, cents);
    else if (accepted.get(id) !== cents) accepted.set(id, null);
  }
  const cents = [...accepted.values()].reduce((total, cents) => total + (cents ?? 0), 0);
  return { shekels: cents / 100, credits: cents / KD_NEDARIM_CENTS_PER_UNIT * KD_CREDITS_PER_UNIT };
}

function kdMonthlyReportFromJobs_(props, master, month, jobs, closing) {
  const reset = kdCreditReset_(props);
  const rows = jobs.filter(job => (job.credits || job.pages > 0) && kdProviderJobInResetPeriod_(month, job.timestamp, reset));
  if (rows.some(row => !Number.isSafeInteger(row.pages) || row.pages < 0)) {
    throw new Error('מספר העמודים חסר באחת מעבודות החודש.');
  }
  const studentIdsByName = new Map();
  for (const job of jobs) {
    const id = kdQuotaMappingId_(job.studentId);
    const name = kdName_(job.studentName);
    if (name && id) studentIdsByName.set(name, id);
  }
  const students = new Set(rows.map(job => {
    const name = kdName_(job.studentName);
    return kdQuotaMappingId_(job.studentId) || studentIdsByName.get(name) || name;
  }).filter(Boolean));
  const scannedPages = rows.reduce((sum, row) => sum + row.pages, 0);
  const knownCharacters = rows.every(row => Number.isSafeInteger(row.characters) && row.characters >= 0);
  const characters = knownCharacters ? rows.reduce((sum, row) => sum + row.characters, 0) : '';
  const chargedCredits = rows.reduce((sum, row) => sum + row.credits, 0);
  const providerBalance = kdProviderPeriodBalance_(month, reset, closing, jobs);
  const { usedCredits: usageCredits, remainingCredits, packageShekels, packageCredits } =
    kdMonthlyPurchasedUsage_(month, chargedCredits, kdMonthlyCreditPurchases_(master).get(month), providerBalance);
  const notes = [];
  if (!knownCharacters) notes.push('מספר התווים חסר בחלק מעבודות החודש.');
  return {
    layout: 'compact', monthLabel: kdMonthLabel_(month), users: students.size, scannedPages, characters, usageCredits, remainingCredits,
    packageShekels, packageCredits, nedarimPayments: kdMonthlyNedarimPayments_(master, month), notes,
  };
}

function kdMonthlyReportAfterSync_(props, master, settings, month) {
  if (!props.getProperty(KD_MONTHLY_REPORT_STARTED)) return;
  const preferences = kdMonthlyReportPreferences_(master);
  if (!preferences) return;
  const now = new Date();
  if (!preferences.recipients.length || !kdMonthlyReportIsDue_(month, now)) return;
  const deliveryKey = KD_MONTHLY_REPORT_DELIVERY + month;
  if (props.getProperty(deliveryKey) === 'sent') return;

  const plan = JSON.parse(props.getProperty(deliveryKey) || 'null') || { recipients: preferences.recipients, sent: {}, sending: '' };
  // An ambiguous mail result must be investigated before retrying to avoid a duplicate.
  if (plan.sending) return;
  const report = kdMonthlyReportSource_(props, master, settings, month);
  const form = kdEnsureCompactMonthlyForm_(props, preferences.recipients);
  const cutoff = Utilities.formatDate(now, 'Asia/Jerusalem', 'HH:mm');
  report.notes.push('הנתונים נכונים עד כ״ט ' + kdMonthLabel_(month) + ' בשעה ' + cutoff + '.');
  const issuedAt = now.getTime();
  for (const key of props.getKeys()) {
    if (key.startsWith(KD_MONTHLY_REPORT_EDIT) && JSON.parse(props.getProperty(key)).expires <= issuedAt) {
      props.deleteProperty(key);
    }
  }
  for (const recipient of plan.recipients) {
    if (plan.sent[recipient] || !preferences.recipients.includes(recipient)) continue;
    if (MailApp.getRemainingDailyQuota() < 1) throw new Error('מכסת המיילים היומית מוצתה.');
    const token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    const record = { recipient: recipient, report: report, revision: 0, expires: issuedAt + KD_MONTHLY_REPORT_EDIT_MS };
    const message = kdMonthlyReportMessage_(form, record, token);
    plan.sending = recipient;
    props.setProperties({ [deliveryKey]: JSON.stringify(plan), [KD_MONTHLY_REPORT_EDIT + token]: JSON.stringify(record) });
    MailApp.sendEmail(message);
    plan.sent[recipient] = true;
    plan.sending = '';
    props.setProperty(deliveryKey, JSON.stringify(plan));
  }
  props.setProperty(deliveryKey, 'sent');
}

function kdMonthlyReportFormat_(value, decimals) {
  if (value === '') return 'חסר נתון';
  return Number(value).toFixed(decimals).replace(/(\.\d*?[1-9])0+$|\.0+$/, '$1');
}

function kdMonthlyReportMessage_(form, record, token, pdf) {
  const report = record.report;
  const url = form ? kdMonthlyReportCorrectionUrl_(form, record, token) : '';
  const subject = (record.onDemand ? 'כתבי דעת — דוח שימוש מעודכן ' : 'כתבי דעת — דוח חודשי ') + report.monthLabel + (record.revision ? ' (מתוקן)' : '') +
    (record.test ? ' — ניסיון' : '');
  const intro = record.revision ? 'מצורף הדוח המתוקן.' : record.onDemand ? 'מצורף דוח השימוש המעודכן בפורמט PDF.' : 'מצורף הדוח החודשי בפורמט PDF.';
  const escape = kdQuotaHtml_;
  const htmlBody = '<table role="presentation" dir="rtl" lang="he" width="100%" style="border-collapse:collapse"><tr>' +
    '<td align="right" dir="rtl" style="text-align:right;font:16px Arial;color:#342113">' +
    '<h2 style="color:#805122">' + escape(subject) + '</h2><p>' + intro + '</p>' +
    (url ? '<p style="margin:24px 0"><a style="color:#fff8f0;background:#805122;padding:10px 16px;border-radius:6px" href="' +
      escape(url) + '">עריכת נתוני הדוח</a></p>' : '') + '</td></tr></table>';
  return { to: record.recipient, subject: subject,
    body: [subject, intro, ...(url ? ['עריכת נתוני הדוח — ' + url] : [])].join('\n'),
    htmlBody: htmlBody, name: 'כתבי דעת', attachments: [pdf || kdMonthlyReportPdf_(report, record.revision)] };
}

function kdMonthlyReportCorrectionUrl_(form, record, token) {
  const report = record.report;
  const fields = kdMonthlyReportFormFields_(report.layout === 'compact');
  const values = { ...report, code: token + ':' + record.revision, notes: report.notes.join('\n') };
  const items = new Map(form.getItems().map(item => [item.getTitle(), item]));
  let response = form.createResponse();
  for (const [key, label, digits] of fields) {
    const item = items.get(label);
    if (!item) throw new Error('חסר שדה בטופס תיקון הדוח: ' + label);
    const value = values[key];
    if (value === '') continue;
    const text = digits === null ? String(value) : kdMonthlyReportFormat_(value, digits);
    response = response.withItemResponse(key === 'notes' ? item.asParagraphTextItem().createResponse(text) :
      item.asTextItem().createResponse(text));
  }
  return response.toPrefilledUrl();
}

// The original app logo resized for print and embedded to render without network access.
const KD_MONTHLY_REPORT_LOGO_PNG = [
  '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',
  '+hwp63sPAAAAAElFTkSuQmCC',
].join('');

function kdMonthlyReportPdf_(report, revision) {
  const html = kdMonthlyReportPdfHtml_(report, revision, KD_MONTHLY_REPORT_LOGO_PNG);
  const filename = (report.onDemand ? 'כתבי דעת - דוח שימוש מעודכן ' : 'כתבי דעת - דוח חודשי ') + report.monthLabel + (revision ? ' - מתוקן' : '') + '.pdf';
  return Utilities.newBlob(html, 'text/html', 'report.html').getAs('application/pdf').setName(filename);
}

function kdMonthlyReportPdfHtml_(report, revision, logo) {
  if (report.layout === 'compact') return kdCompactMonthlyReportHtml_(report, revision, logo);
  const fields = new Map(KD_MONTHLY_REPORT_FIELDS.map(([key, label, digits]) => [key, [label, digits]]));
  const groups = [
    ['משתמשים, מכסות ותקציב', ['users', 'students', 'defaultPages', 'defaultAmount', 'budgetPages', 'budgetAmount']],
    ['עמודים שנסרקו בפועל ועלויות', ['scannedPages', 'usageAmount', 'unmatchedPages']],
    ['חריגה ממכסה לפני תשלומים', ['overCount', 'overPercent', 'overPages', 'overAmount']],
    ['תשלומים ויתרת חריגה', ['paidCount', 'paidPages', 'paidAmount', 'remainingPages', 'remainingAmount']],
  ];
  const escape = kdQuotaHtml_;
  const sections = groups.map(([heading, keys]) =>
    '<section><h2>' + heading + '</h2><table><tbody>' + keys.map(key => {
      const [label, digits] = fields.get(key);
      const value = kdMonthlyReportFormat_(report[key], digits);
      const direction = report[key] === '' ? 'rtl' : 'ltr';
      return '<tr><th scope="row">' + escape(label) + '</th><td dir="' + direction + '">' +
        escape(value) + '</td></tr>';
    }).join('') + '</tbody></table></section>').join('');
  const basis = 'בסיס החישוב: 1,400 תווים לעמוד לפי ' + kdMonthlyReportFormat_(report.rate, 3) + ' ש״ח ל־1,000 תווים.';
  const notes = report.notes.length ? '<ul>' + report.notes.map(note => '<li>' + escape(note) + '</li>').join('') + '</ul>' : '';
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="UTF-8">
    <style>
      @page { size: A4; margin: 13mm 17mm; }
      * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      body { margin: 0; color: #342113; font: 11pt Arial, sans-serif; }
      .masthead { width: 100%; border-collapse: collapse; border-bottom: 2pt solid #ad8458; background: #fff8f0; }
      .masthead td { padding: 11pt 15pt; vertical-align: middle; }
      .brand { width: 98pt; text-align: center; font-size: 8pt; color: #805122; }
      .brand img { display: block; width: 79pt; height: auto; margin: 0 auto 3pt; }
      h1 { margin: 0 0 4pt; color: #342113; font-size: 24pt; }
      .period { margin: 0; color: #805122; font-size: 14pt; font-weight: bold; }
      section { margin-top: 9pt; page-break-inside: avoid; }
      h2 { margin: 0; padding: 4pt 9pt; background: #f0e0cc; border-right: 3pt solid #ad8458; color: #57381d; font-size: 11pt; }
      section table { width: 100%; border-collapse: collapse; }
      section th, section td { border-bottom: 0.5pt solid #e3d4c3; padding: 3pt 9pt; line-height: 1.13; }
      section th { text-align: right; font-weight: normal; }
      section td { width: 24%; text-align: left; white-space: nowrap; font-weight: bold; }
      footer { border-top: 1pt solid #ad8458; margin-top: 10pt; padding: 6pt 0 0; color: #68513d; font-size: 9pt; }
      footer p { margin: 0; }
      footer ul { margin: 4pt 0 0; padding-right: 13pt; }
      footer li { margin: 2pt 0; }
    </style></head><body>
    <table class="masthead"><tr><td><h1>דוח חודשי</h1>
    <p class="period">${escape(report.monthLabel)}${revision ? ' · דוח מתוקן' : ''}</p></td>
    <td class="brand"><img src="data:image/png;base64,${logo}" alt="כתבי דעת">ישיבת דעת אהרן</td></tr></table>
    ${sections}<footer><p>${escape(basis)}</p>${notes}</footer></body></html>`;
}

function kdMonthlyReportValidateEdit_(params, original) {
  if (original.layout === 'compact') {
    const report = kdValidateCompactMonthlyEdit_(params);
    if (original.onDemand) report.onDemand = true;
    if (report.monthLabel === original.monthLabel) report.nedarimPayments = original.nedarimPayments;
    if (report.usageCredits === original.usageCredits && report.packageCredits === original.packageCredits) {
      report.remainingCredits = original.remainingCredits;
    }
    return report;
  }
  const monthLabel = String(params.monthLabel || '').trim();
  if (!kdMonth_(monthLabel)) throw new Error('יש להזין חודש עברי ושנה תקינים.');
  const report = { monthLabel: kdMonthLabel_(kdMonth_(monthLabel)) };
  const fields = [['rate', 'תעריף ל־1,000 תווים בש״ח', 3], ...KD_MONTHLY_REPORT_FIELDS];
  for (const [key, label, digits] of fields) {
    const raw = String(params[key] ?? '').trim();
    const number = Number(raw);
    if (raw === '' && KD_MONTHLY_REPORT_OPTIONAL.has(key)) { report[key] = ''; continue; }
    if (!/^\d+(?:\.\d{1,3})?$/.test(raw) || !Number.isFinite(number) || number < 0 || number > 1000000000 ||
        Number(number.toFixed(digits)) !== number) {
      throw new Error('ערך לא תקין בשדה "' + label + '".');
    }
    report[key] = number;
  }
  if (report.rate <= 0 || report.rate > 1000 || report.overCount > report.students ||
      (report.paidCount !== '' && report.paidCount > report.overCount) || report.unmatchedPages > report.scannedPages) {
    throw new Error('בדוק את התעריף, ספירת החורגים, המשלמים והעמודים.');
  }
  const paired = [['defaultPages', 'defaultAmount'], ['budgetPages', 'budgetAmount'],
    ['scannedPages', 'usageAmount'], ['overPages', 'overAmount'], ['remainingPages', 'remainingAmount']];
  for (const [pages, amount] of paired) {
    const quantitiesChanged = report[pages] !== Number(kdMonthlyReportFormat_(original[pages], 3)) ||
      report.rate !== Number(kdMonthlyReportFormat_(original.rate, 3));
    const oldAmount = original[amount] === '' ? '' : Number(kdMonthlyReportFormat_(original[amount], 2));
    const amountWasEdited = report[amount] !== oldAmount;
    if (quantitiesChanged && !amountWasEdited && report[pages] !== '') {
      report[amount] = Number((report[pages] * KD_MONTHLY_CHARACTERS_PER_PAGE / KD_CHARACTERS_PER_UNIT * report.rate).toFixed(2));
    }
  }
  const note = String(params.notes || '').trim();
  if (note.length > 1200) throw new Error('שדה ההערות ארוך מדי.');
  report.notes = note.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  return report;
}

const KD_MONTHLY_REPORT_FORM = 'KD_MONTHLY_REPORT_FORM_ID';
const KD_MONTHLY_REPORT_FORM_HANDLER = 'onKitveiDaatMonthlyReportFormSubmit';
const KD_MONTHLY_REPORT_OPTIONAL = new Set(['users', 'overPercent', 'paidCount', 'paidPages',
  'paidAmount', 'remainingPages', 'remainingAmount']);

function kdMonthlyReportFormFields_(compact) {
  if (compact) {
    return [['monthLabel', 'החודש העברי', null], ['users', 'מספר הבחורים שהשתמשו במערכת', 0],
      ['scannedPages', 'סך הדפים שנסרקו', 0], ['characters', 'סך התווים', 0],
      ['usageCredits', 'קרדיטים לחיוב', 3], ['packageShekels', 'מחיר החבילה בשקלים', 2],
      ['packageCredits', 'קרדיטים בחבילה', 3], ['notes', 'הערות', null], ['code', 'קוד הדוח', null]];
  }
  return [['monthLabel', 'החודש העברי', null], ['rate', 'תעריף ל־1,000 תווים בש״ח', 3],
    ...KD_MONTHLY_REPORT_FIELDS, ['notes', 'הערות', null], ['code', 'קוד הדוח', null]];
}

function kdMonthlyReportFormReaders_(form, recipients) {
  const current = new Set(form.getPublishedReaders().map(reader => reader.getEmail().toLowerCase()));
  for (const email of current) {
    if (!recipients.includes(email)) form.removePublishedReader(email);
  }
  const added = recipients.filter(email => !current.has(email));
  if (added.length) form.addPublishedReaders(added);
}

function kdPrepareMonthlyReportForm_(props, recipients, compact) {
  const key = compact ? KD_COMPACT_REPORT_FORM : KD_MONTHLY_REPORT_FORM;
  let id = props.getProperty(key);
  const form = id ? FormApp.openById(id) : FormApp.create('כתבי דעת — תיקון הדוח החודשי', false);
  if (!id) {
    id = form.getId();
    props.setProperty(key, id);
  }
  DriveApp.getFileById(id).setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
  form.setDescription('בדקו את הנתונים הממולאים ועדכנו את השדות הדרושים. בסיום יישלח עותק מתוקן לכתובת שקיבלה את הדוח.')
    .setConfirmationMessage('התשובה התקבלה לבדיקה. הדוח המתוקן יישלח במייל לאחר אימות הנתונים.')
    .setCollectEmail(true).setPublishingSummary(false).setAllowResponseEdits(false)
    .setLimitOneResponsePerUser(false);
  const existingLabels = new Set(form.getItems().map(item => item.getTitle()));
  for (const [key, label, digits] of kdMonthlyReportFormFields_(compact)) {
    if (existingLabels.has(label)) continue;
    if (key === 'notes') {
      form.addParagraphTextItem().setTitle(label);
      continue;
    }
    const item = form.addTextItem().setTitle(label).setRequired(compact ? key !== 'characters' : !KD_MONTHLY_REPORT_OPTIONAL.has(key));
    if (key === 'code') {
      item.setHelpText('הקוד ממולא אוטומטית מהקישור במייל. יש להשאיר אותו כפי שהוא.')
        .setValidation(FormApp.createTextValidation().requireTextMatchesPattern('^[a-f0-9]{64}:\\d+$').build());
    } else if (digits !== null) {
      const pattern = digits ? '^\\d+(?:\\.\\d{1,' + digits + '})?$' : '^\\d+$';
      item.setValidation(FormApp.createTextValidation().setHelpText('הזינו מספר ללא פסיקים, עם נקודה עשרונית לפי הצורך.')
        .requireTextMatchesPattern(pattern).build());
    }
  }
  if (!form.isPublished()) form.setPublished(true);
  kdMonthlyReportFormReaders_(form, recipients);
  if (!form.isAcceptingResponses()) form.setAcceptingResponses(true);
  return form;
}

function onKitveiDaatMonthlyReportFormSubmit(event) {
  const response = event?.response;
  const form = event?.source;
  const props = PropertiesService.getScriptProperties();
  if (!response || !form) return;
  const compact = form.getId() === props.getProperty(KD_COMPACT_REPORT_FORM);
  if (!compact && form.getId() !== props.getProperty(KD_MONTHLY_REPORT_FORM)) return;
  const answers = new Map(response.getItemResponses().map(answer => [answer.getItem().getTitle(), answer.getResponse()]));
  const params = Object.fromEntries(kdMonthlyReportFormFields_(compact).map(([key, label]) => [key, answers.get(label) ?? '']));
  const match = /^([a-f0-9]{64}):(\d+)$/.exec(String(params.code));
  if (!match) return;
  const [, token, revision] = match;
  const respondent = String(response.getRespondentEmail() || '').trim().toLowerCase();
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const key = KD_MONTHLY_REPORT_EDIT + token;
    const record = JSON.parse(props.getProperty(key) || 'null');
    const preferences = kdMonthlyReportPreferences_(kdQuotaMaster_(props));
    if (!record || record.expires <= Date.now() || record.sending || String(record.revision) !== revision ||
        respondent !== record.recipient || compact !== (record.report.layout === 'compact') ||
        !(preferences?.recipients.includes(respondent) || ((record.test || record.onDemand) &&
          respondent === String(Session.getEffectiveUser().getEmail() || '').trim().toLowerCase()))) return;
    let report;
    try {
      report = kdMonthlyReportValidateEdit_(params, record.report);
    } catch (error) {
      const responseId = response.getId();
      if (!responseId || responseId === record.lastRejectedResponse || MailApp.getRemainingDailyQuota() < 1) return;
      const original = kdMonthlyReportMessage_(form, record, token);
      props.setProperty(key, JSON.stringify({ ...record, lastRejectedResponse: responseId }));
      MailApp.sendEmail({ to: record.recipient, subject: 'כתבי דעת — תיקון הדוח דורש בדיקה',
        body: error.message + '\n\n' + original.body });
      return;
    }
    if (MailApp.getRemainingDailyQuota() < 1) throw new Error('מכסת המיילים היומית מוצתה.');
    const updated = { ...record, report: report, revision: record.revision + 1 };
    const message = kdMonthlyReportMessage_(form, updated, token);
    props.setProperty(key, JSON.stringify({ ...updated, sending: true }));
    MailApp.sendEmail(message);
    props.setProperty(key, JSON.stringify(updated));
  } finally {
    lock.releaseLock();
  }
}

function kdEnsureCompactMonthlyForm_(props, recipients) {
  const id = props.getProperty(KD_COMPACT_REPORT_FORM);
  const form = id ? FormApp.openById(id) : kdPrepareMonthlyReportForm_(props, recipients, true);
  kdMonthlyReportFormReaders_(form, recipients);
  if (!form.isAcceptingResponses()) throw new Error('טופס תיקון הדוח אינו פתוח למענה.');
  if (!ScriptApp.getProjectTriggers().some(trigger => trigger.getHandlerFunction() === KD_MONTHLY_REPORT_FORM_HANDLER &&
      trigger.getTriggerSourceId() === form.getId())) {
    ScriptApp.newTrigger(KD_MONTHLY_REPORT_FORM_HANDLER).forForm(form).onFormSubmit().create();
  }
  return form;
}

function kdValidateCompactMonthlyEdit_(params) {
  const month = kdMonth_(String(params.monthLabel || '').trim());
  if (!month) throw new Error('יש להזין חודש עברי ושנה תקינים.');
  const report = { layout: 'compact', monthLabel: kdMonthLabel_(month) };
  for (const [key, label, digits] of kdMonthlyReportFormFields_(true)) {
    if (digits === null) continue;
    const raw = String(params[key] ?? '').trim();
    if (key === 'characters' && !raw) { report[key] = ''; continue; }
    const value = Number(raw);
    if (!/^\d+(?:\.\d{1,3})?$/.test(raw) || value > 1000000000 || Number(value.toFixed(digits)) !== value) {
      throw new Error('ערך לא תקין בשדה "' + label + '".');
    }
    report[key] = value;
  }
  if (!report.packageCredits || !report.packageShekels) throw new Error('מחיר וגודל החבילה חייבים להיות חיוביים.');
  const note = String(params.notes || '').trim();
  if (note.length > 1200) throw new Error('שדה ההערות ארוך מדי.');
  report.notes = note.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  return report;
}

function kdCompactMonthlyReportHtml_(report, revision, logo) {
  const { users, scannedPages, characters, usageCredits, packageCredits, packageShekels } = report;
  const escape = kdQuotaHtml_;
  const number = (value, digits = 0) => value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const ltr = text => '<span dir="ltr" style="unicode-bidi:embed">' + text + '</span>';
  const price = (credits, digits = 0, paidCredits = credits) => '<strong>' + ltr('₪' + number(kdReportCreditMoney_(paidCredits, packageCredits, packageShekels), 2)) +
    '</strong> <span class="credits" dir="rtl" style="unicode-bidi:embed">&rlm;(' +
    number(credits, digits) + ' קרדיטים)&rlm;</span>';
  const row = (label, value, highlight = false) => '<tr' + (highlight ? ' class="total"' : '') +
    '><th scope="row">' + label + '</th><td>' + value + '</td></tr>';
  const pages = number(scannedPages) + ' דפים';
  const averageCharacters = scannedPages && characters !== '' ? number(characters / scannedPages) + ' תווים' : '—';
  const remaining = report.remainingCredits ?? Math.max(0, Number((packageCredits - usageCredits).toFixed(3)));
  const digits = value => Number.isInteger(value) ? 0 : Number(value.toFixed(2)) === value ? 2 : 3;
  const usage = row('מספר הבחורים שהשתמשו במערכת', number(users) + ' בחורים') +
    row('סך הדפים שנסרקו', pages) + row('ממוצע תווים לדף', averageCharacters);
  const payments = report.nedarimPayments;
  const paymentValue = payments ? '<strong>' + ltr('₪' + number(payments.shekels, 2)) +
    '</strong> <span class="credits" dir="rtl" style="unicode-bidi:embed">&rlm;(' +
    number(payments.credits, digits(payments.credits)) + ' קרדיטים)&rlm;</span>' : '—';
  const costs = row('עלות השימוש לישיבה בחודש', price(usageCredits, digits(usageCredits)), true) +
    row('תשלומים מתלמידים (נדרים)', paymentValue);
  const notes = report.notes.map(note => '<p>' + escape(note) + '</p>').join('');
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="UTF-8"><style>
    @page { size:A4; margin:15mm; }
    * { -webkit-print-color-adjust:exact; print-color-adjust:exact; }
    body { margin:0; color:#342113; font:11pt Arial,sans-serif; }
    .frame { border:1pt solid #decbb4; border-top:3pt solid #ab8053; padding:24pt; background:#fffaf3; }
    .masthead { width:100%; border-collapse:collapse; border-bottom:1pt solid #d6bb9c; }
    .masthead td { vertical-align:middle; padding:2pt 0 19pt; }
    .brand { width:100pt; text-align:center; color:#805122; font-weight:bold; font-size:9pt; }
    .brand img { display:block; width:94pt; height:auto; margin:0 auto 3pt; }
    h1 { margin:0 0 7pt; font:bold 25pt Georgia,serif; }
    .period { margin:0; color:#714f34; font-size:12pt; }
    section { margin-top:27pt; page-break-inside:avoid; }
    h2 { margin:0; padding:8pt 11pt; background:#f0e0cc; border-right:3pt solid #ad8458; color:#57381d; font-size:12pt; }
    section table { width:100%; border-collapse:collapse; }
    section th, section td { border-bottom:.5pt solid #e8d9c7; padding:11pt; text-align:right; }
    section th { font-weight:normal; }
    section td { width:45%; white-space:nowrap; font-weight:bold; }
    .credits { color:#6b513a; font-size:10pt; font-weight:normal; }
    .total { background:#f5e9da; }
    .total th { font-weight:bold; }
    .total strong { font-size:15pt; }
    .package { margin:15pt 11pt 0; line-height:1.85; color:#684d35; }
    footer { margin-top:38pt; padding-top:9pt; border-top:1pt solid #d6bb9c; color:#714f34; font-size:9pt; }
    footer p { margin:4pt 0 0; }
    </style></head><body><div class="frame">
    <table class="masthead"><tr><td><h1>${report.onDemand ? 'דוח שימוש מעודכן' : 'דוח שימוש חודשי'}</h1><p class="period">${escape(report.monthLabel)}${revision ? ' · דוח מתוקן' : ''}</p></td>
    <td class="brand"><img src="data:image/png;base64,${logo}" alt="כתבי דעת">ישיבת דעת אהרן</td></tr></table>
    <section><h2>שימוש וסריקה</h2><table><tbody>${usage}</tbody></table></section>
    <section><h2>עלויות כולל מע״מ</h2><table><tbody>${costs}</tbody></table>
    <div class="package">חבילה חודשית ${price(packageCredits, digits(packageCredits))}<br>
    יתרה אצל הספק ${price(remaining, digits(remaining), Math.min(remaining, packageCredits))}</div></section>
    <footer><strong>כתבי דעת</strong>${notes}</footer></div></body></html>`;
}

const KD_SHARED_NEDARIM_TAB = 'תשלומי נדרים';
const KD_SHARED_MONTHLY_MAIL_TAB = 'דוח חודשי במייל';
const KD_SHARED_NEDARIM_HEADERS = ['מספר עסקה', 'תאריך ושעה', 'סכום', 'מטבע', 'סוג עסקה', 'מספר תשלומים', 'סטטוס בדיקה'];
const KD_MONTHLY_MAIL_FORM = 'KD_MONTHLY_MAIL_FORM_ID';
const KD_MONTHLY_MAIL_RESPONSE = 'KD_MONTHLY_MAIL_RESPONSE_';
const KD_MONTHLY_MAIL_CONFIRM = 'שלח לי את הדוח המעודכן לחודש הנוכחי';

function kdSharedReportsCopy_(props, master) {
  const id = kdQuotaShareId_(props, master, kdQuotaConfig_(props));
  if (!id) throw new Error('עותק השיתוף של הדוחות טרם הוגדר.');
  return SpreadsheetApp.openById(id);
}

function kdSharedNedarimRows_(entries) {
  return entries.filter(({ values }) => values[5].replace(/\s+/g, ' ') === KD_NEDARIM_CATEGORY)
    .map(({ values }) => {
      const [transaction, date, , amount, currency, , , type, installments] = values;
      const cents = kdNedarimMoney_(amount);
      return [transaction, kdNedarimDisplayDate_(date) || 'תאריך לא זמין', cents === null ? '' : cents / 100,
        currency, type, installments, kdNedarimPaymentIssue_(values, cents) || 'חיוב תקין'];
    });
}

function kdSyncSharedNedarimPayments_(master, copy) {
  const existing = copy.getSheetByName(KD_SHARED_NEDARIM_TAB);
  if (existing?.getLastRow() && (existing.getLastColumn() !== KD_SHARED_NEDARIM_HEADERS.length ||
      JSON.stringify(existing.getRange(1, 1, 1, KD_SHARED_NEDARIM_HEADERS.length).getDisplayValues()[0]) !==
        JSON.stringify(KD_SHARED_NEDARIM_HEADERS))) {
    throw new Error('קיימת בעותק לשונית תשלומי נדרים עם מבנה אחר.');
  }
  const rows = kdSharedNedarimRows_(kdNedarimRows_(master));
  const sheet = kdWriteProviderTable_(copy, KD_SHARED_NEDARIM_TAB, [KD_SHARED_NEDARIM_HEADERS, ...rows]);
  if (rows.length) sheet.getRange(2, 3, rows.length, 1).setNumberFormat('#,##0.00');
  return rows.length;
}

function syncKitveiDaatSharedNedarimPayments() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const props = PropertiesService.getScriptProperties();
    const master = kdQuotaMaster_(props);
    return kdSyncSharedNedarimPayments_(master, kdSharedReportsCopy_(props, master));
  } finally {
    lock.releaseLock();
  }
}

function setupKitveiDaatSharedReports() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const props = PropertiesService.getScriptProperties();
    const master = kdQuotaMaster_(props);
    const copy = kdSharedReportsCopy_(props, master);
    const payments = kdSyncSharedNedarimPayments_(master, copy);
    kdSetupMonthlyReportMailForm_(props, master, copy);
    if (!ScriptApp.getProjectTriggers().some(trigger => trigger.getHandlerFunction() === 'syncKitveiDaatSharedNedarimPayments')) {
      ScriptApp.newTrigger('syncKitveiDaatSharedNedarimPayments').timeBased().everyMinutes(15).create();
    }
    console.log(JSON.stringify({ copyUrl: copy.getUrl(), payments }));
  } finally {
    lock.releaseLock();
  }
}

function setupKitveiDaatReportRequestForm() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const props = PropertiesService.getScriptProperties();
    const master = kdQuotaMaster_(props);
    const form = kdSetupMonthlyReportMailForm_(props, master, kdSharedReportsCopy_(props, master));
    console.log(form.getPublishedUrl());
  } finally {
    lock.releaseLock();
  }
}

function kdSetupMonthlyReportMailForm_(props, master, copy) {
  const id = props.getProperty(KD_MONTHLY_MAIL_FORM);
  const form = id ? FormApp.openById(id) : FormApp.create('כתבי דעת - שליחת דוח החודש למייל', false);
  if (!id) props.setProperty(KD_MONTHLY_MAIL_FORM, form.getId());
  form.setDescription('הדוח לחודש העברי הנוכחי יופק מנתוני הספק המעודכנים ויישלח לכתובת Google שלך.')
    .setConfirmationMessage('בקשת השליחה התקבלה. הדוח יישלח לאחר העיבוד.')
    .setPublishingSummary(false).setAllowResponseEdits(false)
    .setLimitOneResponsePerUser(false).setShowLinkToRespondAgain(false);
  if (!form.collectsEmail()) form.setCollectEmail(true);
  if (!form.getItems().some(item => item.getTitle() === 'בקשת דוח')) {
    form.addMultipleChoiceItem().setTitle('בקשת דוח').setChoiceValues([KD_MONTHLY_MAIL_CONFIRM]).setRequired(true);
  }
  if (!form.isPublished()) form.setPublished(true);
  const permissions = Drive.Permissions.list(form.getId(), {
    includePermissionsForView: 'published', fields: 'permissions(type,role,view)',
  }).permissions || [];
  if (!permissions.some(permission => permission.type === 'anyone' &&
      permission.role === 'reader' && permission.view === 'published')) {
    Drive.Permissions.create({ type: 'anyone', role: 'reader', view: 'published' }, form.getId());
  }
  if (!form.isAcceptingResponses()) form.setAcceptingResponses(true);
  const handler = 'onKitveiDaatReportRequestFormSubmit';
  if (!ScriptApp.getProjectTriggers().some(trigger => trigger.getHandlerFunction() === handler &&
      trigger.getTriggerSourceId() === form.getId())) {
    ScriptApp.newTrigger(handler).forForm(form).onFormSubmit().create();
  }
  kdWriteMonthlyReportButton_(master, form.getPublishedUrl());
  kdWriteMonthlyReportButton_(copy, form.getPublishedUrl());
  return form;
}

function onKitveiDaatReportRequestFormSubmit(event) {
  const props = PropertiesService.getScriptProperties();
  const response = event?.response;
  if (!response || event.source?.getId() !== props.getProperty(KD_MONTHLY_MAIL_FORM)) return;
  const email = String(response.getRespondentEmail() || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !response.getItemResponses().some(answer =>
    answer.getItem().getTitle() === 'בקשת דוח' && answer.getResponse() === KD_MONTHLY_MAIL_CONFIRM)) return;
  const id = response.getId();
  if (!id) return;
  const cache = CacheService.getScriptCache();
  const key = KD_MONTHLY_MAIL_RESPONSE + id;
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    if (cache.get(key)) return;
    kdSendCurrentMonthlyReport_(email);
    cache.put(key, 'sent', 21600);
  } finally {
    lock.releaseLock();
  }
}

function kdMonthlyReportRequestUrl_() {
  const id = PropertiesService.getScriptProperties().getProperty(KD_MONTHLY_MAIL_FORM);
  return id ? FormApp.openById(id).getPublishedUrl() : '';
}

function kdWriteMonthlyReportButton_(book, url) {
  const control = book.getSheetByName(KD_SHARED_MONTHLY_MAIL_TAB) || book.insertSheet(KD_SHARED_MONTHLY_MAIL_TAB);
  control.setRightToLeft(true);
  control.setColumnWidth(1, 360);
  control.setRowHeight(1, 56);
  const buttonStyle = SpreadsheetApp.newTextStyle().setBold(true).setFontSize(14)
    .setForegroundColor('#ffffff').setUnderline(false).build();
  const link = SpreadsheetApp.newRichTextValue().setText('✉  פתח טופס לשליחת הדוח למייל')
    .setLinkUrl(url).setTextStyle(buttonStyle).build();
  control.getRange('A1').setBackground('#167347').setHorizontalAlignment('center').setVerticalAlignment('middle')
    .setBorder(true, true, true, true, false, false, '#0d5734', SpreadsheetApp.BorderStyle.SOLID_MEDIUM)
    .setRichTextValue(link);
  control.getRange('A2').setValue('הדוח המעודכן לחודש העברי הנוכחי יישלח לאחר אישור בטופס.');
}

function kdMonthlyReportPreviewPage_() {
  const title = 'דוח שימוש מעודכן';
  if (!kdMonthlyReportOwner_()) return kdQuotaPage_('<p role="alert">יש לפתוח את הקישור בחשבון Google של מנהל הדוחות.</p>', title);
  try {
    const report = kdReadCurrentMonthlyReport_(PropertiesService.getScriptProperties());
    const formUrl = kdMonthlyReportRequestUrl_();
    if (!formUrl) throw new Error('טופס שליחת הדוח טרם הותקן.');
    const button = '<p style="margin:0 0 12pt"><a target="_top" href="' + kdQuotaHtml_(formUrl) +
      '" style="display:inline-block;padding:9pt 14pt;border-radius:6pt;color:white;background:#167347">✉ פתח טופס שליחה למייל</a></p>';
    const html = kdMonthlyReportPdfHtml_(report, 0, KD_MONTHLY_REPORT_LOGO_PNG)
      .replace('<body><div class="frame">', '<body style="max-width:720px;margin:20px auto;padding:0 12px">' + button + '<div class="frame">');
    return HtmlService.createHtmlOutput(html).setTitle(title + ' · כתבי דעת')
      .addMetaTag('viewport', 'width=device-width, initial-scale=1');
  } catch (error) {
    console.error('Kitvei Daat report preview:', error.message);
    return kdQuotaPage_('<p role="alert">לא ניתן להפיק כעת דוח מעודכן ממקור הנתונים.</p>', title);
  }
}

function kdMonthlyReportOwner_() {
  const owner = String(Session.getEffectiveUser().getEmail() || '').trim().toLowerCase();
  const visitor = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  return owner && owner === visitor ? owner : '';
}

function kdMonthlyReportNowPage_() {
  const title = 'שליחת דוח חודשי עדכני';
  const url = kdMonthlyReportRequestUrl_();
  return kdQuotaPage_(url ? '<p><a target="_top" href="' + kdQuotaHtml_(url) +
    '">פתח את טופס Google לשליחת הדוח</a></p>' : '<p>טופס השליחה טרם הותקן.</p>', title);
}

function kdReadCurrentMonthlyReport_(props, master = kdQuotaMaster_(props)) {
  const settings = kdQuotaConfig_(props);
  const now = new Date();
  const month = kdHebrewMonthForDate_(Utilities.formatDate(now, 'Asia/Jerusalem', 'yyyy-MM-dd'));
  const source = DriveApp.getFileById(settings.sourceId);
  let temporaryId;
  let provider;
  try {
    let workbookId = settings.sourceId;
    if (source.getMimeType() !== MimeType.GOOGLE_SHEETS) {
      if (!/\.xlsx$/i.test(source.getName()) || typeof Drive === 'undefined') {
        throw new Error('לא ניתן לקרוא את דוח המקור העדכני.');
      }
      temporaryId = Drive.Files.create({
        name: 'Kitvei Daat monthly report ' + Utilities.getUuid(), mimeType: MimeType.GOOGLE_SHEETS,
      }, source.getBlob(), { fields: 'id' }).id;
      workbookId = temporaryId;
    }
    provider = kdDetailedProviderReport_(SpreadsheetApp.openById(workbookId));
  } finally {
    if (temporaryId) DriveApp.getFileById(temporaryId).setTrashed(true);
  }
  if (!provider) throw new Error('בדוח הספק אין פירוט עבודות ועמודים.');
  const jobs = provider.jobs.filter(job => job.month === month);
  if (!jobs.length && !provider.balances.has(month)) throw new Error('דוח הספק עדיין אינו כולל נתונים לחודש המבוקש.');
  const roster = kdQuotaRoster_(master, settings);
  const rows = jobs.map(job => {
    const ids = roster[kdName_(job.name)]?.ids;
    return { studentId: ids?.size === 1 ? [...ids][0] : '', studentName: job.name, timestamp: job.timestamp,
      credits: job.credits / KD_MILLICREDITS_PER_CREDIT, addedCredits: job.addedCredits / KD_MILLICREDITS_PER_CREDIT,
      characters: job.characters, pages: job.pages };
  });
  const report = kdMonthlyReportFromJobs_(props, master, month, rows,
    provider.balances.get(month)?.[4] / KD_MILLICREDITS_PER_CREDIT);
  report.onDemand = true;
  report.notes.unshift('הדוח הופק ב־' + Utilities.formatDate(now, 'Asia/Jerusalem', 'dd/MM/yyyy HH:mm') +
    '. נתוני הסריקות והחיובים עודכנו ב־' + Utilities.formatDate(source.getLastUpdated(), 'Asia/Jerusalem', 'dd/MM/yyyy HH:mm') + '.');
  return report;
}

function kdSendCurrentMonthlyReport_(recipient) {
  if (MailApp.getRemainingDailyQuota() < 1) throw new Error('מכסת המיילים היומית מוצתה.');
  const props = PropertiesService.getScriptProperties();
  const master = kdQuotaMaster_(props);
  const report = kdReadCurrentMonthlyReport_(props, master);
  const now = new Date();
  const recipients = kdMonthlyReportPreferences_(master)?.recipients || [];
  const owner = String(Session.getEffectiveUser().getEmail() || '').trim().toLowerCase();
  const canEdit = recipient === owner || recipients.includes(recipient);
  const form = canEdit ? kdEnsureCompactMonthlyForm_(props, [...new Set([...recipients, owner].filter(Boolean))]) : null;
  const token = form ? (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '') : '';
  const record = { recipient, report, revision: 0, expires: now.getTime() + KD_MONTHLY_REPORT_EDIT_MS, onDemand: true };
  const message = kdMonthlyReportMessage_(form, record, token);
  if (form) props.setProperty(KD_MONTHLY_REPORT_EDIT + token, JSON.stringify(record));
  MailApp.sendEmail(message);
}

function openKitveiDaatMonthlyReportForm() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('דוח חודשי במייל');
  const url = sheet?.getRange('A1').getRichTextValue()?.getLinkUrl() || '';
  if (!/^https:\/\/docs\.google\.com\/forms\/d\/e\/[A-Za-z0-9_-]+\/viewform(?:\?[A-Za-z0-9_=%&-]*)?$/.test(url)) {
    throw new Error('כתובת טופס הדוח אינה זמינה.');
  }
  const link = url.replace(/&/g, '&amp;');
  const embedded = link + (url.includes('?') ? '&amp;' : '?') + 'embedded=true';
  const html = '<div dir="rtl" style="font:14px Arial"><iframe title="טופס Google לשליחת הדוח" style="width:100%;height:565px;border:0" src="' +
    embedded + '"></iframe><p><a href="' + link + '" target="_blank" rel="noopener">פתיחת הטופס בכרטיסייה חדשה</a></p></div>';
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(html).setWidth(700).setHeight(615), 'פתיחת טופס הדוח');
}

function installKitveiDaatReportGraphicButton() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('דוח חודשי במייל');
  if (!sheet?.getRange('A1').getRichTextValue()?.getLinkUrl()) throw new Error('כתובת טופס הדוח אינה זמינה.');
  const title = 'פתיחת טופס הדוח';
  const existing = sheet.getImages().find(image => image.getAltTextTitle() === title);
  if (existing) {
    existing.assignScript('openKitveiDaatMonthlyReportForm');
    return;
  }
  const png = 'iVBORw0KGgoAAAANSUhEUgAAASwAAAAyCAMAAADRCBYYAAAAPFBMVEUOSywLaDpqo4dNknDU5Ny20sQne1E2hF2lyLcAPDwLTjCMuKILTzEAVVUZckYNUjMXbkP8/fwLTTAAAAC9TDrvAAAAFHRSTlMR/P////////8EYf+jA/7+/v/sAEqsqFoAAARVSURBVHja7ZvZorIgEIAZ9tKIPO//rv8silhpnj/uDlyUwLB9DsMiqJ8nd+Ff9cddhaJyauu70c91HGH60w7G8Upkbmof1o1IwXTvDt0ExOt2oFkjywHklP+wSxmAQYx7moU99Io87wiqO3QZEMb9WpsutbJCtZrunVTNC4Ggcl2eYV1IrTqqV1ykXJctLGI13TucV4dYCi21soJO5p2DlZbqrM7TEs1SndUxLVU066JwVtGZHNitO6iLwOKBsBM5psUdkTRLTVOfMxzPIKaJQSGxsSvWZ9UaadreFeu8aqlusc5bLXX7gXufNnyePtyBdrdUXz2fW1Mjqt4Lz/dDhWPh970ww+xYR/lp/ptDl6dKr+sUi7fkxQHy/JqkKqXkuS2m7MltPF/2w7ENrBy0OBOohYaeUjJ6cSEt8amUZaoUWBUzxBg1RktenuJ9DkYbvyTJ5qUU9rEA+QJsJDBXrynXAK1g4VLna/IwPBYX0Wfx34IvYQ9Tnq2Riuc1NvpcMrAmg6aHQJkYiFWSlG1dyuqzOudADxo2EvgGZr+GFkYLlFINtrG4UUstIVEVHfi15t6s8UH6UBXiEgOyVigNT7Ae1kspVYZYSu0zkp3OG4nEL8S2ooUWXjUZDAO2NgZjqKE+hYFgJYOOIoaQvBGHNR+k3j4gCAzR3FYKx1wstTGYFRYKVE2lzKwppWAGOnCe+GaCIzlTS9ArQNA+rry/HA7bwCJ10JBZqbAnGYZFppV0wyzGnrtYnA1yIG45U8pIZKgzGmoWpBUWGvihJOE0FoOSxFEi4MKsKLeGrQQHpdnTClYD6+fm9y+wNMOqI7ynd1tHDBLBbSUyLMWY/AprkwRtOnORUljMzxkssLYSM+dSuQbdEFpo1gdYQXrCG4oCi7rNkBmW2YcFr7BygeVeYRkxeMRxgCYGvsk86wSsxw4sCXL8W2tWFR/PwNLOmbyBJQOrb6RZzeZZ/wMrzn1E/rMZJJ2VWUUo8W5ViyNYSSalGwk0clqzpWtgswRWi+XOf8CSYZC7iowAOdHzsOiXRMxiqaTZhfVGglcAPMbaVsudFsPhEyxzAGvpUzwJco7MCoZbcg9pFcPKPGdyMmWr5lkRDmA9SZgl10aD4U+bLZoC67Folp1h2R3NWqelswkus/kZVpmDLnMkScBz2h1YzxLmadnw/RZNk80/GNC8Uo2icwE1y7lBtDVLhI8u8jDvXDG14AdnrdMpk3VGgagNr3lZOGOwXuJnFC4OsszDTHEckDxzwMLeS2AMygzVgvTbzb8228rVVkDabBbMEdWOQr1VQRH1rkVJM/8v8dtCZoFqw2FfYrvV8e22cv9g8asPFv2LxUnF6h9Zz1us/vn+JKvy+b4fDPk0etUHQ/qRo0+sNkeOOq0zrPoxyc/bWM/HJPsB3N0l4ZsDuP1o987q+e3R7n5p4IXUwaWBfh3lN9dR+kWn31506lfoTl+h65czjy9n/gNSTwRXdMTHNQAAAABJRU5ErkJggg==';
  const image = sheet.insertImage(Utilities.newBlob(Utilities.base64Decode(png), 'image/png', 'monthly-report-button.png'), 1, 4, 30, 3);
  image.setAltTextTitle(title).setAltTextDescription('פתיחת טופס Google לשליחת דוח החודש למייל');
  image.assignScript('openKitveiDaatMonthlyReportForm');
}
