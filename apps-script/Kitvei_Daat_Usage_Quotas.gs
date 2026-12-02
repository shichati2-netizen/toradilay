const KD_QUOTA_CONFIG = 'KD_QUOTA_CONFIG_V1';
const KD_QUOTA_REPORT = 'KD_QUOTA_REPORT_ID_V1';
const KD_QUOTA_SYNC = 'KD_QUOTA_SYNC_VERSION_V1';
const KD_QUOTA_DETAIL = 'מכסות לפי תלמיד';
const KD_QUOTA_MONTHLY = 'סיכום שימוש חודשי';
const KD_QUOTA_HEADER_ROW = 7;
const KD_SCAN_PRICE_AGOROT = 120;
const KD_PROOF_PRICE_AGOROT = 71;
const KD_MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני',
  'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];

function kdQuotaAction_(body) {
  if (!isAuthorizedTranscriptionToken_(body.token)) {
    return transcriptionJsonOutput_({ ok: false, error: 'מפתח החיבור אינו תקין.' });
  }
  const props = PropertiesService.getScriptProperties();
  const lock = LockService.getScriptLock();
  try {
    if (body.action === 'quota-config') {
      return transcriptionJsonOutput_({ ok: true, settings: kdQuotaConfig_(props), reportId: props.getProperty(KD_QUOTA_REPORT) });
    }
    if (!lock.tryLock(4000)) {
      return transcriptionJsonOutput_({ ok: false, error: 'דוח השימוש מתעדכן. נסה שוב בעוד מספר רגעים.' });
    }
    try {
      if (body.action === 'quota-save') {
        const settings = kdQuotaValidate_(body.settings);
        if (settings.enabled) kdSyncUsage_(props, settings);
        props.setProperty(KD_QUOTA_CONFIG, JSON.stringify(settings));
        return transcriptionJsonOutput_({ ok: true, settings, reportId: props.getProperty(KD_QUOTA_REPORT) });
      }
      const settings = kdQuotaConfig_(props);
      if (!settings.enabled) return transcriptionJsonOutput_({ ok: true, enabled: false });
      const master = kdSyncUsage_(props, settings);
      if (body.action === 'quota-sync') {
        return transcriptionJsonOutput_({ ok: true, reportId: props.getProperty(KD_QUOTA_REPORT) });
      }
      const studentId = String(body.studentId || '');
      if (!/^\d{9}$/.test(studentId)) throw new Error('תעודת הזהות אינה תקינה.');
      const usage = kdStudentUsage_(master, settings, studentId);
      if (!usage) return transcriptionJsonOutput_({ ok: true, enabled: true, pendingAssociation: true });
      return transcriptionJsonOutput_({ ok: true, enabled: true, month: usage.month,
        scan: usage.scan, proof: usage.proof });
    } finally {
      lock.releaseLock();
    }
  } catch (error) {
    console.error('Kitvei Daat usage quotas:', error.message);
    return transcriptionJsonOutput_({ ok: false, error: String(error.message || error) });
  }
}

function kdStudentUsage_(master, settings, studentId) {
  const roster = kdQuotaRoster_(master, settings);
  const names = Object.keys(roster).filter(function(key) { return roster[key].ids.has(studentId); });
  if (names.length !== 1 || roster[names[0]].ids.size !== 1) return null;
  const month = Utilities.formatDate(new Date(), 'Asia/Jerusalem', 'yyyy-MM');
  const entries = master.getSheetByName(KD_QUOTA_DETAIL).getDataRange().getValues().slice(KD_QUOTA_HEADER_ROW);
  const rows = entries.filter(function(row) { return row[0] === month && kdName_(row[1]) === names[0]; });
  if (rows.length > 1) return null;
  const limit = settings.overrides[studentId] || settings.personal;
  const row = rows[0];
  return {
    month: month,
    scan: kdQuotaBalance_(row ? row[3] : 0, limit.scan, settings.alerts.scan),
    proof: kdQuotaBalance_(row ? row[5] : 0, limit.proof, settings.alerts.proof)
  };
}

