
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {createHash}=require('node:crypto');
const box={console,KD_QUOTA_SETTINGS:"quota-settings",SpreadsheetApp:{flush(){}},Utilities:{getUuid:()=>'aa111111-1111-4111-8111-111111111111',
    DigestAlgorithm:{SHA_256:'sha256'},computeDigest:(algo,value)=>createHash(algo).update(value).digest(),
    base64EncodeWebSafe:value=>Buffer.from(value).toString('base64url'),
    formatDate(date,timeZone,format){
      assert.equal(format,'dd/MM/yyyy HH:mm:ss');
      const fields=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone, year:'numeric', month:'2-digit', day:'2-digit',
        hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23'}).formatToParts(date).map(part=>[part.type,part.value]));
      return fields.day+'/'+fields.month+'/'+fields.year+' '+fields.hour+':'+fields.minute+':'+fields.second;
    }},
  kdSafeCell_:x=>x,kdQuotaHtml_:x=>String(x),kdQuotaPage_:(html)=>html};
vm.createContext(box);
const sourceCode=require('node:fs').readFileSync('apps-script/Kitvei_Daat_Usage_Quotas.gs','utf8');
vm.runInContext(sourceCode,box);
box.kdQuotaPage_ = html => html;
box.kdFlushAccountsJournal_ = () => {};
const id='012345678';
const names=new Map([[id,'תלמיד מדומה']]);
const category='תשלום עבור סריקות - כתבי דעת (1.8 על כל 1000 תווים) התשלום בכפולות של 1.8';
const input=['1001','27/12/2026 20:00:00',id,'18.00','ILS',category,'92345','רגיל','1'];
const good={values:input};
const props=new Map();
assert.equal(box.kdNedarimClassify_(good,names).units,10);
for(const [index,value] of [[2,'12345678'],[3,'18.01'],[3,'-18'],[4,'USD'],[5,'קטגוריה אחרת'],[6,''],[6,'1111111'],[7,'זיכוי'],[8,'2']]){
  const values=[...input];values[index]=value;
  assert.equal(box.kdNedarimClassify_({values},names).units,0);
}
const p={getProperty:k=>props.get(k),setProperty:(k,v)=>props.set(k,v),deleteProperty:k=>props.delete(k),getKeys:()=>[...props.keys()],getProperties:()=>Object.fromEntries(props)};
let rows=[],assignmentHeader="";
const sheet={
  getLastRow:()=>rows.length+3,
  getMaxColumns:()=>26,
  getLastColumn:()=>assignmentHeader ? 12 : 11,
  getRange(a,b,c,d){
    if(typeof a==='string')return {getDisplayValue:()=>a==='B1'?mode:'',
      setValue(value){if(a==='B1')mode=value}};
    if(a===3&&b===12)return {getDisplayValue:()=>assignmentHeader,setValue:v=>{assignmentHeader=v}};
    return {getValues:()=>c!==undefined?rows.slice(a-4,a-4+c).map(row=>row.slice(b-1,b-1+d)):[],
      getDisplayValue:()=>String(rows[a-4]?.[b-1]??''),
      setValue(v){rows[a-4][b-1]=v},
      setValues(vs){for(const [i,v] of vs[0].entries())rows[a-4][b-1+i]=v},
      createTextFinder(t){return {matchEntireCell(){return this},findNext(){const k=rows.findIndex(r=>r[0]===t);return k<0?null:{getRow:()=>k+4}}}}
    };
  },
  appendRow(r){rows.push(r)}
};
let source=[good],mode='ידני',mail=0,credits=0;
const master={getSheetByName:()=>null};
box.PropertiesService={getScriptProperties:()=>p};
box.LockService={getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})};
box.kdQuotaMaster_=()=>master;
box.kdNedarimLedger_=()=>sheet;
const readNedarimRows=box.kdNedarimRows_;
const importedHeaders=['מספר עסקה','תאריך ושעה','תעודת זהות','סכום','מטבע','קטגוריה','מספר אישור','סוג עסקה','מספר תשלומים','שם משלם','טלפון','מייל משלם','מספר קבלה','הערות'];
const importedValues=[...input,'משלם לדוגמה','0500000000','payer@example.test','9876','הערה לדוגמה'];
const importSheet={getLastRow:()=>2,getLastColumn:()=>importedHeaders.length,
  getRange:(row,_col,_n,width)=>({getDisplayValues:()=>[row===1?importedHeaders:importedValues.slice(0,width)]})};
