const KD_MONTHLY_REPORT_SETTINGS = 'הגדרות דוח חודשי';
const KD_MONTHLY_REPORT_VISITS = 'ספירת משתמשים חודשית';
const KD_MONTHLY_REPORT_SECRET = 'KD_MONTHLY_REPORT_VISIT_SECRET';
const KD_MONTHLY_REPORT_STARTED = 'KD_MONTHLY_REPORT_STARTED_AT';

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
    const form = kdPrepareMonthlyReportForm_(props, recipients);
    const triggers = ScriptApp.getProjectTriggers();
    if (!triggers.some(trigger => trigger.getHandlerFunction() === KD_MONTHLY_REPORT_FORM_HANDLER &&
        trigger.getTriggerSourceId() === form.getId())) {
      ScriptApp.newTrigger(KD_MONTHLY_REPORT_FORM_HANDLER).forForm(form).onFormSubmit().create();
    }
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

const KD_MONTHLY_REPORT_BUDGET = 'תקציבי דוח לפי חודש';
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
  const rate = Number(sheet.getRange('B3').getValue());
  if (!Number.isFinite(rate) || rate <= 0 || rate > 1000 || Number(rate.toFixed(3)) !== rate) {
    throw new Error('תעריף הדוח החודשי אינו תקין.');
  }
  return { recipients: recipients, rate: rate };
}

function kdMonthlyReportIsDue_(month, now) {
  const timezone = 'Asia/Jerusalem';
  if (Number(Utilities.formatDate(now, timezone, 'H')) < 15) return false;
  const localDate = Utilities.formatDate(now, timezone, 'yyyy-MM-dd');
  const day = Date.parse(localDate + 'T00:00:00Z');
  const monthDaysAgo = days => kdHebrewMonthForDate_(new Date(day - days * 86400000).toISOString().slice(0, 10));
  return monthDaysAgo(0) === month && monthDaysAgo(28) === month && monthDaysAgo(29) !== month;
}

function kdMonthlyBudgetRows_(master, settings, month, limits, rate) {
  const name = kdCreditMode_(settings) ? KD_CREDIT_OVERRIDES : KD_QUOTA_OVERRIDES;
  const sheet = master.getSheetByName(name);
  const rows = sheet ? sheet.getDataRange().getValues() : [];
  const bought = new Map();
  if (rows[0]?.[4] === KD_NEDARIM_MARKER) {
    const seen = new Set();
    for (const row of rows.slice(1)) {
      if (row[0] !== month) continue;
      const id = kdQuotaMappingId_(row[1]);
      if (row[2] === '') bought.delete(id);
      const transaction = String(row[4] || '');
      if (id && transaction && !seen.has(transaction) && Number.isSafeInteger(row[5]) && row[5] > 0) {
        seen.add(transaction);
        bought.set(id, (bought.get(id) || 0) + row[5] * KD_CHARACTERS_PER_UNIT);
      }
    }
  }
  const ids = [...kdJournalStudentNames_(master).keys()].sort();
  return [[month, '*', Math.round(settings.personalUnits * KD_CHARACTERS_PER_UNIT), rate],
    ...ids.map(id => {
      const limit = kdStudentQuotaLimit_(settings, limits, month, id);
      return [month, id, Math.max(0, limit - (bought.get(id) || 0)), ''];
    })];
}

function kdMonthlySaveBudget_(master, settings, month, limits, rate) {
  const sheet = master.getSheetByName(KD_MONTHLY_REPORT_BUDGET);
  const rows = sheet ? sheet.getDataRange().getValues().slice(1) : [];
  const current = kdMonthlyBudgetRows_(master, settings, month, limits, rate);
  if (JSON.stringify(rows.filter(row => row[0] === month)) !== JSON.stringify(current)) {
    const budget = sheet || master.insertSheet(KD_MONTHLY_REPORT_BUDGET).setRightToLeft(true).setFrozenRows(1);
    const values = [['מזהה חודש עברי', 'תעודת זהות', 'מכסה מקורית בתווים', 'תעריף ליחידה בש״ח'],
      ...rows.filter(row => row[0] && row[0] !== month), ...current];
    if (budget.getMaxRows() < values.length) budget.insertRowsAfter(budget.getMaxRows(), values.length - budget.getMaxRows());
    budget.getRange('A:B').setNumberFormat('@');
    budget.getRange(1, 1, values.length, 4).setValues(values);
    if (budget.getLastRow() > values.length) budget.getRange(values.length + 1, 1, budget.getLastRow() - values.length, 4).clearContent();
  }
  return current;
}

