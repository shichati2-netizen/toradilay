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
        ['נמען הדוח החודשי', Session.getEffectiveUser().getEmail() || ''],
        ['תעריף חישוב בש״ח ליחידה', 1.8],
      ]);
      sheet.getRange('B2').setNote('כתובת המייל שתקבל את הדוח ואת התיקונים. ללא כתובת לא יישלח דוח.');
      sheet.setFrozenRows(1).setColumnWidth(1, 230).setColumnWidth(2, 420);
    }
    if (!props.getProperty(KD_MONTHLY_REPORT_SECRET)) {
      props.setProperty(KD_MONTHLY_REPORT_SECRET, Utilities.getUuid());
    }
    if (!props.getProperty(KD_MONTHLY_REPORT_STARTED)) {
      props.setProperty(KD_MONTHLY_REPORT_STARTED, new Date().toISOString());
    }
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
  const [[rawRecipient], [rawRate]] = sheet.getRange('B2:B3').getValues();
  const parsed = kdParseQuotaRecipients_([rawRecipient || '']);
  if (!parsed.length) return null;
  kdValidateQuotaRecipients_(parsed);
  if (parsed.length !== 1) throw new Error('יש להזין כתובת אחת בהגדרות הדוח החודשי.');
  const rate = Number(rawRate);
  if (!Number.isFinite(rate) || rate <= 0 || rate > 1000 || Number(rate.toFixed(3)) !== rate) {
    throw new Error('תעריף הדוח החודשי אינו תקין.');
  }
  return { email: parsed[0], rate: rate };
}

function kdMonthlyReportPrevious_(month) {
  const [year, slot] = month.split('-').map(Number);
  if (slot === 1) return (year - 1) + '-13';
  const leap = kdHebrewNewYear_(year + 1) - kdHebrewNewYear_(year) > 380;
  return year + '-' + String(slot === 7 && !leap ? 5 : slot - 1).padStart(2, '0');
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
  return rows;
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
  const budgets = kdMonthlySaveBudget_(master, settings, month, limits, preferences.rate);
  const localHour = Number(Utilities.formatDate(new Date(), 'Asia/Jerusalem', 'H'));
  if (localHour < 6) return;
  const previous = kdMonthlyReportPrevious_(month);
  const deliveryKey = KD_MONTHLY_REPORT_DELIVERY + previous;
  if (props.getProperty(deliveryKey)) return;
  const previousBudget = budgets.filter(row => row[0] === previous);
  if (!previousBudget.length) return;

  const report = kdMonthlyReportSource_(props, master, settings, previous, previousBudget);
  const token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  const editKey = KD_MONTHLY_REPORT_EDIT + token;
  const now = Date.now();
  for (const key of props.getKeys()) {
    if (key.startsWith(KD_MONTHLY_REPORT_EDIT) && JSON.parse(props.getProperty(key)).expires <= now) {
      props.deleteProperty(key);
    }
  }
  const record = { recipient: preferences.email, report: report, revision: 0, expires: now + KD_MONTHLY_REPORT_EDIT_MS };
  const message = kdMonthlyReportMessage_(record, token);
  if (MailApp.getRemainingDailyQuota() < 1) throw new Error('מכסת המיילים היומית מוצתה.');
  // Claim delivery before sending so repeated triggers cannot send the same month twice.
  props.setProperties({ [deliveryKey]: 'sending', [editKey]: JSON.stringify(record) });
  MailApp.sendEmail(message);
  props.setProperty(deliveryKey, 'sent');
}

function kdMonthlyReportFormat_(value, decimals) {
  if (value === '') return 'חסר נתון';
  return Number(value).toFixed(decimals).replace(/(\.\d*?[1-9])0+$|\.0+$/, '$1');
}