const parsed=readNedarimRows({getSheetByName:()=>importSheet})[0];
assert.equal(parsed.values[2],id);
assert.equal(parsed.details.payerName,'משלם לדוגמה');
assert.equal(parsed.details.phone,'0500000000');
assert.equal(parsed.details.receipt,'9876');
assert.equal(parsed.details.email,'payer@example.test');
assert.equal(parsed.details.comments,'הערה לדוגמה');
box.kdNedarimRows_=()=>source;
box.kdJournalStudentNames_=()=>names;
box.kdNedarimDate_=value=>value ? 2000 : NaN;
box.kdNedarimNotifyManager_=(_p,_sheet,row)=>{mail++;rows[row-4][7]='נשלחה';};

const journal=[];
const quotaRows=[['חודש','ת״ז','מכסה','עודכן','מזהה עסקת נדרים','יחידות']];
const quotaSheet={
  getRange(row,column,rows){
    return {
      getDisplayValue(){return String(quotaRows[row-1]?.[column-1]??'')},
      getValues(){return [quotaRows[row-1]]},
      createTextFinder(value){return {matchEntireCell(){return this},findNext(){
        const match=quotaRows.findIndex((record,index)=>index >= row-1&&String(record[column-1])===value);
        return match===-1?null:{getRow:()=>match+1};
      }}}
    };
  },
  getMaxColumns:()=>6,getLastRow:()=>quotaRows.length,
  appendRow:value=>quotaRows.push(value)
};
box.kdQuotaConfig_=()=>({enabled:true,personalUnits:10});
box.kdQuotaOverrides_=()=>new Map();
box.kdCurrentMonth_=()=> '5787-04';
box.kdCreditMode_=()=>true;
box.kdQuotaToStorage_=units=>units*1.5;
box.kdQueueAccountEvent_=(_p,event)=>journal.push(event);
const actualCredit=box.kdNedarimCredit_;
box.kdNedarimCredit_=(_p,_m,_l,row,_payment,units)=>{credits+=units;rows[row-4][6]='זוכה';return units;};
box.ScriptApp={getService:()=>({getUrl:()=> 'https://example.test/exec'})};
p.setProperty('KD_NEDARIM_BASELINE','3000');
box.syncKitveiDaatNedarimPayments();
assert.equal(rows.length,0);
p.setProperty('KD_NEDARIM_BASELINE','1000');
box.syncKitveiDaatNedarimPayments();
box.syncKitveiDaatNedarimPayments();
assert.equal(mail,1);
assert.equal(credits,0);
mode='אוטומטי';
source=[good,{values:['1002',...input.slice(1)]}];
box.syncKitveiDaatNedarimPayments();
box.syncKitveiDaatNedarimPayments();
assert.equal(credits,10);
assert.equal(rows[0][6],'ממתין לאישור');
const code='a'.repeat(64);
p.setProperty('KD_NEDARIM_TOKEN_'+code,JSON.stringify({transaction:'1001',expires:Date.now()+10000}));
assert.match(box.kdNedarimPaymentPage_({code},false),/value="10"/);
assert.equal(credits,10);
box.kdNedarimPaymentPage_({code,units:'11'},true);
assert.equal(credits,10);
assert.match(box.kdNedarimPaymentPage_({code,units:'11',confirm:'yes'},true),/11 יחידות/);
assert.equal(credits,21);
box.kdNedarimPaymentPage_({code,units:'11',confirm:'yes'},true);
assert.equal(credits,21);
console.log('Passed: exact amounts and identity, exception screening, safe cutoff, single mail, manual versus automatic, explicit approval, and duplicate prevention.');

