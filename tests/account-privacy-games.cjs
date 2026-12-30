// Base isolada em memória; não contacta o Supabase.
const {PGlite} = require('@electric-sql/pglite');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname,'..');
const read = f => fs.readFileSync(path.join(root,f),'utf8');
const html = read('index.html');
const uid = n => `00000000-0000-4000-8000-00000000000${n}`;

async function database(){
 const db = new PGlite();
 await db.exec(`create role anon; create role authenticated; create schema auth; create schema private;
 create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,invited_at timestamptz);
 create table public.members(id int primary key,user_id uuid,email text,account_enabled boolean default true,updated_at timestamptz);
 create table public.players(id int,team_id int,season_id int,full_name text,shirt_number int,position text,birth_date date,member_type text,photo_url text,bio text,active boolean,sort_order int,created_at timestamptz,updated_at timestamptz);
 grant select on public.players to anon; grant select,insert,update,delete on public.players to authenticated;
 create function private.link_member_account() returns trigger language plpgsql as $$begin return new; end$$;
 create trigger link after insert or update of email on auth.users for each row execute function private.link_member_account();
 create function public.protect() returns trigger language plpgsql as $$begin
  if coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->'app_metadata'->>'role','')='admin' then return new; end if;
  if old.user_id is null then return new; end if;
  raise exception 'Not allowed'; end$$;
 create trigger protect before update on public.members for each row execute function public.protect();
 insert into auth.users values('${uid(1)}','antiga@x.test',null,null),('${uid(2)}','convidada@x.test',null,now()),('${uid(3)}','confirmada@x.test',now(),null);
 insert into public.members(id,user_id,email) values(1,'${uid(1)}','antiga@x.test'),(2,'${uid(2)}','convidada@x.test'),(3,'${uid(3)}','confirmada@x.test'),(4,null,'nova@x.test'),(5,null,'ok@x.test');
 insert into public.players(id,full_name,birth_date) values(1,'Jogador','1980-01-01');`);
 await db.exec(read('supabase/migrations/20261230100000_link_confirmed_accounts_only.sql'));
 await db.exec(read('supabase/migrations/20261230100100_hide_player_birth_dates.sql'));
 const linked = async()=>(await db.query('select id from members where user_id is not null order by id')).rows.map(r=>r.id);
 assert.deepEqual(await linked(),[2,3]);
 await db.exec(`insert into auth.users values('${uid(4)}','nova@x.test',null,null),('${uid(5)}','OK@x.test',now(),null)`);
 assert.deepEqual(await linked(),[2,3,5]);

 const columns = html.match(/PLAYER_COLUMNS='([^']+)'/)[1];
 assert(!columns.includes('birth_date'));
 for(const role of ['anon','authenticated']){
  await db.exec(`set role ${role}`);
  assert.equal((await db.query(`select ${columns} from players`)).rows.length,1);
  await assert.rejects(db.query('select birth_date from players'),/permission denied/);
  await assert.rejects(db.query("select id from players where birth_date>'1900-01-01'"),/permission denied/);
  await db.exec('reset role');
 }
 await db.exec("set role authenticated; update players set full_name='Novo' where id=1; reset role");
 await db.close();
}

async function saveGame(confirmed,previous){
 const start = html.indexOf("$$('.game-save')"), line = html.slice(start,html.indexOf('\n',start));
 const values = {'.ge-date':'2027-01-16T19:15','.ge-comp':'Campeonato','.ge-stage':'','.ge-gf':'2','.ge-ga':'1'};
 const editor = {querySelector:s=>({value:values[s],checked:s==='.ge-club-confirmed'?confirmed:true})};
 const button = {dataset:{id:'g'}}; let saved; const avisos=[];
 const db = {from:()=>({update:v=>({eq:async()=>{saved=v;return {};}})})};
 new Function('$$','document','db','items','loadPublic','loadAdmin','alert',line)(()=>[button],{querySelector:()=>editor},db,[{id:'g',manually_confirmed_at:previous}],async()=>{},async()=>{},m=>avisos.push(m));
 await button.onclick();
 assert.deepEqual(avisos,['Jogo guardado.']);
 return saved;
}

(async()=>{
 await database();
 assert.equal((await saveGame(false,null)).goals_for,2);
 assert((await saveGame(true,null)).manually_confirmed_at);
 assert.equal((await saveGame(true,'2026-01-01')).manually_confirmed_at,'2026-01-01');
 assert.equal((await saveGame(false,'2026-01-01')).manually_confirmed_at,null);
 console.log('Contas confirmadas, datas de nascimento privadas e edição de jogos: PASS');
})().catch(e=>{console.error(e);process.exit(1)});