function kdMonthlyReportPayments_(master, month) {
  if (!master.getSheetByName(KD_NEDARIM_INPUT)) return { available: false, ignored: 0, byStudent: new Map() };
  const source = kdNedarimRows_(master);
  const counts = new Map();
  for (const entry of source) counts.set(entry.values[0], (counts.get(entry.values[0]) || 0) + 1);
  const names = kdJournalStudentNames_(master);
  const byStudent = new Map();
  let ignored = 0;
  for (const entry of source) {
    if (entry.values[5].replace(/\s+/g, ' ') !== KD_NEDARIM_CATEGORY) continue;
    const time = kdNedarimDate_(entry.values[1]);
    if (!Number.isFinite(time)) { ignored++; continue; }
    if (kdHebrewMonthForDate_(Utilities.formatDate(new Date(time), 'Asia/Jerusalem', 'yyyy-MM-dd')) !== month) continue;
    const payment = kdNedarimClassify_(entry, names);
    if (payment.problem || counts.get(payment.transaction) !== 1) { ignored++; continue; }
    const total = byStudent.get(payment.studentId) || { chars: 0, cents: 0 };
    total.chars += payment.units * KD_CHARACTERS_PER_UNIT;
    total.cents += payment.cents;
    byStudent.set(payment.studentId, total);
  }
  return { available: true, ignored: ignored, byStudent: byStudent };
}

function kdMonthlyReportTotals_(budgetRows, usageRows, payments, users) {
  const rateRow = budgetRows.find(row => row[1] === '*');
  if (!rateRow) throw new Error('לא נשמרה תמונת תקציב לחודש הזה.');
  const rate = Number(rateRow[3]);
  const budget = new Map(budgetRows.filter(row => row[1] !== '*').map(row => [String(row[1]), Number(row[2])]));
  const scannedByStudent = new Map();
  let scannedPages = 0;
  let unmatchedPages = 0;
  for (const { id, pages } of usageRows) {
    scannedPages += pages;
    if (budget.has(id)) scannedByStudent.set(id, (scannedByStudent.get(id) || 0) + pages);
    else unmatchedPages += pages;
  }
  let overCount = 0, overChars = 0, ratios = 0, ratioCount = 0;
  let paidCount = 0, paidChars = 0, paidCents = 0, remaining = 0;
  for (const [id, pages] of scannedByStudent) {
    const limit = budget.get(id);
    const excess = pages * KD_MONTHLY_CHARACTERS_PER_PAGE - limit;
    if (excess <= 0) continue;
    overCount++;
    overChars += excess;
    if (limit > 0) { ratios += 100 * excess / limit; ratioCount++; }
    const payment = payments.byStudent.get(id);
    if (payment) {
      paidCount++;
      paidChars += payment.chars;
      paidCents += payment.cents;
    }
    remaining += Math.max(0, excess - (payment?.chars || 0));
  }
  const budgetChars = [...budget.values()].reduce((sum, value) => sum + value, 0);
  const pages = chars => chars / KD_MONTHLY_CHARACTERS_PER_PAGE;
  const amount = chars => chars * rate / KD_CHARACTERS_PER_UNIT;
  return {
    rate: rate, users: users, students: budget.size, defaultPages: pages(rateRow[2]), defaultAmount: amount(rateRow[2]),
    budgetPages: pages(budgetChars), budgetAmount: amount(budgetChars),
    scannedPages: scannedPages, usageAmount: amount(scannedPages * KD_MONTHLY_CHARACTERS_PER_PAGE),
    overCount: overCount, overPercent: ratioCount ? ratios / ratioCount : overCount ? '' : 0,
    overPages: pages(overChars), overAmount: amount(overChars),
    paidCount: payments.available ? paidCount : '', paidPages: payments.available ? pages(paidChars) : '',
    paidAmount: payments.available ? paidCents / 100 : '', remainingPages: payments.available ? pages(remaining) : '',
    remainingAmount: payments.available ? amount(remaining) : '', unmatchedPages: unmatchedPages,
  };
}