const realQuotaMaster={getSheetByName:name=> name==='מכסות אישיות בקרדיטים'?quotaSheet:null};
const real=box.kdNedarimClassify_({values:['1003',...input.slice(1)]},names);
rows.push(['1003',new Date(),id,'מדומה',18,10,'ממתין לאישור','','','','']);
const creditRow=rows.length+3;
const persist=sheet.getRange;
let failLedger=true;
sheet.getRange=function (...args){
  if(failLedger&&args[0]===creditRow&&args[1]===7)throw new Error('simulated interruption after the quota write');
  return persist.apply(this,args);
};
assert.throws(()=>actualCredit(p,realQuotaMaster,sheet,creditRow,real,10),/interruption/);
assert.equal(quotaRows.length,2);
assert.equal(quotaRows[1][2],30);
failLedger=false;
assert.equal(actualCredit(p,realQuotaMaster,sheet,creditRow,real,10),10);
assert.equal(quotaRows.length,2);
assert.equal(rows[creditRow-4][6],'זוכה');
assert.deepEqual(journal,['nedarim:1003']);
console.log('Passed: atomic quota-plus-transaction record and recovery from an interrupted credit.');

box.isAuthorizedTranscriptionToken_ = token => token === 'authorized';
box.transcriptionJsonOutput_ = value => value;
box.kdQuotaMaster_ = () => master;
box.kdNedarimLedger_ = () => sheet;
box.kdNedarimCredit_ = (_p,_m,_l,row,_payment,units) => { credits+=units; rows[row-4][6]='זוכה'; rows[row-4][9]=units; return units; };
const newPayment = { values: ['1004',...input.slice(1)] };
source.push(newPayment);
rows.push(['1004',new Date(),id,'מדומה',18,10,'ממתין לאישור','','','','']);
const alerts=box.kdNedarimPendingAlerts_(p,master);
assert.equal(alerts.length,1);
assert.equal(alerts[0].cents,1800);
assert.equal(alerts[0].units,10);
const request={action:'quota-approve-nedarim',metric:'characters',creditsSupported:true,token:'authorized',
  transaction:'1004',studentId:id,expectedCents:1800,confirm:true,units:9};
assert.equal(box.kdQuotaAction_({...request,token:'bad'}).ok,false);
assert.equal(box.kdQuotaAction_({...request,confirm:false}).ok,false);
assert.equal(box.kdQuotaAction_({...request,expectedCents:1900}).ok,false);
assert.equal(box.kdQuotaAction_(request).creditedUnits,9);
assert.equal(box.kdQuotaAction_({...request,units:12}).creditedUnits,9);
assert.equal(box.kdNedarimPendingAlerts_(p,master).length,0);
console.log('Passed: authenticated management alerts and idempotent approval with edited units.');

