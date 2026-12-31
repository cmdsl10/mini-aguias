// Base em memória e Gmail simulado; não contacta o Supabase nem envia emails.
const {PGlite}=require('@electric-sql/pglite'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {stripTypeScriptTypes}=require('node:module');
const read=f=>fs.readFileSync(path.resolve(__dirname,'..',f),'utf8');
const uid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
(async()=>{
 const db=new PGlite();
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
 create function auth.jwt() returns jsonb language sql as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
 create table members(id uuid primary key,full_name text,email text,birth_date date,status text default 'active',birthday_email_enabled boolean default true,email_reminders_enabled boolean default true);
 create table dues(member_id uuid,year int,status text);create table membership_payments(member_id uuid,coverage_end date,created_at timestamptz default now());create table membership_regularizations(id bigint generated always as identity,member_id uuid,paid_through_year int,created_at timestamptz default now());
 create table email_queue(id uuid primary key default gen_random_uuid(),member_id uuid,recipient_email text,email_type text,subject text,body text,status text default 'pending',scheduled_for timestamptz default now(),sent_at timestamptz,error_message text,created_at timestamptz default now(),
  check(email_type='birthday' or email_type='membership_approved' or email_type='account_invitation'),check(status='queued' or status='sent' or status='failed'));
 create function queue_today_birthday_emails(p_date date default ((now() at time zone 'Europe/Lisbon'::text))::date) returns integer language sql as 'select 0';
 insert into email_queue(recipient_email,email_type,status) select 'antigo@x.t','account_invitation','failed' from generate_series(1,11);
 insert into members(id,full_name,email,birth_date) select ('00000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,'Sócio '||i,'s'||i||'@x.t','1980-05-10' from generate_series(1,9) i;
 update members set email=null where id='${uid(6)}';update members set email_reminders_enabled=false,birthday_email_enabled=false where id='${uid(7)}';update members set status='inactive' where id='${uid(8)}';
 update members set birth_date='1980-02-29' where id='${uid(9)}';
 insert into membership_payments select id,'2026-12-31' from members where id not in ('${uid(2)}','${uid(5)}');
 insert into membership_payments values('${uid(3)}','2027-12-31');
 insert into dues values('${uid(2)}',2025,'paid'),('${uid(4)}',2027,'paid');insert into membership_regularizations(member_id,paid_through_year) values('${uid(9)}',2027);`);
 await db.exec(read('supabase/migrations/20261231120000_automatic_member_emails.sql'));
 await db.exec(read('supabase/migrations/20261231130000_due_reminders_follow_corrections.sql'));
 const val=async(q,p)=>Object.values((await db.query(q,p)).rows[0])[0];
 const who=async t=>(await db.query(`select recipient_email e from email_queue where email_type=$1 order by 1`,[t])).rows.map(r=>r.e).join(' ');
 // Aniversários: sem email, desligado, inativo e repetido ficam de fora.
 assert.equal(await val(`select queue_today_birthday_emails('2027-05-10')`),5);assert.equal(await val(`select queue_today_birthday_emails('2027-05-10')`),0);
 assert.equal(await who('birthday'),'s1@x.t s2@x.t s3@x.t s4@x.t s5@x.t');
 assert.equal(await val(`select queue_today_birthday_emails('2027-02-28')`),1);assert.equal(await val(`select queue_today_birthday_emails('2028-02-28')`),0);assert.equal(await val(`select queue_today_birthday_emails('2028-02-29')`),1);
 // Quotas: 1 e 2 em atraso (2 só tem 2025 pago); 5 não tem pagamentos conhecidos; 3, 4 e 9 têm 2027 em dia.
 const due=d=>val(`select queue_due_reminders($1)`,[d]);
 assert.equal(await due('2026-12-31'),1);assert.equal(await who('dues_reminder'),'s2@x.t');
 assert.equal(await due('2027-01-01'),1);assert.equal(await who('dues_reminder'),'s1@x.t s2@x.t');
 for(const d of ['2027-01-02','2027-02-15'])assert.equal(await due(d),0);
 assert.equal(await due('2027-03-10'),2);assert.equal(await due('2027-09-01'),0);
 assert.match(await val(`select body from email_queue where recipient_email='s1@x.t' and email_type='dues_reminder' limit 1`),/paga até 31\/12\/2026/);
 // Um mês pago não conta como o ano inteiro; novo pagamento recomeça a contagem.
 await db.exec(`insert into membership_payments values('${uid(5)}','2027-01-31'),('${uid(1)}','2027-12-31')`);
 assert.equal(await due('2027-01-31'),0);assert.equal(await due('2027-02-01'),1);assert.equal(await due('2028-01-01'),5);
 // Endereço que falha sempre: três tentativas e para.
 await db.exec(`insert into members(id,full_name,email) values('${uid(10)}','Dez','s10@x.t');insert into membership_payments values('${uid(10)}','2029-12-31')`);
 for(const [d,n] of [['2030-01-01',1],['2030-01-02',1],['2030-01-03',1],['2030-01-04',0]]){assert.equal(await val(`select queue_due_reminders($1,false,'${uid(10)}')`,[d]),n);await db.exec(`update email_queue set status='failed' where recipient_email='s10@x.t'`)}
 // Uma correção para trás anula pagamentos anteriores a ela, mas não os posteriores.
 await db.exec(`insert into members(id,full_name,email) values('${uid(11)}','Onze','s11@x.t');insert into membership_payments values('${uid(11)}','2027-12-31','2026-01-01');insert into membership_regularizations(member_id,paid_through_year,created_at) values('${uid(11)}',2025,'2026-06-01')`);
 const eleven=`select queue_due_reminders('2027-01-05',false,'${uid(11)}')`;await db.exec(`insert into membership_payments values('${uid(11)}','2027-06-30','2026-07-01')`);assert.equal(await val(eleven),0);
 await db.exec(`delete from membership_payments where member_id='${uid(11)}' and created_at>'2026-06-15'`);assert.equal(await val(eleven),1);
 await assert.rejects(db.query('select admin_queue_due_reminders()'),/administradores/);
 assert.equal(await val(`select has_function_privilege('authenticated','queue_due_reminders(date,boolean,uuid)','execute')`),false);
 assert.equal(await val(`select has_function_privilege('anon','admin_queue_due_reminders(uuid)','execute')`),false);

 // Função de envio, com a fila guardada em memória.
 const src=stripTypeScriptTypes(read('supabase/functions/send-membership-email/index.ts').replace(/^import .*\n/gm,''));
 const run=async(body,w={})=>{
  const mails=[],rpcs=[],queue=w.queue||[];let handler;
  const from=()=>{const f=[];let patch;const q={select:()=>q,order:()=>q,limit:()=>q,update:p=>{patch=p;return q},eq:(k,v)=>{f.push(x=>x[k]===v);return q},lte:(k,v)=>{f.push(x=>x[k]<=v);return q},
   then:ok=>{const hit=queue.filter(x=>f.every(t=>t(x))),data=hit.map(x=>({...x}));if(patch)hit.forEach(x=>Object.assign(x,patch));ok({data})}};return q};
  const client={from,rpc:async(n,a)=>{rpcs.push(n);return{data:n==='email_cron_key_ok'?a.p_key==='certa':0}},auth:{getUser:async()=>({data:{user:w.role?{app_metadata:{role:w.role}}:null}})}};
  const env={GMAIL_USER:w.off?'':'clube@x.t',GMAIL_APP_PASSWORD:'ab cd',CLUB_REPLY_TO:w.reply||''};
  new Function('createClient','nodemailer','Deno',src)(()=>client,{createTransport:o=>{assert.equal(o.port,465);assert.equal(o.auth.pass,'abcd');return{sendMail:async m=>{if(m.to==='mau@x.t')throw Error('recusado');mails.push(m.to);assert.equal(m.from.address,'clube@x.t');assert.equal(m.replyTo,w.reply||'clube@x.t')}}}},{serve:h=>handler=h,env:{get:k=>env[k]??'x'}});
  const r=await handler(new Request('https://x.t',{method:'POST',headers:w.key?{'x-cron-key':w.key}:{Authorization:'Bearer t'},body:body&&JSON.stringify(body)}));
  return{status:r.status,mails,rpcs,queue,...await r.json()};
 };
 const ago=h=>new Date(Date.now()-h*36e5).toISOString(),row=(id,email_type,h,status='queued',to=id+'@x.t')=>({id,email_type,status,scheduled_for:ago(h),recipient_email:to});
 for(const [b,w] of [[{action:'daily'},{role:'admin'}],[{action:'daily'},{key:'errada'}],[{action:'send_pending'},{role:'member'}],[{action:'test'},{}],[null,{key:'certa'}]]){const r=await run(b,w);assert.equal(r.status,403);assert.deepEqual(r.mails,[])}
 let r=await run({action:'daily'},{key:'certa',off:true});assert.equal(r.status,503);assert(!r.rpcs.includes('queue_due_reminders'));
 r=await run({action:'test'},{role:'admin',queue:[row('a','birthday',1)]});assert.deepEqual(r.mails,['clube@x.t']);assert.equal(r.queue[0].status,'queued');
 r=await run({action:'test'},{role:'admin',reply:'hotmail@x.t'});assert.deepEqual(r.mails,['hotmail@x.t']);assert.equal(r.to,'hotmail@x.t');
 r=await run({action:'daily'},{key:'certa',queue:[row('a','birthday',1),row('b','birthday',30),row('c','dues_reminder',60),row('d','account_invitation',900,'failed'),row('e','account_invitation',900),row('f','birthday',-5),row('g','dues_reminder',1,'queued','mau@x.t'),row('h','birthday',1,'sending')]});
 assert.deepEqual(r.mails,['a@x.t','e@x.t']);assert.deepEqual([r.sent,r.failed],[2,1]);assert.equal(r.queue.map(x=>x.status).join(' '),'sent failed failed failed sent queued failed sending');
 assert(!r.rpcs.includes('queue_due_reminders'));r=await run({action:'daily',dues:true},{key:'certa'});assert(r.rpcs.includes('queue_due_reminders'));
 r=await run(null,{role:'admin',queue:[row('a','membership_approved',0)]});assert.equal(r.sent,1);assert.deepEqual(r.rpcs,[]);
 await db.close();console.log('Emails automáticos: destinatários, datas, permissões e fila antiga: PASS');
})().catch(e=>{console.error(e);process.exit(1)});
