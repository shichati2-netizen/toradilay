
const assert=require('node:assert/strict');
const vm=require('node:vm');
const box={console,KD_QUOTA_SETTINGS:"quota-settings",SpreadsheetApp:{flush(){}},Utilities:{getUuid:()=>'aa111111-1111-4111-8111-111111111111'},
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
const p={getProperty:k=>props.get(k),setProperty:(k,v)=>props.set(k,v),deleteProperty:k=>props.delete(k),getKeys:()=>[...props.keys()]};
let rows=[];
const sheet={
  getLastRow:()=>rows.length+3,
  getRange(a,b,c,d){
    if(typeof a==='string')return {getDisplayValue:()=>a==='B1'?mode:'',
      setValue(value){if(a==='B1')mode=value}};
    return {getValues:()=>c!==undefined?rows.slice(a-4,a-4+c):[],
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
box.kdNedarimRows_=()=>source;
box.kdJournalStudentNames_=()=>names;
box.kdNedarimDate_=()=>2000;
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
box.kdNedarimCredit_ = (_p,_m,_l,row,_payment,units) => { rows[row-4][6]='זוכה'; rows[row-4][9]=units; return units; };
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