const modeRequest={...request,action:'quota-set-nedarim-mode',expectedMode:'אוטומטי',mode:'ידני'};
assert.equal(box.kdQuotaAction_({...modeRequest,confirm:false}).ok,false);
assert.equal(box.kdQuotaAction_(modeRequest).nedarimMode,'ידני');
assert.equal(box.kdQuotaAction_(modeRequest).ok,false);
console.log('Passed: explicit and concurrent-safe control of automatic mode.');

 
// Payment exceptions are visible to full management, not approvable, and remain open on reruns.
const missing={row:12,values:['1005','Mon Dec 28 2026 16:56:17 GMT+0200 (שעון ישראל (חורף))','','9.00',...input.slice(4)],details:{payerName:'משלם ללא תעודה',phone:'500000001',email:'test@example.test',receipt:'123',comments:'בירור'}};
const unknown={row:13,values:['1006',input[1],'001234567','5.40',...input.slice(4)],details:{payerName:'משלם לא רשום',phone:'0500000002'}};
const wrongAmount={row:14,values:['1007',input[1],id,'5.41',...input.slice(4)]};
const previousCredits=credits,previousMail=mail;
mode='אוטומטי';
source.push(missing,unknown,wrongAmount);
box.syncKitveiDaatNedarimPayments();
box.syncKitveiDaatNedarimPayments();
assert.equal(credits,previousCredits);
assert.equal(mail,previousMail);
assert.equal(rows.filter(row=>row[0]==='1005').length,1);
assert.equal(rows.find(row=>row[0]==='1005')[6],'חריגה');
assert.equal(rows.find(row=>row[0]==='1006')[6],'חריגה');
assert.equal(box.kdNedarimPendingAlerts_(p,master).length,0);
let verification=box.kdNedarimVerificationAlerts_(p,master);
assert.equal(verification.length,3);
assert.match(verification.find(row=>row.transaction==='1007').detail,/כפולה/);
let alert=verification.find(row=>row.transaction==='1005');
assert.equal(alert.payerName,missing.details.payerName);
assert.equal(alert.studentId,'');
assert.equal(alert.phone,'0500000001');
assert.equal(alert.date,'28/12/2026 16:56:17');
assert.equal(box.kdNedarimDisplayDate_('Mon Jun 01 2026 13:00:00 GMT+0000 (UTC)'), '01/06/2026 16:00:00');
assert.equal(box.kdNedarimDisplayDate_(''), '');
assert.equal(box.kdNedarimPhone_('0500000000'), '0500000000');
assert.equal(box.kdNedarimPhone_('20000000'), '020000000');
assert.equal(box.kdNedarimPhone_('+972-50-0000000'), '+972-50-0000000');
assert.equal(box.kdNedarimPhone_('1234'), '1234');
assert.equal(alert.cents,900);
assert.equal(alert.estimatedUnits,5);
assert.equal(alert.email,'test@example.test');
assert.equal(alert.confirmation,input[6]);
assert.equal(alert.receipt,'123');
assert.equal(alert.comments,'בירור');
assert.equal(verification.find(row=>row.transaction==='1006').studentId,'001234567');
assert.equal(box.kdQuotaAction_({...request,transaction:'1005',expectedCents:900,units:5}).ok,false);
assert.equal(rows.find(row=>row[0]==='1005')[6],'חריגה');
// Source duplicates must never expose one arbitrary payer's details.
source.push({...missing,details:{payerName:'אדם אחר'}});
alert=box.kdNedarimVerificationAlerts_(p,master).find(row=>row.transaction==='1005');
assert.equal(alert.sourceAvailable,false);
assert.equal(alert.payerName,'');
source.pop();
box.kdManagementAlerts_=()=>({alertCount:0,paymentDeclarations:[]});
box.kdScanDeclarationBlockHistory_=()=>[];
const navigation={action:'quota-payment-alerts',creditsSupported:true,includeNedarim:true,countOnly:true};
const count=box.kdReadQuotaNavigation_(p,navigation);
assert.equal(count.alertCount,3);
assert.equal(count.nedarimVerificationAlerts,undefined);
const full=box.kdReadQuotaNavigation_(p,{...navigation,countOnly:false});
assert.equal(full.nedarimVerificationAlerts.length,3);
const readKey='KD_MANAGEMENT_ALERT_READ:'+full.nedarimVerificationAlerts[0].alertId;
p.setProperty(readKey,'2026-12-29T19:00:00.000Z');
assert.equal(box.kdReadQuotaNavigation_(p,navigation).alertCount,2);
p.setProperty(readKey,'unread');
assert.equal(box.kdReadQuotaNavigation_(p,navigation).alertCount,3);
const station=box.kdReadQuotaNavigation_(p,{...navigation,countOnly:false,includeNedarim:false});
assert.equal(station.nedarimVerificationAlerts.length,0);
assert.equal(station.alertCount,0);
// Even if source identity is later corrected, it cannot self-credit or silently disappear.
missing.values[2]=id;
box.syncKitveiDaatNedarimPayments();
assert.equal(rows.find(row=>row[0]==='1005')[6],'חריגה');
alert=box.kdNedarimVerificationAlerts_(p,master).find(row=>row.transaction==='1005');
assert.equal(alert.originalStudentId,'');
assert.equal(alert.studentId,id);
assert.equal(credits,previousCredits);
console.log('Passed: unmatched-ID verification alerts, full-admin count and details, no credit, duplicate-source protection, leading zeros, and corrected-source safety.');

