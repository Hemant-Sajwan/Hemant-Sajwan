/*
 * Simulation harness: a fake Google Apps Script environment for testing registrations.gs, reminders.gs and
 * emails.gs in Node before Hemant pastes them (no Google account needed).
 *
 * Usage:
 *   cat google-apps-script/{registrations,reminders,emails}.gs > /tmp/all.gs
 *   node my-test.js /tmp/all.gs        (my-test.js lives next to this file or requires it by path)
 *
 *   // my-test.js
 *   const H = require('./sim-harness.js');
 *   const { api, sheets, mails, IST, FDate, mk, COLS } = H;
 *   H.NOW = IST('2026-12-02T10:00'); api.setupReminders();          // every top-level function is on `api`
 *   sheets['Settings'].grid[1] = ["evening","evening-bootcamp","2nd & 3rd Dec 2026 (Wed–Thu)","t",
 *                                 "02/12/2026 19:30","03/12/2026 19:30","https://join","",""];
 *   const ev = sheets['evening-bootcamp'] = mk('evening-bootcamp'); ev.grid.push(COLS.slice());
 *   ... push rows, move H.NOW forward, call api.runEmailSchedule(), inspect `mails`, sheet grids, H.FETCH ...
 *
 * Knobs: H.NOW (clock), H.BUSY (script lock held by another run), H.ANSWERS (answers for ui.prompt),
 * H.FETCH_HANDLER = (url, opts) => ({code, body}) to fake HTTP APIs (WhatsApp, Meta, SendMails), H.ACTIVE /
 * H.ACTIVEROW (selected sheet/row for menu functions). Sheets behave like real ones where it mattered so far:
 * an empty tick box holds FALSE (counts as data), getLastRow ignores blank rows, dates are IST.
 * Set SHOWERR=1 to print console.error output.
 */