function kdCheckSubmissionQuota_(body, studentId, purpose) {
  const props = PropertiesService.getScriptProperties();
  if (!kdQuotaConfig_(props).enabled) return;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(12000)) throw new Error('מכסות השימוש מתעדכנות. יש לנסות שוב בעוד מספר רגעים.');
  try {
    const settings = kdQuotaConfig_(props);
    if (!settings.enabled) return;
    const pages = body.billablePageCount;
    if (!Number.isSafeInteger(pages) || pages < 1) {
      throw new Error('יש לעדכן את כתבי דעת לגרסה התומכת בבדיקת מכסה לפני השליחה.');
    }
    const master = kdSyncUsage_(props, settings);
    const usage = kdStudentUsage_(master, settings, studentId);
    if (!usage) throw new Error('לא ניתן לשייך את חשבון התלמיד לדוח המכסות. נא לפנות למנהל.');
    const kind = purpose === 'proofread' ? 'proof' : 'scan';
    const remaining = usage[kind].remaining;
    if (pages > remaining) {
      const label = kind === 'proof' ? 'הגהה' : 'סריקה חדשה';
      throw new Error('לא ניתן לשלוח ' + pages + ' עמודים. נותרו ' + remaining + ' עמודים במכסת ' + label + ' לחודש זה.');
    }
  } finally {
    lock.releaseLock();
  }
}

function kdQuotaBalance_(used, limit, alerts) {
  const percent = limit > 0 ? Math.floor(used * 100 / limit) : (used > 0 ? 100 : 0);
  return { used: used, limit: limit, remaining: Math.max(0, limit - used), percent: percent, alerts: alerts };
}