const assignedRequest={...request,action:'quota-assign-nedarim',transaction:'1005',expectedCents:900,expectedMode:'ידני',sourceRevision:alert.sourceRevision};
const beforeAssignment=credits;
assert.equal(alert.canAssign,true);
assert.equal(full.nedarimVerificationAlerts.find(row=>row.transaction==='1007').canAssign,false);
assert.equal(box.kdQuotaAction_(assignedRequest).ok,false); // stale mode cannot credit
mode='ידני';
assert.equal(box.kdQuotaAction_({...assignedRequest,token:'bad'}).ok,false);
assert.equal(box.kdQuotaAction_({...assignedRequest,studentId:'009999999'}).ok,false);
assert.equal(box.kdQuotaAction_({...assignedRequest,expectedCents:901}).ok,false);
source.push(missing);
assert.equal(box.kdQuotaAction_(assignedRequest).ok,false);
source.pop();
missing.values[2]=''; // the chosen student is recorded independently of the provider's ID
assert.equal(box.kdQuotaAction_(assignedRequest).ok,false); // same amount, but payer details changed
assignedRequest.sourceRevision=box.kdNedarimVerificationAlerts_(p,master).find(row=>row.transaction==='1005').sourceRevision;
const manual=box.kdQuotaAction_(assignedRequest);
assert.equal(manual.ok,true);
assert.equal(manual.pendingPayment.studentId,id);
assert.equal(manual.pendingPayment.units,5);
assert.equal(manual.pendingPayment.alertId,full.nedarimVerificationAlerts.find(row=>row.transaction==='1005').alertId);
assert.equal(manual.creditedUnits,0);
assert.equal(credits,beforeAssignment);
assert.equal(missing.values[2],'');
assert.equal(box.kdQuotaAction_(assignedRequest).pendingPayment.units,5);
box.syncKitveiDaatNedarimPayments();
assert.equal(box.kdNedarimPendingAlerts_(p,master).find(row=>row.transaction==='1005').studentId,id);
const staleLink='b'.repeat(64);
p.setProperty('KD_NEDARIM_TOKEN_'+staleLink,JSON.stringify({transaction:'1005',expires:Date.now()+10000}));
assert.match(box.kdNedarimPaymentPage_({code:staleLink},false),/שיוך התלמיד השתנה/);
const approveAssigned={...request,transaction:'1005',expectedCents:900,units:5};
missing.values[4]='USD';
assert.equal(box.kdQuotaAction_(approveAssigned).ok,false);
missing.values[4]='ILS';
assert.equal(box.kdQuotaAction_(approveAssigned).creditedUnits,5);
assert.equal(box.kdQuotaAction_(approveAssigned).creditedUnits,5);
assert.equal(credits,beforeAssignment+5);

