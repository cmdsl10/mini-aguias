// Quotas pela data de fim do período pago, sem tolerância. Dados fictícios; não contacta o Supabase.
const {chromium} = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const pay = (member_id,coverage_start,coverage_end,months_count,amount,created_at='2026-10-08T10:00:00Z') => ({member_id,coverage_start,coverage_end,months_count,amount,created_at});
const due = (member_id,year,status='paid',amount=12) => ({member_id,year,status,amount});
const names = ['', 'Anual 2026','Anual 2027','Até abril','Quota antiga','Isento','Sem registo','Corrigido','Corrigido e pago','Até setembro','Inativo'];
const fixture = {
 members: names.slice(1).map((full_name,i)=>({id:'m'+(i+1),user_id:'u'+(i+1),member_number:i+1,full_name,gender:'male',birth_date:'1980-01-01',joined_at:'2020-01-01',status:i===9?'inactive':'active',account_enabled:true,card_enabled:true})),
 membership_payments: [
  pay('m1','2026-01-01','2026-12-31',12,12),
  pay('m2','2026-01-01','2026-12-31',12,12), pay('m2','2027-01-01','2027-12-31',12,12),
  pay('m3','2026-05-01','2027-04-30',12,12),
  pay('m7','2027-01-01','2027-12-31',12,12),
  pay('m8','2027-01-01','2027-12-31',12,12,'2026-12-20T10:00:00Z'),
  pay('m9','2026-11-15','2027-09-14',10,11),
  pay('m10','2027-01-01','2027-12-31',12,12)],
 dues: [due('m1',2026),due('m2',2027),due('m4',2026),due('m5',2027,'exempt',0)],
 membership_regularizations: ['m7','m8'].map((member_id,i)=>({id:i+1,member_id,paid_through_year:2025,reason:'engano',created_at:'2026-12-01T10:00:00Z'})),
};
const mock = `
window.fixture=${JSON.stringify(fixture)};
class Query {
 constructor(table){this.table=table;this.filters=[];}
 select(){return this;} eq(k,v){this.filters.push(x=>x[k]===v);return this;} neq(){return this;} gte(){return this;} limit(){return this;}
 order(k,o){this.sort=this.sort||[k,o&&o.ascending===false];return this;}
 maybeSingle(){this.one=true;return this;} single(){this.one=true;return this;}
 insert(v){this.add={created_at:new Date().toISOString(),...v};return this;} upsert(v){window.upserts=(window.upserts||0)+1;return this;} update(){return this;} delete(){return this;}
 then(resolve,reject){return Promise.resolve().then(()=>{
  const rows=window.fixture[this.table]||(window.fixture[this.table]=[]);if(this.add)rows.push(this.add);
  const out=rows.filter(x=>this.filters.every(f=>f(x)));
  if(this.sort)out.sort((a,b)=>(a[this.sort[0]]<b[this.sort[0]]?-1:1)*(this.sort[1]?-1:1));
  return {data:JSON.parse(JSON.stringify(this.one?out[0]||null:out)),error:null};
 }).then(resolve,reject);}
}
const admin={id:'admin',app_metadata:{role:'admin'}};
window.supabase={createClient:()=>({from:t=>new Query(t),rpc:async()=>({data:[],error:null}),auth:{getSession:async()=>({data:{session:{user:admin}}}),getUser:async()=>({data:{user:admin}}),onAuthStateChange:()=>{}},storage:{from:()=>({createSignedUrl:async()=>({data:null})})}})};
window.XLSX={utils:{json_to_sheet:r=>{window.excel=r;return {};},book_new:()=>({}),book_append_sheet(){}},writeFile(){}};
`;