function kdMonthlyReportSource_(props, master, settings, month, budgetRows) {
  const charges = master.getSheetByName(KD_PROVIDER_CHARGES);
  if (!charges || props.getProperty(KD_PROVIDER_DETAILED_SOURCE) !== settings.sourceId ||
      charges.getRange(1, 11).getDisplayValue() !== 'עמודים') {
    throw new Error('הדוח החודשי ממתין לדוח ספק עם פירוט עמודים.');
  }
  const raw = charges.getDataRange().getValues().slice(1).filter(row => row[8] === month && row[2] !== 'provider-credit');
  if (!raw.length) {
    const completedMonths = master.getSheetByName(KD_PROVIDER_BALANCE)?.getDataRange().getValues().slice(1) || [];
    if (!completedMonths.some(row => kdMonth_(row[0]) === month)) {
      throw new Error('דוח המקור עדיין אינו כולל את החודש שנסגר.');
    }
  }
  if (raw.some(row => row[2] === 'provider-charge' && (row[10] === '' || !Number.isSafeInteger(row[10]) || row[10] < 0))) {
    throw new Error('מספר העמודים חסר באחת מעבודות החודש.');
  }
  const usage = raw.filter(row => Number.isSafeInteger(row[10]) && row[10] > 0)
    .map(row => ({ id: kdQuotaMappingId_(row[3]), pages: row[10] }));
  const payments = kdMonthlyReportPayments_(master, month);
  const visits = master.getSheetByName(KD_MONTHLY_REPORT_VISITS)?.getDataRange().getValues().slice(1) || [];
  const start = props.getProperty(KD_MONTHLY_REPORT_STARTED);
  const startDay = Utilities.formatDate(new Date(start), 'Asia/Jerusalem', 'yyyy-MM-dd');
  const trackingBeganInMonth = kdHebrewMonthForDate_(startDay) === month;
  const result = kdMonthlyReportTotals_(budgetRows, usage, payments, visits.filter(row => row[0] === month).length);
  const notes = [];
  if (trackingBeganInMonth) notes.push('ספירת הכניסות החלה במהלך החודש. המספר מכסה עמדות שמדווחות מאז ההפעלה.');
  if (!payments.available) notes.push('נתוני התשלומים אינם זמינים לחודש זה.');
  if (payments.ignored) notes.push('עסקאות שלא ניתן היה לאמת: ' + payments.ignored + '.');
  if (result.unmatchedPages) notes.push('עמודים ללא שיוך נכללו בעלות הכללית בלבד.');
  return { ...result, monthLabel: kdMonthLabel_(month), notes: notes };
}