mode='אוטומטי';
const autoRequest={...assignedRequest,transaction:'1006',expectedCents:540,expectedMode:mode,sourceRevision:box.kdNedarimSourceRevision_(unknown)};
const automatic=box.kdQuotaAction_(autoRequest);
assert.equal(automatic.ok,true);
assert.equal(automatic.pendingPayment,null);
assert.equal(automatic.creditedUnits,3);
assert.equal(box.kdQuotaAction_(autoRequest).creditedUnits,3);
assert.equal(credits,beforeAssignment+8);
names.set('001234567','נמען אחר');
assert.equal(box.kdQuotaAction_({...autoRequest,studentId:'001234567'}).ok,false);
box.syncKitveiDaatNedarimPayments();
assert.equal(credits,beforeAssignment+8);
const recoverable={values:['1008',input[1],'','7.20',...input.slice(4)]};
source.push(recoverable);
box.syncKitveiDaatNedarimPayments();
const retryRequest={...autoRequest,transaction:'1008',expectedCents:720,sourceRevision:box.kdNedarimSourceRevision_(recoverable)};
const creditNormally=box.kdNedarimCredit_;
box.kdNedarimCredit_=()=>{throw new Error('simulated credit failure');};
const delayed=box.kdQuotaAction_(retryRequest);
assert.equal(delayed.ok,true);
assert.match(delayed.creditError,/simulated/);
assert.equal(rows.find(row=>row[0]==='1008')[2],id);
assert.equal(rows.find(row=>row[0]==='1008')[6],'ממתין לזיכוי אוטומטי');
assert.equal(credits,beforeAssignment+8);
box.kdNedarimCredit_=creditNormally;
box.syncKitveiDaatNedarimPayments();
assert.equal(box.kdQuotaAction_(retryRequest).creditedUnits,4);
assert.equal(credits,beforeAssignment+12);
console.log('Passed: manual and automatic assignment, duplicate and stale source rejection, retained payer ID, retry, and idempotent credit.');

const noteEntry = (transaction, notes, payer = '001234567') => ({
  values: [transaction, input[1], payer, '9.00', ...input.slice(4)], details: { comments: notes },
});
const exactNotes = 'תלמיד מדומה · 012345678';
const firstFromNote = noteEntry('1009', exactNotes);
const conflictFromNote = noteEntry('1010', 'נמען אחר · 012345678');
const repeated = noteEntry('1011', exactNotes);
source.push(firstFromNote, conflictFromNote, repeated, { ...repeated });
const beforeNotes = credits;
box.syncKitveiDaatNedarimPayments();
box.syncKitveiDaatNedarimPayments();
assert.equal(rows.find(row => row[0] === '1009')[2], id);
assert.equal(rows.find(row => row[0] === '1009')[6], 'זוכה');
assert.equal(rows.find(row => row[0] === '1010')[6], 'דורשת בדיקה');
assert.equal(rows.find(row => row[0] === '1011')[6], 'דורשת בדיקה');
assert.equal(credits, beforeNotes + 5);
assert.equal(firstFromNote.values[2], '001234567');

mode = 'ידני';
const manuallySuggested = noteEntry('1012', 'שם התלמיד: תלמיד מדומה | ת.ז. 012345678', '');
source.push(manuallySuggested);
box.syncKitveiDaatNedarimPayments();
const suggestion = box.kdNedarimVerificationAlerts_(p, master).find(row => row.transaction === '1012');
assert.equal(suggestion.suggestedStudentId, id);
assert.equal(suggestion.suggestedStudentName, 'תלמיד מדומה');
assert.equal(credits, beforeNotes + 5);
const chooseOther = { ...assignedRequest, transaction: '1012', studentId: '001234567', sourceRevision: suggestion.sourceRevision };
manuallySuggested.details.comments += ' · הפניה';
assert.equal(box.kdQuotaAction_(chooseOther).ok, false);
chooseOther.sourceRevision = box.kdNedarimSourceRevision_(manuallySuggested);
const assignedToOther = box.kdQuotaAction_(chooseOther);
assert.equal(assignedToOther.pendingPayment.studentId, '001234567');
assert.equal(assignedToOther.creditedUnits, 0);
assert.equal(credits, beforeNotes + 5);
console.log('Passed: automatic matching from payment notes, no duplicate credit, mismatch held, manual suggestion, alternate student, and edited notes rejected.');

const approveOther = {
  ...request, transaction: '1012', studentId: '001234567', targetStudentId: id, expectedCents: 900, units: 5,
};
assert.equal(box.kdQuotaAction_(approveOther).creditedUnits, 5);
assert.equal(rows.find(row => row[0] === '1012')[2], id);
assert.equal(box.kdQuotaAction_(approveOther).creditedUnits, 5);
assert.equal(box.kdQuotaAction_({ ...approveOther, studentId: id, targetStudentId: '001234567' }).ok, false);
assert.equal(credits, beforeNotes + 10);
console.log('Passed: alternate recipient approval credits only the chosen student, once.');