async function open(browser,now){
 const page = await browser.newPage({timezoneId:'Europe/Lisbon',locale:'pt-PT'});
 const errors = []; page.on('pageerror',e=>errors.push(e.message)); page.on('dialog',d=>d.accept());
 await page.clock.setFixedTime(new Date(now));
 await page.route('**/*',async route=>{
  const url = new URL(route.request().url());
  if(url.hostname==='cdn.jsdelivr.net')return route.fulfill({contentType:'application/javascript',body:url.pathname.includes('supabase')?mock:''});
  if(url.hostname!=='mini.test')return route.abort();
  const file = path.join(root,url.pathname==='/'?'index.html':url.pathname);
  if(!fs.existsSync(file)||!/\.(html|js|css)$/.test(file))return route.fulfill({status:404,body:''});
  return route.fulfill({contentType:file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':'text/html',body:fs.readFileSync(file)});
 });
 await page.goto('https://mini.test/#admin');
 await page.waitForFunction(()=>document.querySelector('#stPaid').textContent!=='—');
 return {page,errors};
}
const state = (page,y) => page.evaluate(y=>{
 quotaReportFilter='all'; renderQuotaReport(y); document.querySelector('#quotaReportYear').value=String(y);
 document.querySelector('#quotaReportExport').onclick();
 const text=s=>document.querySelector(s).textContent;
 return {top:text('#stPaid'),rest:text('#stUnknown'),paid:text('#qrPaid'),unpaid:text('#qrUnpaid'),total:text('#qrTotal'),outstanding:text('#qrOutstanding'),
  screen:[...document.querySelectorAll('#quotaReportBody tr')].map(r=>r.cells[2].textContent),excel:excel.map(r=>r.Estado),excelTotal:excel.reduce((s,r)=>s+r['Valor registado (€)'],0),
  table:[...document.querySelectorAll('#membersBody tr')].map(r=>r.cells[3].textContent),season:text('.card-season b'),footer:text('footer .current-year')};
},y);
const card = async (page,n) => {
 await page.evaluate(n=>loadMemberPortal({id:'u'+n,email:'x@x.test'}),n);
 return page.evaluate(()=>document.querySelector('#cardValidity').textContent);
};

(async()=>{
 const browser = await chromium.launch({channel:'chrome',headless:true});
 // 31/12/2026, último minuto: quem pagou 2026 ainda está em dia.
 let {page,errors} = await open(browser,'2026-12-31T23:59:00Z');
 let s = await state(page,2026);
 assert.equal(s.season,'2026'); assert.equal(s.footer,'2026');
 assert.deepEqual(s.screen,['Pago','Pago','Pago','Pago','Por pagar','Por pagar','Por pagar','Pago','Pago']);
 assert.equal(s.top,'6 (67%)'); assert.equal(s.paid,'6'); assert.deepEqual(s.excel,s.screen);
 assert.equal(await card(page,1),'Quota válida até 31/12/2026');
 assert.equal(await card(page,4),'Quota válida até 31/12/2026');
 assert.deepEqual(errors,[]); await page.close();

 // Um minuto depois: em atraso só quem não tem período pago em 2027.
 ({page,errors} = await open(browser,'2027-01-01T00:00:00Z'));
 assert.equal(await page.inputValue('#quotaReportYear'),'2027');
 s = await state(page,2027);
 assert.equal(s.season,'2027'); assert.equal(s.footer,'2027');
 assert.deepEqual(s.screen,['Por pagar','Pago','Pago até 30/04/2027','Por pagar','Isento','Por pagar','Por pagar','Pago','Pago até 14/09/2027']);
 assert.deepEqual(s.excel,s.screen);
 assert.equal(s.top,'5 (56%)'); assert.equal(s.paid,'5'); assert.equal(s.rest,'4'); assert.equal(s.unpaid,'4');
 // 12 + 4 + 12 (pago mas anulado pela correção, m7) + 12 + 9 = 49 €; faltam 12+8+12+12+0+3.
 assert.match(s.total,/^49,00/); assert.equal(s.excelTotal,49); assert.match(s.outstanding,/^47,00/);
 assert.deepEqual(s.table.slice(0,3),['Em atraso · pago até 31/12/2026','Pago até 31/12/2027','Pago até 30/04/2027']);
 assert.equal(s.table[6],'Em atraso · pago até 31/12/2025');
 assert.equal(await card(page,1),'Quota em atraso · paga até 31/12/2026');
 assert.equal(await card(page,3),'Quota válida até 30/04/2027');
 assert.equal(await card(page,4),'Quota em atraso · paga até 31/12/2026');
 assert.equal(await card(page,5),'Isento de quota em 2027');
 assert.equal(await card(page,6),'Quota por atualizar');

 // 12 meses a partir de uma data, sem alterar as quotas anuais antigas.
 await page.evaluate(()=>selectMember('m6'));
 await page.evaluate(()=>{const t=document.querySelector('#quotaPaymentType');t.value='twelve';t.onchange();});
 assert.deepEqual(await page.evaluate(()=>['#quotaMonthsWrap','#quotaYearWrap','#quotaStartWrap'].map(x=>document.querySelector(x).classList.contains('hidden'))),[true,true,false]);
 await page.evaluate(async()=>{const d=document.querySelector('#quotaCoverageStart');d.value='2026-05-01';d.onchange();await document.querySelector('#saveQuotaPayment').onclick();});
 const saved = await page.evaluate(()=>window.fixture.membership_payments.at(-1));
 assert.deepEqual([saved.coverage_start,saved.coverage_end,saved.months_count,saved.amount,saved.payment_type],['2026-05-01','2027-04-30',12,12,'months']);
 assert.equal(await page.evaluate(()=>window.upserts||0),0);
 assert.match(await page.evaluate(()=>document.querySelector('#quotaCoverageStatus').textContent),/Pago até 30\/04\/2027/);
 assert.deepEqual(errors,[]); await page.close();

 // Pago até abril: em dia a 30/04 e em atraso a 01/05 (hora de Lisboa).
 for(const [now,text] of [['2027-04-30T22:59:00Z','Quota válida até 30/04/2027'],['2027-04-30T23:00:00Z','Quota em atraso · paga até 30/04/2027']]){
  ({page,errors} = await open(browser,now)); assert.equal(await card(page,3),text); assert.deepEqual(errors,[]); await page.close();
 }
 // Um ano que não está na lista do relatório é acrescentado.
 ({page} = await open(browser,'2029-01-01T12:00:00Z')); assert.equal(await page.inputValue('#quotaReportYear'),'2029');
 await browser.close(); console.log('PASS: quotas 31/12 → 01/01, período parcial, antigas, isentos, correções, 12 meses, cartão, totais = relatório = Excel');
})().catch(e=>{console.error(e);process.exit(1);});