function kdMonthlyReportMessage_(record, token) {
  const report = record.report;
  const endpoint = ScriptApp.getService().getUrl();
  if (!endpoint) throw new Error('צריך לפרוס את הסקריפט כיישום אינטרנט לפני שליחת הדוח.');
  const url = endpoint + '?action=monthly-report-edit&code=' + encodeURIComponent(token);
  const subject = 'כתבי דעת — דוח חודשי ' + report.monthLabel + (record.revision ? ' (מתוקן)' : '');
  const basis = 'החישוב מבוסס על 1,400 תווים לעמוד, לפי ' +
    kdMonthlyReportFormat_(report.rate, 2) + ' ש״ח ל־1,000 תווים.';
  const lines = KD_MONTHLY_REPORT_FIELDS.map(([key, label, digits]) => [label, kdMonthlyReportFormat_(report[key], digits)]);
  const escape = kdQuotaHtml_;
  const htmlBody = '<div dir="rtl" lang="he" style="font:16px Arial;color:#183452;max-width:650px">' +
    '<h2>' + escape(subject) + '</h2><p>' + escape(basis) + '</p>' +
    '<table style="width:100%;border-collapse:collapse">' + lines.map(([label, value]) =>
      '<tr><th scope="row" style="text-align:right;padding:8px;border-bottom:1px solid #d7e1e8">' +
      escape(label) + '</th><td style="padding:8px;border-bottom:1px solid #d7e1e8">' + escape(value) + '</td></tr>').join('') +
    '</table>' + report.notes.map(note => '<p>' + escape(note) + '</p>').join('') +
    '<p style="margin-top:24px"><a style="color:white;background:#183452;padding:10px 16px;border-radius:6px" href="' +
    escape(url) + '">עריכת נתוני הדוח</a></p></div>';
  return { to: record.recipient, subject: subject,
    body: [subject, basis, ...lines.map(([label, value]) => label + ' — ' + value), ...report.notes,
      'עריכת נתוני הדוח — ' + url].join('\n'), htmlBody: htmlBody, name: 'כתבי דעת' };
}