const autoDeclarationPayment = noteEntry('1030', exactNotes, '001234567');
const duplicateDeclaration = noteEntry('1031', exactNotes, id);
const oldDeclaration = noteEntry('1032', exactNotes, id);
oldDeclaration.values[1] = '01/12/2026 20:00:00';
const conflictingDeclaration = noteEntry('1033', 'נמען אחר · 012345678', id);
const archive = [];
box.kdArchiveManagementAlert_ = (_props, _master, entry, title) => archive.push({ entry, title });
box.kdNedarimDate_ = date => date === oldDeclaration.values[1] ? 1500 : 2000;
box.kdHebrewMonthForDate_ = formatted => formatted === 'old-month' ? '5787-03' : '5787-04';
const formatPaymentDate = box.Utilities.formatDate;
box.Utilities.formatDate = (date, zone, format) => format === 'yyyy-MM-dd'
  ? (Number(date) === 1500 ? 'old-month' : 'current-month') : formatPaymentDate(date, zone, format);
const autoSettings = { enabled: true, requireScanOverageDeclaration: true, verifyOverageNedarim: true, personalUnits: 10, alerts: [50, 75, 100] };
box.kdQuotaConfig_ = () => autoSettings;
box.kdSyncUsage_ = () => {};
box.kdQuotaUsageIndex_ = () => new Map([['5787-04:' + id, { name: 'תלמיד מדומה', balance: { used: 10500, reached: true } }]]);
const declaration = { action: 'quota-student', token: 'authorized', creditsSupported: true, metric: 'characters',
  studentId: id, confirmOverageMonth: '5787-04' };
source = [duplicateDeclaration, { ...duplicateDeclaration }, oldDeclaration, conflictingDeclaration];
assert.equal(box.kdQuotaAction_(declaration).overagePaymentNotFound, true);
assert.equal(p.getProperty('KD_SCAN_OVERAGE:5787-04:' + id), undefined);
assert.equal(archive.length, 0);
source.push(autoDeclarationPayment);
const startCredit = credits;
const creditDecl = box.kdNedarimCredit_;
box.kdNedarimCredit_ = (...args) => { creditDecl(...args); throw new Error('interrupted after credit'); };
assert.equal(box.kdQuotaAction_(declaration).ok, false);
assert.equal(credits, startCredit + 5);
assert.equal(p.getProperty('KD_SCAN_OVERAGE_PAYMENT:5787-04:' + id), '1030');
assert.equal(p.getProperty('KD_SCAN_OVERAGE:5787-04:' + id), undefined);
box.kdNedarimCredit_ = creditDecl;
assert.equal(box.kdQuotaAction_(declaration).overageDeclarationAccepted, true);
assert.equal(credits, startCredit + 5);
assert.equal(JSON.parse(p.getProperty('KD_SCAN_OVERAGE:5787-04:' + id)).verifiedTransaction, '1030');
assert.equal(p.getProperty('KD_SCAN_OVERAGE_PAYMENT:5787-04:' + id), undefined);
assert.equal(archive[0].title, 'הטענה נקלטה');
assert.equal(archive[0].entry.studentId, id);
assert.equal(archive[0].entry.units, 5);
assert.equal(archive[0].entry.transaction, '1030');
assert.equal(p.getProperty('KD_MANAGEMENT_ALERT_READ:' + archive[0].entry.alertId), 'unread');
assert.equal(box.kdQuotaAction_(declaration).overageDeclarationAccepted, true);
assert.equal(archive.length, 1);
assert.equal(credits, startCredit + 5);
console.log('Passed: automatic declaration rejects invalid, old and ambiguous payments, credits once, recovers after interruption and records an unread top-up alert.');
