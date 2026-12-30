// Base isolada em memória; não contacta o Supabase.
const {PGlite} = require('@electric-sql/pglite');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const uid = n => `00000000-0000-4000-8000-0000000000${String(n).padStart(2,'0')}`;
(async()=>{
 const db = new PGlite();
 await db.exec(`create role anon; create role authenticated; create schema auth; create schema private; create schema masters_private;
 create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
 create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
 create function masters_private.is_admin() returns boolean language sql as $$select coalesce(auth.jwt()->'app_metadata'->>'role'='admin',false)$$;
 create role service_role; create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,last_sign_in_at timestamptz,confirmation_sent_at timestamptz,invited_at timestamptz,recovery_sent_at timestamptz);
 create table members(id uuid primary key,user_id uuid unique,member_number int,full_name text,birth_date date,email text,status text default 'active',joined_at date,card_enabled bool default true,account_enabled bool default true,email_reminders_enabled bool default true,birthday_email_enabled bool default true,phone text,updated_at timestamptz);
 create table masters_players(id uuid primary key,auth_user_id uuid unique,active bool default true);
 create table masters_player_emails(player_id uuid primary key references masters_players(id),email text);
 grant usage on schema auth,private,masters_private to authenticated; grant select,update on members to authenticated;`);
 await db.exec(fs.readFileSync(path.resolve(__dirname,'../supabase/migrations/20261230120000_simplify_member_and_masters_access.sql'),'utf8'));
 await db.exec(fs.readFileSync(path.resolve(__dirname,'../supabase/migrations/20261230190000_masters_access_requests.sql'),'utf8'));
 await db.exec(`create trigger protect before update on members for each row execute function protect_member_sensitive_fields();
 insert into auth.users(id,email,email_confirmed_at) values
  ('${uid(1)}','antigo@x.t',now()),('${uid(2)}','novo@x.t',now()),('${uid(3)}','por@x.t',null),('${uid(4)}','off@x.t',now()),('${uid(5)}','atleta@x.t',now()),('${uid(6)}','rep@x.t',now()),('${uid(7)}','NOVO2@x.t',now());
 insert into members(id,user_id,member_number,full_name,email,account_enabled) values
  ('${uid(11)}','${uid(1)}',1,'Mudou email','novo@x.t',true),('${uid(13)}',null,3,'Por confirmar','por@x.t',true),('${uid(14)}',null,4,'Desligado','off@x.t',false),('${uid(15)}','${uid(5)}',5,'Certo','atleta@x.t',true);
 insert into masters_players(id,auth_user_id) values('${uid(21)}',null),('${uid(22)}',null),('${uid(23)}',null),('${uid(24)}','${uid(1)}'),('${uid(25)}',null);
 insert into masters_player_emails values('${uid(21)}','Atleta@x.t'),('${uid(22)}','rep@x.t'),('${uid(23)}','rep@x.t'),('${uid(24)}','novo2@x.t'),('${uid(25)}','por@x.t');`);
 const as = async(n,extra={})=>db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify(n?{sub:uid(n),...extra}:{})]);
 const member = n => db.query('select * from private.claim_my_member_account_impl()');
 const masters = async()=>(await db.query('select claim_my_masters_access() ok')).rows[0].ok;
 const owner = async(t,c,id)=>(await db.query(`select ${c} v from ${t} where id=$1`,[uid(id)])).rows[0].v;

 // Um terceiro não troca a conta de outra pessoa, nem por UPDATE direto.
 await as(5); await assert.rejects(db.query('update members set user_id=$1 where id=$2',[uid(5),uid(11)]),/Not allowed/);
 // A conta do email novo substitui a antiga; a antiga já não recupera a ficha.
 await as(2); await member(); assert.equal(await owner('members','user_id',11),uid(2));
 await as(1); await assert.rejects(member(),/member_not_found/);
 await as(2); await member();
 await db.query("update members set phone='9' where id=$1",[uid(11)]);
 await assert.rejects(db.query("update members set email='z@x.t' where id=$1",[uid(11)]),/Only contact/);
 await as(3); await assert.rejects(member(),/email_missing/); assert.equal(await masters(),false);
 await as(4); await assert.rejects(member(),/disabled/);

 await as(5); assert.equal(await masters(),true); assert.equal(await masters(),true); assert.equal(await owner('masters_players','auth_user_id',21),uid(5));
 await as(6); assert.equal(await masters(),false);
 await as(7); assert.equal(await masters(),true); assert.equal(await owner('masters_players','auth_user_id',24),uid(7));
 await as(null); assert.equal(await masters(),false);
 await db.query('update masters_players set active=false where id=$1',[uid(21)]);
 await as(5); assert.equal(await masters(),false);

 await assert.rejects(db.query('select * from masters_access_status()'),/Forbidden/);
 await as(9,{app_metadata:{role:'admin'}});
 const states = Object.fromEntries((await db.query('select player_id,state from masters_access_status()')).rows.map(r=>[r.player_id.slice(-2),r.state]));
 assert.deepEqual(states,{21:'ativo',22:'ativo',23:'ativo',24:'ativo',25:'por_confirmar'});
 // Pedidos de acesso: associa email e conta ao atleta escolhido, sem ocupar o lugar de outro.
 await db.exec(`insert into auth.users(id,email,invited_at) values('${uid(31)}','Pede@x.t',now()),('${uid(32)}','antigo2@x.t',now()-interval '2 days');
 insert into members(id,member_number,full_name,email) values('${uid(16)}',6,'Dono da ficha','pede@x.t');
 insert into masters_players(id) values('${uid(26)}');
 insert into masters_access_requests(id,user_id,name,created_account) values('${uid(41)}','${uid(31)}','Pede',true),('${uid(42)}','${uid(7)}','Outro',false);`);
 const lookup = async e=>(await db.query('select * from masters_request_lookup($1)',[e])).rows[0];
 assert.deepEqual(await lookup('pede@x.t'),{user_id:uid(31),confirmed:false,recent_link:true,pending:true,busy:false});
 assert.equal((await lookup('antigo2@x.t')).recent_link,false); assert.equal((await lookup('ninguem@x.t')).user_id,null);
 const pending = (await db.query('select * from masters_pending_requests()')).rows; assert.equal(pending.find(r=>r.name==='Pede').member_name,'Dono da ficha');
 const link = (r,p)=>db.query('select link_masters_request($1,$2)',[uid(r),uid(p)]);
 await assert.rejects(link(41,24),/player_has_account/); await assert.rejects(link(41,21),/player_not_found/); await assert.rejects(link(42,26),/email_in_use/); await assert.rejects(link(49,26),/request_not_found/);
 assert.equal(await owner('masters_players','auth_user_id',26),null);
 await link(41,26); await link(41,26); assert.equal(await owner('masters_players','auth_user_id',26),uid(31));
 assert.equal((await db.query('select email from masters_player_emails where player_id=$1',[uid(26)])).rows[0].email,'pede@x.t');
 await as(5); await assert.rejects(link(42,26),/Forbidden/); await assert.rejects(db.query('select * from masters_pending_requests()'),/Forbidden/);
 await db.exec('set role authenticated'); await assert.rejects(db.query('select * from masters_access_requests'),/permission denied/); await assert.rejects(lookup('x'),/permission denied/); await db.exec('reset role');
 await db.exec('set role anon'); await assert.rejects(lookup('x'),/permission denied/); await assert.rejects(db.query('select claim_my_masters_access()'),/permission denied/);
 await db.close();
 console.log('Acessos na base de dados: troca de email, atletas, contas desligadas e permissões: PASS');
})().catch(e=>{console.error(e);process.exit(1)});