function kdMonthlyReportValidateEdit_(params, original) {
  const monthLabel = String(params.monthLabel || '').trim();
  if (!kdMonth_(monthLabel)) throw new Error('יש להזין חודש עברי ושנה תקינים.');
  const report = { monthLabel: kdMonthLabel_(kdMonth_(monthLabel)) };
  const fields = [['rate', 'תעריף ל־1,000 תווים בש״ח', 3], ...KD_MONTHLY_REPORT_FIELDS];
  const optional = new Set(['users', 'overPercent', 'paidCount', 'paidPages', 'paidAmount', 'remainingPages', 'remainingAmount']);
  for (const [key, label, digits] of fields) {
    const raw = String(params[key] ?? '').trim();
    const number = Number(raw);
    if (raw === '' && optional.has(key)) { report[key] = ''; continue; }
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

function kdMonthlyReportHtml_(body) {
  return HtmlService.createHtmlOutput('<!doctype html><html lang="he" dir="rtl"><head>' +
    '<meta name="viewport" content="width=device-width, initial-scale=1"><style>' +
    'body{font:16px Arial;color:#183452;background:#faf5eb;margin:0;padding:24px}main{max-width:730px;margin:auto;padding:24px;' +
    'background:#fffdf8;border:1px solid #d4c4ab;border-radius:14px}form{display:grid;gap:14px}label{display:grid;gap:6px}' +
    'input,textarea{font:inherit;padding:8px;border:1px solid #947653;border-radius:5px}button{justify-self:start;padding:12px 18px;' +
    'color:white;background:#183452;border:0;border-radius:6px;font:inherit;cursor:pointer}.fields{display:grid;gap:14px;' +
    'grid-template-columns:repeat(auto-fit,minmax(min(100%,245px),1fr))}</style></head><body><main>' + body +
    '</main></body></html>').setTitle('כתבי דעת — עריכת דוח חודשי');
}

function kdMonthlyReportEditForm_(record, token, entered) {
  const report = record.report;
  const escape = kdQuotaHtml_;
  const fields = [['rate', 'תעריף ל־1,000 תווים בש״ח', 3], ...KD_MONTHLY_REPORT_FIELDS];
  return '<h1>עריכת נתוני הדוח החודשי</h1><p>לאחר השמירה יישלח דוח מתוקן לכתובת המקורית.</p>' +
    '<p>שינוי מספר העמודים או התעריף יעדכן את הסכום המקביל בשקלים, אם השארת את שדה הסכום כפי שהיה.</p>' +
    '<form method="post" target="_top" action="' + escape(ScriptApp.getService().getUrl()) + '">' +
    '<input type="hidden" name="action" value="monthly-report-edit"><input type="hidden" name="code" value="' + escape(token) +
    '"><input type="hidden" name="revision" value="' + record.revision + '">' +
    '<label>החודש העברי<input name="monthLabel" required maxlength="45" value="' + escape(String(entered?.monthLabel ?? report.monthLabel).slice(0, 45)) + '"></label>' +
    '<div class="fields">' + fields.map(([key, label, digits]) =>
      '<label>' + escape(label) + '<input dir="ltr" name="' + key + '" type="number" min="0" max="1000000000" step="' +
      Math.pow(10, -digits) + '" value="' + escape(String(entered?.[key] ??
        (report[key] === '' ? '' : kdMonthlyReportFormat_(report[key], digits))).slice(0, 40)) +
      '"></label>').join('') + '</div>' +
    '<label>הערות<textarea rows="4" name="notes" maxlength="1200">' +
    escape(String(entered?.notes ?? report.notes.join('\n')).slice(0, 1200)) +
    '</textarea></label><button type="submit">שמור ושלח דוח מתוקן</button></form>';
}

function kdMonthlyReportEditPage_(params, save) {
  const token = String(params.code || '');
  const unavailable = '<h1>הקישור אינו תקף או שפג תוקפו</h1>';
  if (!/^[a-f0-9]{64}$/.test(token)) return kdMonthlyReportHtml_(unavailable);
  const props = PropertiesService.getScriptProperties();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(4000)) return kdMonthlyReportHtml_('<h1>הדוח מתעדכן. אפשר לנסות שוב בעוד רגע.</h1>');
  try {
    const key = KD_MONTHLY_REPORT_EDIT + token;
    const record = JSON.parse(props.getProperty(key) || 'null');
    if (!record || record.expires <= Date.now() ||
        kdMonthlyReportPreferences_(kdQuotaMaster_(props))?.email !== record.recipient) {
      return kdMonthlyReportHtml_(unavailable);
    }
    if (record.sending) return kdMonthlyReportHtml_('<h1>שליחת התיקון ממתינה לאימות</h1>');
    if (!save) return kdMonthlyReportHtml_(kdMonthlyReportEditForm_(record, token));
    if (String(record.revision) !== String(params.revision ?? '')) {
      return kdMonthlyReportHtml_('<p role="alert">גרסת הדוח כבר השתנתה. מוצגים הנתונים האחרונים.</p>' +
        kdMonthlyReportEditForm_(record, token));
    }
    let report;
    try {
      report = kdMonthlyReportValidateEdit_(params, record.report);
    } catch (error) {
      return kdMonthlyReportHtml_('<p role="alert">' + kdQuotaHtml_(error.message) + '</p>' +
        kdMonthlyReportEditForm_(record, token, params));
    }
    const updated = { ...record, report: report, revision: record.revision + 1 };
    const message = kdMonthlyReportMessage_(updated, token);
    if (MailApp.getRemainingDailyQuota() < 1) {
      return kdMonthlyReportHtml_('<p role="alert">מכסת המיילים היומית מוצתה.</p>' +
        kdMonthlyReportEditForm_(record, token, params));
    }
    props.setProperty(key, JSON.stringify({ ...updated, sending: true }));
    MailApp.sendEmail(message);
    props.setProperty(key, JSON.stringify(updated));
    return kdMonthlyReportHtml_('<h1>הדוח המתוקן נשלח</h1>');
  } catch (error) {
    console.error('Kitvei Daat monthly report correction: ' + error.name);
    return kdMonthlyReportHtml_('<h1>לא ניתן היה לאמת את שליחת הדוח המתוקן</h1>');
  } finally {
    lock.releaseLock();
  }
}