function kdQuotaValidate_(raw) {
  raw = raw || {};
  function integer(value, max) {
    if (!Number.isSafeInteger(value) || value < 0 || value > max) throw new Error('ערך מכסה או אחוז התראה אינו תקין.');
    return value;
  }
  function limits(value) {
    value = value || {};
    return { scan: integer(value.scan, 10000000), proof: integer(value.proof, 10000000) };
  }
  function thresholds(values) {
    if (!Array.isArray(values) || values.length > 100) throw new Error('ספי ההתראה אינם תקינים.');
    return [...new Set(values.map(function(value) {
      if (value === 0) throw new Error('סף התראה חייב להיות בין 1 ל־100.');
      return integer(value, 100);
    }))].sort(function(a, b) { return a - b; });
  }
  const suppliedSource = String(raw.sourceId || '').trim();
  const openId = suppliedSource.match(/^https:\/\/drive\.google\.com\/open\?(?:[^#]*&)?id=([\w-]+)(?:[&#].*)?$/);
  const match = suppliedSource.match(/^(?:https:\/\/drive\.google\.com\/file\/d\/|https:\/\/docs\.google\.com\/spreadsheets\/d\/)([\w-]+)(?:[/?#].*)?$|^([\w-]+)$/);
  const sourceId = match ? match[1] || match[2] : openId ? openId[1] : '';
  if ((raw.enabled || suppliedSource) && !/^[\w-]{10,120}$/.test(sourceId)) {
    throw new Error('יש להזין מזהה או קישור תקין לקובץ המקור ב־Drive.');
  }
  const overrides = {};
  Object.entries(raw.overrides || {}).forEach(function(pair) {
    if (!/^\d{9}$/.test(pair[0])) throw new Error('תעודת זהות בהחרגות אינה תקינה.');
    const value = limits(pair[1]);
    overrides[pair[0]] = { scan: value.scan, proof: value.proof, sourceName: String(pair[1].sourceName || '').trim().slice(0, 200) };
  });
  const settings = {
    enabled: raw.enabled === true, sourceId: sourceId, institution: limits(raw.institution),
    personal: limits(raw.personal), alerts: { scan: thresholds(raw.alerts.scan), proof: thresholds(raw.alerts.proof) },
    overrides: overrides
  };
  if (Utilities.newBlob(JSON.stringify(settings)).getBytes().length > 8500) {
    throw new Error('הגדרות ההחרגות גדולות מדי לשמירה.');
  }
  return settings;
}

function kdQuotaConfig_(props) {
  const existing = props.getProperty(KD_QUOTA_CONFIG);
  return existing ? JSON.parse(existing) : {
    enabled: false, sourceId: '', institution: { scan: 0, proof: 0 },
    personal: { scan: 0, proof: 0 }, alerts: { scan: [50, 75, 100], proof: [50, 75, 100] }, overrides: {}
  };
}

function kdName_(name) {
  return String(name || '').normalize('NFKC').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .trim().replace(/\s+/g, ' ').toLowerCase();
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
    const id = String(row[0]).trim();
    if (!aliases.has(id)) add(row[1], id);
  });
  Object.entries(settings.overrides).forEach(function(pair) { add(pair[1].sourceName, pair[0]); });
  return roster;
}

function kdMonth_(input) {
  const label = String(input || '').replace(/[\u200e\u200f]/g, '').trim();
  const iso = label.match(/^(\d{4})[-/](0?[1-9]|1[0-2])$/);
  if (iso) return iso[1] + '-' + iso[2].padStart(2, '0');
  const found = label.match(/^([א-ת]+)[\s-]+(20\d{2})$/);
  if (!found) return '';
  const position = KD_MONTHS.indexOf(found[1]);
  return position < 0 ? '' : found[2] + '-' + String(position + 1).padStart(2, '0');
}

function kdUsageTable_(values, aliases) {
  for (let index = 0; index < Math.min(25, values.length); index++) {
    const normalized = values[index].map(td_normalizeHeader_);
    const columns = aliases.map(function(names) {
      return normalized.findIndex(function(name) { return names.includes(name); });
    });
    if (columns.every(function(column) { return column >= 0; })) {
      return values.slice(index + 1).map(function(row) {
        return columns.map(function(column) { return String(row[column] || '').trim(); });
      }).filter(function(row) { return row[0]; });
    }
  }
  return null;
}

function kdPageNumber_(value) {
  if (!value || /^[-–—]$/.test(value)) return 0;
  const count = String(value).replace(/[,\s]/g, '');
  if (!/^\d+$/.test(count) || !Number.isSafeInteger(Number(count))) throw new Error('נמצא מספר לא תקין בדוח השימוש.');
  return Number(count);
}

function kdReadWorkbook_(workbook) {
  const metricHeaders = [['עבודות'], ['עמודים'], ['הגהותשנקראו', 'הגהות'], ['עמודיהגהה'], ['סהכעמודים']];
  const detail = new Map();
  const monthly = new Map();
  let overall = null;
  workbook.getSheets().forEach(function(sheet) {
    const values = sheet.getDataRange().getDisplayValues();
    const months = kdUsageTable_(values, [['חודש'], ['תלמידים']].concat(metricHeaders));
    if (months) {
      months.forEach(function(row) {
        const month = kdMonth_(row[0]);
        if (month) {
          if (monthly.has(month)) throw new Error('חודש כפול בדוח הסיכום: ' + month);
          monthly.set(month, row.slice(1).map(kdPageNumber_));
        } else if (/^סהכ/.test(td_normalizeHeader_(row[0]))) {
          overall = row.slice(1).map(kdPageNumber_);
        }
      });
      return;
    }
    const month = kdMonth_(sheet.getName());
    if (!month) return;
    if (detail.has(month)) throw new Error('לשונית תלמידים כפולה לחודש ' + month);
    const rows = kdUsageTable_(values, [['תלמיד', 'שםתלמיד']].concat(metricHeaders));
    if (!rows) throw new Error('לא נמצאו כותרות דוח תלמידים בלשונית ' + sheet.getName());
    detail.set(month, rows.filter(function(row) {
      return !/^סהכ/.test(td_normalizeHeader_(row[0]));
    }).map(function(row) { return [row[0]].concat(row.slice(1).map(kdPageNumber_)); }));
  });
  if (!monthly.size || !detail.size) throw new Error('בקובץ המקור חסרים סיכום חודשי או לשוניות תלמידים לפי חודש.');
  monthly.forEach(function(totals, month) {
    if (totals[0] > 0 && !detail.has(month)) throw new Error('חסרה לשונית תלמידים לחודש ' + month + ' בקובץ המקור.');
  });
  return { detail: detail, monthly: monthly, overall: overall };
}

function kdSyncUsage_(props, settings) {
  const source = DriveApp.getFileById(settings.sourceId);
  const master = getCombinedToraDeliaSpreadsheet_();
  const roster = kdQuotaRoster_(master, settings);
  const rosterKey = Object.keys(roster).sort().map(function(key) { return [key, [roster[key].name, ...[...roster[key].ids].sort()]]; });
  const rosterHash = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify([rosterKey, settings])));
  const currentMonth = Utilities.formatDate(new Date(), 'Asia/Jerusalem', 'yyyy-MM');
  const reportIdHint = props.getProperty(KD_QUOTA_REPORT);
  const version = [settings.sourceId, source.getLastUpdated().getTime(), master.getId(), rosterHash, currentMonth, '3'].join(':');
  if (props.getProperty(KD_QUOTA_SYNC) === version && master.getSheetByName(KD_QUOTA_DETAIL) &&
      master.getSheetByName(KD_QUOTA_MONTHLY) && reportIdHint) return master;
  let tempId;
  let parsed;
  try {
    if (source.getMimeType() === MimeType.GOOGLE_SHEETS) {
      parsed = kdReadWorkbook_(SpreadsheetApp.openById(settings.sourceId));
    } else {
      if (!/\.xlsx$/i.test(source.getName())) throw new Error('קובץ המקור צריך להיות Excel (.xlsx) או Google Sheets.');
      if (typeof Drive === 'undefined') throw new Error('יש להפעיל את השירות המתקדם Drive API בפרויקט Apps Script.');
      tempId = Drive.Files.create({
        name: 'Kitvei Daat usage import ' + Utilities.getUuid(), mimeType: MimeType.GOOGLE_SHEETS
      }, source.getBlob(), { fields: 'id' }).id;
      parsed = kdReadWorkbook_(SpreadsheetApp.openById(tempId));
    }
  } finally {
    if (tempId) DriveApp.getFileById(tempId).setTrashed(true);
  }

  let reportId = props.getProperty(KD_QUOTA_REPORT);
  const report = reportId ? SpreadsheetApp.openById(reportId) : SpreadsheetApp.create('כתבי דעת – דוח שימוש ומכסות');
  if (!reportId) {
    reportId = report.getId();
    props.setProperty(KD_QUOTA_REPORT, reportId);
    report.getSheets()[0].setName(KD_QUOTA_DETAIL);
  }
  const details = [['חודש', 'תלמיד', 'עבודות', 'עמודים', 'הגהות שנקראו', 'עמודי הגהה', 'סה״כ עמודים',
    'מכסת סריקה', 'יתרת סריקה', 'ניצול סריקה', 'מכסת הגהה', 'יתרת הגהה', 'ניצול הגהה', 'שיוך', 'מצב סריקה', 'מצב הגהה', 'התראת מכסה']];
  const summaries = [['חודש', 'תלמידים', 'עבודות', 'עמודים', 'הגהות שנקראו', 'עמודי הגהה', 'סה״כ עמודים',
    'מכסת סריקה מוסדית', 'יתרת סריקה מוסדית', 'ניצול סריקה', 'מכסת הגהה מוסדית', 'יתרת הגהה מוסדית', 'ניצול הגהה',
    'תלמידים שמיצו סריקה', 'תלמידים שמיצו הגהה', 'שורות ללא שיוך']];
  const monthKeys = [...new Set([currentMonth, ...parsed.detail.keys(), ...parsed.monthly.keys()])].sort().reverse();
  monthKeys.forEach(function(month) {
    let scanReached = 0;
    let proofReached = 0;
    let unlinked = 0;
    const sourceRows = parsed.detail.get(month) || [];
    const rows = [...sourceRows];
    const counts = rows.reduce(function(names, row) {
      const key = kdName_(row[0]);
      names[key] = (names[key] || 0) + 1;
      return names;
    }, Object.create(null));
    if (month === currentMonth) Object.entries(roster).forEach(function(pair) {
      if (pair[1].ids.size !== 1 || counts[pair[0]]) return;
      rows.push([pair[1].name, 0, 0, 0, 0, 0]);
      counts[pair[0]] = 1;
    });
    rows.forEach(function(row) {
      const key = kdName_(row[0]);
      const ids = roster[key] && roster[key].ids;
      if (!ids || ids.size !== 1 || counts[key] !== 1) unlinked++;
      const student = ids && ids.size === 1 ? [...ids][0] : '';
      const limits = settings.overrides[student] || settings.personal;
      const scan = kdQuotaBalance_(row[2], limits.scan, []);
      const proof = kdQuotaBalance_(row[4], limits.proof, []);
      if (scan.used > 0 && scan.remaining === 0) scanReached++;
      if (proof.used > 0 && proof.remaining === 0) proofReached++;
      details.push([month].concat(row, [limits.scan, scan.remaining, scan.percent / 100,
        limits.proof, proof.remaining, proof.percent / 100,
        counts[key] !== 1 || (ids && ids.size > 1) ? 'כפילות' : student ? 'משויך' : 'טרם שויך',
        kdQuotaFlag_(scan.percent), kdQuotaFlag_(proof.percent), kdQuotaFlag_(Math.max(scan.percent, proof.percent))]));
    });
    const totals = parsed.monthly.get(month) || sourceRows.reduce(function(sum, row) {
      sum[0]++;
      row.slice(1).forEach(function(value, index) { sum[index + 1] += value; });
      return sum;
    }, [0, 0, 0, 0, 0, 0]);
    const scan = kdQuotaBalance_(totals[2], settings.institution.scan, []);
    const proof = kdQuotaBalance_(totals[4], settings.institution.proof, []);
    summaries.push([month].concat(totals, [scan.limit, scan.remaining, scan.percent / 100,
      proof.limit, proof.remaining, proof.percent / 100, scanReached, proofReached, unlinked]));
  });
  if (parsed.overall) summaries.push(['סה״כ לפי קובץ המקור'].concat(parsed.overall, Array(9).fill('')));
  const current = summaries.find(function(row) { return row[0] === currentMonth; });
  [master, report].forEach(function(book) {
    const detailSheet = kdWriteUsageReport_(book, KD_QUOTA_DETAIL, details, [10, 13]);
    const monthlySheet = kdWriteUsageReport_(book, KD_QUOTA_MONTHLY, summaries, [10, 13]);
    if (detailSheet.getMaxColumns() >= 20 &&
        detailSheet.getRange(1, 19).getValue() === 'סיכום לחודש הנוכחי') {
      detailSheet.getRange(1, 19, 11, 2).clear();
    }
    [detailSheet, monthlySheet].forEach(function(sheet) {
      kdWriteCurrentSummary_(sheet, current);
    });
  });
  SpreadsheetApp.flush();
  props.setProperty(KD_QUOTA_SYNC, version);
  return master;
}

function kdCurrentSummaryRows_(totals) {
  const scanCost = totals[3] * KD_SCAN_PRICE_AGOROT;
  const proofCost = totals[5] * KD_PROOF_PRICE_AGOROT;
  return [
    ['סיכום לחודש הנוכחי', totals[0], '', '', ''],
    ['סוג שימוש', 'עמודים שנוצלו', 'עמודים שנותרו', 'מחיר לעמוד', 'עלות לפי שימוש'],
    ['סריקה', totals[3], totals[8], KD_SCAN_PRICE_AGOROT / 100, scanCost / 100],
    ['הגהה', totals[5], totals[11], KD_PROOF_PRICE_AGOROT / 100, proofCost / 100],
    ['סה״כ לחודש', totals[3] + totals[5], totals[8] + totals[11], '', (scanCost + proofCost) / 100]
  ];
}

function kdWriteCurrentSummary_(sheet, totals) {
  const rows = kdCurrentSummaryRows_(totals);
  sheet.getRange(1, 2).setNumberFormat('@');
  sheet.getRange(1, 1, rows.length, rows[0].length).setValues(rows);
  sheet.getRange(1, 1, 2, 5).setBackground('#183452').setFontColor('#ffffff').setFontWeight('bold').setWrap(true);
  sheet.getRange(3, 1, 2, 5).setBackground('#edf4fa').setFontColor('#183452');
  sheet.getRange(5, 1, 1, 5).setBackground('#d6e7f6').setFontColor('#183452').setFontWeight('bold');
  sheet.getRange(3, 2, 3, 2).setNumberFormat('#,##0');
  sheet.getRange(3, 4, 3, 2).setNumberFormat('"₪" #,##0.00');
  sheet.setRowHeight(1, 34);
  sheet.setRowHeight(2, 33);
  sheet.setRowHeight(6, 12);
  sheet.setColumnWidth(1, 190);
}

function kdQuotaFlag_(percent) {
  return percent >= 100 ? 'אדום — המכסה מוצתה' : percent >= 75 ? 'כתום — 75% ומעלה' : 'תקין';
}

function kdWriteUsageReport_(book, name, rows, percentColumns) {
  const sheet = book.getSheetByName(name) || book.insertSheet(name);
  const width = rows[0].length;
  const header = KD_QUOTA_HEADER_ROW;
  const firstData = header + 1;
  const lastRow = header + rows.length - 1;
  const requiredRows = Math.max(firstData, lastRow);
  if (sheet.getMaxRows() < requiredRows) sheet.insertRowsAfter(sheet.getMaxRows(), requiredRows - sheet.getMaxRows());
  const existingFilter = sheet.getFilter();
  const criteria = existingFilter ? Array.from({ length: width }, function(_, index) {
    return index < existingFilter.getRange().getNumColumns() ? existingFilter.getColumnFilterCriteria(index + 1) : null;
  }) : [];
  if (existingFilter) existingFilter.remove();

  const previous = sheet.getLastRow();
  const title = sheet.getRange(1, 1, header - 1, width);
  title.clear();
  sheet.getRange(header, 1, rows.length, name === KD_QUOTA_DETAIL ? 2 : 1).setNumberFormat('@');
  sheet.getRange(header, 1, rows.length, width).setValues(rows.map(function(row) {
    return row.map(function(value) {
      return typeof value === 'string' && value.startsWith('=') ? "'" + value : value;
    });
  }));
  if (previous > lastRow) sheet.getRange(lastRow + 1, 1, previous - lastRow, width).clearContent();
  sheet.setRightToLeft(true).setFrozenRows(header);
  sheet.getRange(header, 1, 1, width).setBackground('#183452').setFontColor('#ffffff').setFontWeight('bold').setWrap(true);
  sheet.setRowHeight(header, 38);
  sheet.setColumnWidths(1, width, 118);
  sheet.setColumnWidth(name === KD_QUOTA_DETAIL ? 2 : 1, 190);
  const filter = sheet.getRange(header, 1, Math.max(2, rows.length), width).createFilter();
  criteria.forEach(function(item, index) { if (item) filter.setColumnFilterCriteria(index + 1, item); });
  if (rows.length > 1) {
    const bands = rows.slice(1).map(function(_, index) {
      return Array(width).fill(index % 2 === 0 ? '#ffffff' : '#edf4fa');
    });
    sheet.getRange(firstData, 1, rows.length - 1, width).setBackgrounds(bands);
    percentColumns.forEach(function(column) {
      sheet.getRange(firstData, column, rows.length - 1, 1).setNumberFormat('0%');
    });
    const cells = percentColumns.map(function(column) { return sheet.getRange(firstData, column, rows.length - 1, 1); });
    if (name === KD_QUOTA_DETAIL) cells.push(sheet.getRange(firstData, 15, rows.length - 1, 3));
    const rules = [
      SpreadsheetApp.newConditionalFormatRule().whenNumberGreaterThanOrEqualTo(1)
        .setBackground('#f4cccc').setFontColor('#990000').setRanges(cells.slice(0, 2)).build(),
      SpreadsheetApp.newConditionalFormatRule().whenNumberBetween(0.75, 0.999999)
        .setBackground('#fce5cd').setFontColor('#783f04').setRanges(cells.slice(0, 2)).build()
    ];
    if (name === KD_QUOTA_DETAIL) {
      rules.push(SpreadsheetApp.newConditionalFormatRule().whenTextStartsWith('אדום')
        .setBackground('#f4cccc').setFontColor('#990000').setRanges([cells[2]]).build());
      rules.push(SpreadsheetApp.newConditionalFormatRule().whenTextStartsWith('כתום')
        .setBackground('#fce5cd').setFontColor('#783f04').setRanges([cells[2]]).build());
    }
    sheet.setConditionalFormatRules(rules);
  } else {
    sheet.setConditionalFormatRules([]);
  }
  return sheet;
}

function syncKitveiDaatUsageQuotas() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const props = PropertiesService.getScriptProperties();
    const settings = kdQuotaConfig_(props);
    if (settings.enabled) kdSyncUsage_(props, settings);
  } finally {
    lock.releaseLock();
  }
}

function installKitveiDaatUsageQuotaTrigger() {
  const handler = 'syncKitveiDaatUsageQuotas';
  if (!ScriptApp.getProjectTriggers().some(function(trigger) { return trigger.getHandlerFunction() === handler; })) {
    ScriptApp.newTrigger(handler).timeBased().everyMinutes(15).create();
  }
}