// Fake Apps Script environment for simulations. Usage: node test.js <combined .gs>
const fs=require('fs'),crypto=require('crypto');
const src=fs.readFileSync(process.argv[2],'utf8');
let NOW=Date.parse('2026-11-20T10:00:00+05:30');
class FDate extends Date{constructor(...a){if(a.length===0)super(NOW);else super(...a)} static now(){return NOW}}
const IST=s=>Date.parse(s+':00+05:30');
function tzParts(d,tz){const p={};new Intl.DateTimeFormat('en-US',{timeZone:tz==='Etc/GMT'?'UTC':tz,hourCycle:'h23',year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric',weekday:'short'}).formatToParts(d).forEach(x=>p[x.type]=x.value);p.off=Math.round((Date.UTC(+p.year,p.month-1,+p.day,+p.hour,+p.minute)-Math.floor(d.getTime()/60000)*60000)/60000);return p}
const MON=['January','February','March','April','May','June','July','August','September','October','November','December'];
function formatDate(d,tz,f){const p=tzParts(d,tz),h=+p.hour,m=+p.minute;const off=p.off,a=Math.abs(off);
 return f.replace(/MMMM|MMM|MM|yyyy|EEE|dd|d|HH|H|h|mm|m|a|Z/g,t=>({MMMM:MON[p.month-1],MMM:MON[p.month-1].slice(0,3),MM:String(p.month).padStart(2,'0'),yyyy:p.year,EEE:p.weekday,dd:String(p.day).padStart(2,'0'),d:String(+p.day),HH:String(h).padStart(2,'0'),H:String(h),m:String(m),h:String((h%12)||12),mm:String(m).padStart(2,'0'),a:h<12?'AM':'PM',Z:(off<0?'-':'+')+String(Math.floor(a/60)).padStart(2,'0')+String(a%60).padStart(2,'0')})[t])}
function parseDate(s){let m=s.match(/^(\d\d?)\/(\d\d?)\/(\d{4}) (\d\d?):(\d\d)$/);if(m)return new FDate(Date.UTC(+m[3],m[2]-1,+m[1],+m[4],+m[5])-5.5*3600e3);m=s.match(/^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)$/);if(m)return new FDate(Date.UTC(+m[1],m[2]-1,+m[3],+m[4],+m[5])-5.5*3600e3);throw new Error('unparseable')}
const empty=x=>x===undefined||x==='';
function mk(name){const sh={name,grid:[],cf:[],val:{},
 getName(){return this.name},setName(n){delete sheets[this.name];this.name=n;sheets[n]=this},
 appendRow(r){const n=this.getLastRow();this.grid.splice(n,0,r.slice())},
 getLastColumn(){return Math.max(0,...this.grid.map(r=>{let n=r.length;while(n>0&&empty(r[n-1]))n--;return n}))},
 getMaxRows(){return Math.max(1000,this.grid.length)},
 getLastRow(){let n=this.grid.length;while(n>0&&(this.grid[n-1]||[]).every(empty))n--;return n},
 deleteRow(r){this.grid.splice(r-1,1)},deleteRows(r,n){this.grid.splice(r-1,n)},
 insertRowBefore(r){this.grid.splice(r-1,0,[])},insertRowsAfter(){},
 moveRows(rg,dest){const r=rg.row;const x=this.grid.splice(r-1,1)[0];this.grid.splice((dest>r?dest-1:dest)-1,0,x)},
 insertColumnAfter(c){this.grid.forEach(row=>{while(row.length<c)row.push("");row.splice(c,0,"")})},
 moveColumns(rng,dest){const c=rng.col-1;this.grid.forEach(row=>{while(row.length<=c)row.push('');const v=row.splice(c,1)[0];row.splice(dest-1>c?dest-2:dest-1,0,v)})},
 setFrozenRows(){},setColumnWidths(){},getConditionalFormatRules(){return this.cf},setConditionalFormatRules(x){this.cf=x},
 getRange(r,c,nr,nc){const s=this;if(typeof r==='string'){return {row:+r.split(':')[0]}}nr=nr||1;nc=nc||1;
  if(s.rich&&nr===1&&nc===1){}const R={row:r,col:c,
   getValues(){const o=[];for(let i=0;i<nr;i++){const row=[];for(let j=0;j<nc;j++){const v=(s.grid[r-1+i]||[])[c-1+j];row.push(v===undefined?'':v)}o.push(row)}return o},
   getValue(){return this.getValues()[0][0]},getFormulas(){return this.getValues().map(row=>row.map(x=>typeof x==='string'&&x[0]==='='?x:''))},
   setValues(v){v.forEach((row,i)=>row.forEach((x,j)=>{(s.grid[r-1+i]=s.grid[r-1+i]||[])[c-1+j]=x}));return R},
   setValue(v){if(s.rich)for(let i=0;i<nr;i++)delete s.rich[r+i];for(let i=0;i<nr;i++)for(let j=0;j<nc;j++)(s.grid[r-1+i]=s.grid[r-1+i]||[])[c-1+j]=v;return R},
   setFormula(f){return R.setValue(f)},clearContent(){return R.setValue('')},
   setDataValidation(){for(let i=0;i<nr;i++){const row=(s.grid[r-1+i]=s.grid[r-1+i]||[]);if(empty(row[c-1]))row[c-1]=false}return R},
   clearDataValidations(){return R},setNumberFormat(){return R},setFontWeight(){return R},setBackground(){return R},setFontColor(){return R},setNote(){return R},setWrapStrategy(){return R},setRichTextValue(rt){(s.grid[r-1]=s.grid[r-1]||[])[c-1]=rt.text;(s.rich=s.rich||{})[r]=rt.styles;return R}};
  return R}};return sh}
const sheets={};let tz='Etc/GMT';let ACTIVE=null,ACTIVEROW=0;
const ss={getSheetByName:n=>sheets[n],deleteSheet:sh=>{delete sheets[sh.name]},insertSheet:n=>(sheets[n]=mk(n)),getSpreadsheetTimeZone:()=>tz,setSpreadsheetTimeZone:t=>{tz=t},getActiveSheet:()=>ACTIVE,getActiveRange:()=>({getRow:()=>ACTIVEROW})};
const props={};const P={getKeys:()=>Object.keys(props),getProperty:k=>props[k]??null,setProperty:(k,v)=>{props[k]=String(v)},deleteProperty:k=>{delete props[k]}};
let triggers=[];const mails=[],ALERTS=[],FETCH=[];let ANSWERS=[];let FETCH_HANDLER=()=>({code:200,body:'{}'});let BUSY=false,UHELD=false;
const UI={ButtonSet:{OK_CANCEL:1,YES_NO:2,OK:3},Button:{OK:'ok',CANCEL:'c',YES:'yes',NO:'no'},
 prompt:()=>{const a=ANSWERS.shift();return {getSelectedButton:()=>a===null?'c':'ok',getResponseText:()=>a||''}},
 alert:(a,b)=>{ALERTS.push(b?a+' | '+b:a);return 'yes'},createMenu:()=>{const m={addItem:()=>m,addToUi:()=>{}};return m}};
const send=(to,sub,txt,o)=>{if(/\.@/.test(to))throw new Error('Invalid email: '+to);mails.push({t:NOW,to,sub,txt})};
const g={Date:FDate,
 SpreadsheetApp:{newRichTextValue:()=>{const o={styles:[],setText(t){o.text=t;return o},setTextStyle(a,b,st){o.styles.push([o.text.slice(a,b),st.colour]);return o},build(){return {text:o.text,styles:o.styles}}};return o},newTextStyle:()=>{const o={setForegroundColor(c){o.colour=c;return o},build(){return o}};return o},getActiveSpreadsheet:()=>ss,getUi:()=>UI,WrapStrategy:{OVERFLOW:'o'},newDataValidation:()=>({requireCheckbox(){return this},build(){return 'tick'}}),
  newConditionalFormatRule:()=>{const o={whenFormulaSatisfied(x){o.f=x;return o},setBackground(){return o},setRanges(){return o},build(){return {f:o.f,getBooleanCondition:()=>({getCriteriaValues:()=>[o.f]})}}};return o}},
 PropertiesService:{getScriptProperties:()=>P},
 LockService:{getScriptLock:()=>({waitLock(){if(BUSY)throw new Error('Lock timeout')},tryLock(){return !BUSY},releaseLock(){}}),getUserLock:()=>({waitLock(){UHELD=true},tryLock(){UHELD=true;return true},hasLock(){return UHELD},releaseLock(){UHELD=false}})},
 MailApp:{getRemainingDailyQuota:()=>1500,sendEmail:send},GmailApp:{getAliases:()=>[],search:()=>[],sendEmail:send},
 Session:{getEffectiveUser:()=>({getEmail:()=>"support@hemantsajwan.com"}),getActiveUser:()=>({getEmail:()=>"support@hemantsajwan.com"})},
 ScriptApp:{getProjectTriggers:()=>triggers,deleteTrigger:t=>{triggers=triggers.filter(x=>x!==t)},
  newTrigger:h=>{const t={h,getHandlerFunction:()=>h};const cr={create:()=>{triggers.push(t)}};return{timeBased:()=>({at:d=>({create:()=>{t.at=d.getTime();triggers.push(t)}}),everyHours:()=>cr,everyMinutes:()=>cr,onMonthDay:()=>({atHour:()=>({inTimezone:()=>cr})})})}}},
 Utilities:{sleep:()=>{},getUuid:()=>crypto.randomUUID(),computeHmacSha256Signature:(v,k)=>[...crypto.createHmac('sha256',k).update(v).digest()],base64EncodeWebSafe:b=>Buffer.from(b).toString('base64url'),formatDate,parseDate},
 HtmlService:{createHtmlOutput:h=>({setTitle(){return this},h})},ContentService:{createTextOutput:t=>({setMimeType(){return t}}),MimeType:{}},
 UrlFetchApp:{fetch:(u,o)=>{FETCH.push({u,o});const r=FETCH_HANDLER(u,o)||{code:200,body:'{}'};return {getResponseCode:()=>r.code,getContentText:()=>r.body}}},
 console:{log(){},warn(){},error(...a){if(process.env.SHOWERR)process.stderr.write('ERR '+a.join(' ')+'\n')}}};
const names=[...src.matchAll(/^function (\w+)/gm)].map(m=>m[1]);
const api=new Function(...Object.keys(g),src+";return {"+names.join(',')+",EMAILS:EMAILS};")(...Object.values(g));
const COLS=["Bootcamp dates","Bootcamp time","Paid/Free?","Timestamp","First name","Email","Phone","Country","Challenges","Purchased","Purchased on","Attendance Day 1","Attendance Day 2","Attendance at time of sales pitch","Comments","Page","Status","Emails sent","Unsubscribed","Payment ID"];
module.exports={api,sheets,props,mails,ALERTS,FETCH,UI,IST,FDate,mk,COLS,get NOW(){return NOW},set NOW(v){NOW=v},
 set ANSWERS(v){ANSWERS=v},set FETCH_HANDLER(f){FETCH_HANDLER=f},set ACTIVE(v){ACTIVE=v},set ACTIVEROW(v){ACTIVEROW=v},set BUSY(v){BUSY=v},get triggers(){return triggers}};