function kdMonthlyReportAfterSync_(props, master, settings, month, limits) {
  if (!props.getProperty(KD_MONTHLY_REPORT_STARTED)) return;
  const preferences = kdMonthlyReportPreferences_(master);
  if (!preferences) return;
  const budget = kdMonthlySaveBudget_(master, settings, month, limits, preferences.rate);
  const now = new Date();
  if (!preferences.recipients.length || !kdMonthlyReportIsDue_(month, now)) return;
  const deliveryKey = KD_MONTHLY_REPORT_DELIVERY + month;
  if (props.getProperty(deliveryKey) === 'sent') return;

  const plan = JSON.parse(props.getProperty(deliveryKey) || 'null') || { recipients: preferences.recipients, sent: {}, sending: '' };
  // An ambiguous mail result must be investigated before retrying to avoid a duplicate.
  if (plan.sending) return;
  const form = kdOpenMonthlyReportForm_(props);
  kdMonthlyReportFormReaders_(form, preferences.recipients);
  if (!form.isAcceptingResponses()) throw new Error('טופס תיקון הדוח אינו פתוח למענה.');
  const report = kdMonthlyReportSource_(props, master, settings, month, budget);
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

function kdMonthlyReportMessage_(form, record, token) {
  const report = record.report;
  const fields = kdMonthlyReportFormFields_();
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
  const url = response.toPrefilledUrl();
  const subject = 'כתבי דעת — דוח חודשי ' + report.monthLabel + (record.revision ? ' (מתוקן)' : '');
  const intro = record.revision ? 'מצורף הדוח החודשי המתוקן.' : 'מצורף הדוח החודשי בפורמט PDF.';
  const escape = kdQuotaHtml_;
  const htmlBody = '<div dir="rtl" lang="he" style="font:16px Arial;color:#342113;max-width:600px">' +
    '<h2 style="color:#805122">' + escape(subject) + '</h2><p>' + intro + '</p>' +
    '<p style="margin:24px 0"><a style="color:#fff8f0;background:#805122;padding:10px 16px;border-radius:6px" href="' +
    escape(url) + '">עריכת נתוני הדוח</a></p></div>';
  return { to: record.recipient, subject: subject,
    body: [subject, intro, 'עריכת נתוני הדוח — ' + url].join('\n'),
    htmlBody: htmlBody, name: 'כתבי דעת', attachments: [kdMonthlyReportPdf_(report, record.revision)] };
}

function kdMonthlyReportPdf_(report, revision) {
  const logoUrl = 'https://raw.githubusercontent.com/shichati2-netizen/toradilay/portable-windows-v1.0.709-1/public/kitvei-daat-original.png';
  const logo = UrlFetchApp.fetch(logoUrl).getBlob();
  if (logo.getContentType() !== 'image/png') throw new Error('לא ניתן לטעון את לוגו כתבי דעת לדוח החודשי.');
  const html = kdMonthlyReportPdfHtml_(report, revision, Utilities.base64Encode(logo.getBytes()));
  const filename = 'כתבי דעת - דוח חודשי ' + report.monthLabel + (revision ? ' - מתוקן' : '') + '.pdf';
  return Utilities.newBlob(html, 'text/html', 'report.html').getAs('application/pdf').setName(filename);
}

function kdMonthlyReportPdfHtml_(report, revision, logo) {
  const fields = new Map(KD_MONTHLY_REPORT_FIELDS.map(([key, label, digits]) => [key, [label, digits]]));
  const groups = [
    ['משתמשים ותקציב', ['users', 'students', 'defaultPages', 'defaultAmount', 'budgetPages', 'budgetAmount']],
    ['סריקות ועלויות', ['scannedPages', 'usageAmount', 'unmatchedPages']],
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

function kdMonthlyReportFormFields_() {
  return [['monthLabel', 'החודש העברי', null], ['rate', 'תעריף ל־1,000 תווים בש״ח', 3],
    ...KD_MONTHLY_REPORT_FIELDS, ['notes', 'הערות', null], ['code', 'קוד הדוח', null]];
}

function kdOpenMonthlyReportForm_(props) {
  const id = props.getProperty(KD_MONTHLY_REPORT_FORM);
  if (!id) throw new Error('טופס תיקון הדוח עדיין לא הותקן.');
  return FormApp.openById(id);
}

function kdMonthlyReportFormReaders_(form, recipients) {
  const current = new Set(form.getPublishedReaders().map(reader => reader.getEmail().toLowerCase()));
  for (const email of current) {
    if (!recipients.includes(email)) form.removePublishedReader(email);
  }
  const added = recipients.filter(email => !current.has(email));
  if (added.length) form.addPublishedReaders(added);
}

function kdPrepareMonthlyReportForm_(props, recipients) {
  let id = props.getProperty(KD_MONTHLY_REPORT_FORM);
  const form = id ? FormApp.openById(id) : FormApp.create('כתבי דעת — תיקון הדוח החודשי', false);
  if (!id) {
    id = form.getId();
    props.setProperty(KD_MONTHLY_REPORT_FORM, id);
  }
  DriveApp.getFileById(id).setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
  form.setDescription('בדקו את הנתונים הממולאים ועדכנו את השדות הדרושים. בסיום יישלח עותק מתוקן לכתובת שקיבלה את הדוח.')
    .setConfirmationMessage('התשובה התקבלה לבדיקה. הדוח המתוקן יישלח במייל לאחר אימות הנתונים.')
    .setCollectEmail(true).setPublishingSummary(false).setAllowResponseEdits(false)
    .setLimitOneResponsePerUser(false);
  const existingLabels = new Set(form.getItems().map(item => item.getTitle()));
  for (const [key, label, digits] of kdMonthlyReportFormFields_()) {
    if (existingLabels.has(label)) continue;
    if (key === 'notes') {
      form.addParagraphTextItem().setTitle(label);
      continue;
    }
    const item = form.addTextItem().setTitle(label).setRequired(!KD_MONTHLY_REPORT_OPTIONAL.has(key));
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
  if (!response || !form || form.getId() !== props.getProperty(KD_MONTHLY_REPORT_FORM)) return;
  const answers = new Map(response.getItemResponses().map(answer => [answer.getItem().getTitle(), answer.getResponse()]));
  const params = Object.fromEntries(kdMonthlyReportFormFields_().map(([key, label]) => [key, answers.get(label) ?? '']));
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
        respondent !== record.recipient || !preferences?.recipients.includes(respondent)) return;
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
